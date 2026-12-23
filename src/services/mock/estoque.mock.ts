import { registerMock } from "./mock-transport";
import { ApiError } from "@/types/api";
import type { ApiFieldError } from "@/types/api";
import { clonar, db, gerarId, recalcularProduto } from "./db";
import type { CustoAbertura, Produto } from "@/types/produto";
import { custoEstimadoPorPreco } from "@/utils/formacao-preco";
import type {
  ContadoresEstoque,
  ContadoresProduto,
  EntradaEstoqueRequest,
  MovimentacaoEstoque,
  OrigemMovimentacaoEstoque,
  SituacaoEstoque,
  ResumoEstoqueProduto,
  SaidaEstoqueRequest,
} from "@/types/estoque";
import type { Variante } from "@/types/variante";
import { capaDoProduto, urlsDoProduto } from "@/utils/galeria";
import { dataCivilNoFuso } from "@/utils/data-brasilia";

/**
 * Fase 2 — espelho de `EstoqueService.registrarManual` do backend: mesma `idempotencyKey` + mesma movimentação →
 * replay (devolve o produto como está, sem movimentar de novo); mesma chave + movimentação diferente → 409.
 */
const movimentacoesPorChave = new Map<string, string>();

function replayDaChave(
  idempotencyKey: string | undefined,
  assinatura: string,
  produtoId: string,
): { data: Produto } | null {
  const chave = idempotencyKey?.trim();
  if (!chave) return null;
  const anterior = movimentacoesPorChave.get(chave);
  if (anterior === undefined) return null;
  if (anterior !== assinatura) {
    throw ApiError.conflict(
      "Esta idempotencyKey já foi usada para uma movimentação de estoque diferente. Gere uma nova chave para esta operação.",
    );
  }
  return { data: clonar(encontrarProduto(produtoId)) };
}

function lembrarChave(idempotencyKey: string | undefined, assinatura: string): void {
  const chave = idempotencyKey?.trim();
  if (chave) movimentacoesPorChave.set(chave, assinatura);
}

function encontrarProduto(id: string): Produto {
  const produto = db.produtos.find((p) => p.id === id);
  if (!produto) throw ApiError.notFound("Produto não encontrado.");
  return produto;
}

function encontrarVariante(produto: Produto, varianteId: string): Variante {
  const variante = produto.variantes.find((v) => v.id === varianteId);
  if (!variante) throw ApiError.notFound("Variante não encontrada.");
  return variante;
}

export function registerEstoqueMocks(): void {
  registerMock("GET", "/estoque", ({ query }) => {
    const busca = String(query["busca"] ?? "")
      .trim()
      .toLowerCase();
    const disponibilidade = query["disponibilidade"];
    const lista: ResumoEstoqueProduto[] = db.produtos
      .filter((produto) => {
        if (busca && !`${produto.nome} ${produto.codProduto}`.toLowerCase().includes(busca))
          return false;
        if (disponibilidade === "disponivel" && produto.quantidadeTotal <= 0) return false;
        if (disponibilidade === "sem-estoque" && produto.quantidadeTotal > 0) return false;
        return true;
      })
      .map((produto) => ({
        produtoId: produto.id,
        codProduto: produto.codProduto,
        nome: produto.nome,
        categoria: produto.categoria,
        // Fase 7 — mesma regra do backend: capa do produto e todas as fotos, cor a cor.
        foto: capaDoProduto(produto),
        fotos: urlsDoProduto(produto),
        cores: produto.variantes.map((variante) => ({
          varianteId: variante.id,
          cor: variante.cor,
          quantidade: variante.quantidadeVariante,
          tamanhos: variante.tamanhos.map((tamanho) => ({
            id: tamanho.id,
            tamanho: tamanho.tamanho,
            quantidade: tamanho.quantidade,
          })),
        })),
        colecaoId: produto.colecaoId ?? null,
        campanhaId: produto.campanhaId ?? null,
        quantidadeTotal: produto.quantidadeTotal,
        totalVariantes: produto.variantes.length,
        estoqueZeradoEm: produto.estoqueZeradoEm ?? null,
      }));
    return { data: lista, meta: { total: lista.length } };
  });

  registerMock("POST", "/estoque/entrada", ({ body }) => {
    const payload = (body ?? {}) as EntradaEstoqueRequest;
    const assinatura = JSON.stringify([
      "entrada",
      payload.produtoId,
      payload.varianteId,
      payload.tamanhoId ?? payload.tamanho ?? null,
      payload.quantidade,
    ]);
    const replay = replayDaChave(payload.idempotencyKey, assinatura, payload.produtoId);
    if (replay) return replay;
    if (!payload.quantidade || payload.quantidade <= 0) {
      throw ApiError.validation("Dados inválidos.", [
        { field: "quantidade", message: "Quantidade deve ser maior que zero." },
      ]);
    }
    const produto = encontrarProduto(payload.produtoId);
    const variante = encontrarVariante(produto, payload.varianteId);

    let alvo: { id: string; quantidade: number };
    if (payload.tamanhoId) {
      const tamanho = variante.tamanhos.find((t) => t.id === payload.tamanhoId);
      if (!tamanho) throw ApiError.notFound("Tamanho não encontrado.");
      tamanho.quantidade += payload.quantidade;
      alvo = tamanho;
    } else {
      const nome = payload.tamanho?.trim();
      if (!nome) {
        throw ApiError.validation("Dados inválidos.", [
          { field: "tamanho", message: "Tamanho é obrigatório." },
        ]);
      }
      const existente = variante.tamanhos.find(
        (t) => t.tamanho.toLowerCase() === nome.toLowerCase(),
      );
      if (existente) {
        existente.quantidade += payload.quantidade;
        alvo = existente;
      } else {
        const novo = { id: gerarId("tam"), tamanho: nome, quantidade: payload.quantidade };
        variante.tamanhos.push(novo);
        alvo = novo;
      }
    }

    congelarCustoDeAberturaMock(produto, payload.custoAbertura);
    registrarNoLedger("entrada", produto.id, variante.id, alvo, payload.quantidade, null);
    recalcularProduto(produto);
    lembrarChave(payload.idempotencyKey, assinatura);
    return { data: clonar(produto) };
  });

  registerMock("POST", "/estoque/saida", ({ body }) => {
    const payload = (body ?? {}) as SaidaEstoqueRequest;
    const assinatura = JSON.stringify([
      "saida",
      payload.produtoId,
      payload.varianteId,
      payload.tamanhoId,
      payload.quantidade,
    ]);
    const replay = replayDaChave(payload.idempotencyKey, assinatura, payload.produtoId);
    if (replay) return replay;
    const errors: ApiFieldError[] = [];
    if (!payload.quantidade || payload.quantidade <= 0)
      errors.push({ field: "quantidade", message: "Quantidade deve ser maior que zero." });
    if (!payload.motivo?.trim()) errors.push({ field: "motivo", message: "Motivo é obrigatório." });
    if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

    const produto = encontrarProduto(payload.produtoId);
    const variante = encontrarVariante(produto, payload.varianteId);
    const tamanho = variante.tamanhos.find((t) => t.id === payload.tamanhoId);
    if (!tamanho) throw ApiError.notFound("Tamanho não encontrado.");

    if (payload.quantidade > tamanho.quantidade) {
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "quantidade",
          message: `Quantidade indisponível. Estoque atual do tamanho ${tamanho.tamanho}: ${tamanho.quantidade}.`,
        },
      ]);
    }

    tamanho.quantidade -= payload.quantidade;
    registrarNoLedger(
      "saida",
      produto.id,
      variante.id,
      tamanho,
      payload.quantidade,
      payload.motivo,
    );
    recalcularProduto(produto);
    lembrarChave(payload.idempotencyKey, assinatura);
    return { data: clonar(produto) };
  });

  registerMock("GET", "/estoque/produtos/:produtoId/contadores", ({ params }) => ({
    data: contadoresDoProdutoMock(encontrarProduto(params["produtoId"]!)),
  }));

  // Fase 8.3 (F-05) — espelho de `GET /estoque/movimentacoes` (Backend Fase 8.1): filtros com E, mais recentes
  // primeiro, paginação `page`/`limit` (máx. 100) e período `de`/`ate` por data civil (AAAA-MM-DD, inclusivo).
  registerMock("GET", "/estoque/movimentacoes", ({ query }) => {
    const texto = (chave: string) => {
      const valor = query[chave];
      return valor === undefined || valor === null || valor === "" ? undefined : String(valor);
    };
    const page = Number(query["page"] ?? 1);
    const limit = Number(query["limit"] ?? 20);
    const errors: ApiFieldError[] = [];
    if (!Number.isInteger(page) || page < 1)
      errors.push({ field: "page", message: "A página mínima é 1." });
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      errors.push({ field: "limit", message: "O limite máximo é 100." });
    const tipo = texto("tipo");
    if (tipo && tipo !== "entrada" && tipo !== "saida")
      errors.push({ field: "tipo", message: "Tipo deve ser entrada ou saida." });
    const de = texto("de");
    const ate = texto("ate");
    if (de && ate && de > ate)
      errors.push({
        field: "ate",
        message: "A data final deve ser igual ou posterior à data inicial.",
      });
    if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

    const filtradas = ledger
      .filter((linha) => {
        // Dia CIVIL de Brasília, como o backend (não o dia UTC do instante).
        const civil = dataCivilNoFuso(new Date(linha.criadoEm));
        const dia = `${civil.ano}-${String(civil.mes).padStart(2, "0")}-${String(civil.dia).padStart(2, "0")}`;
        return (
          (!texto("produtoId") || linha.produtoId === texto("produtoId")) &&
          (!texto("varianteId") || linha.varianteId === texto("varianteId")) &&
          (!texto("tamanhoId") || linha.tamanhoId === texto("tamanhoId")) &&
          (!tipo || linha.tipo === tipo) &&
          (!texto("origem") || (linha.origem ?? "manual") === texto("origem")) &&
          (!texto("aquisicaoId") || linha.aquisicaoId === texto("aquisicaoId")) &&
          (!de || dia >= de) &&
          (!ate || dia <= ate)
        );
      })
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm) || b.id.localeCompare(a.id));
    const total = filtradas.length;
    return {
      data: clonar(filtradas.slice((page - 1) * limit, page * limit)),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  });
}

/** Fase 8.3 (F-05) — ledger em memória do mock, alimentado pelas entradas/saídas manuais e pelas aquisições. */
const ledger: MovimentacaoEstoque[] = [];

/**
 * Aquisições — registra uma linha no ledger com o SNAPSHOT do item (código, nome, cor, tamanho), como a porta única do
 * backend (`registrarMovimentacaoEstoque`). Exportada para o mock de aquisições.
 */
export function registrarNoLedger(
  tipo: "entrada" | "saida",
  produtoId: string,
  varianteId: string,
  tamanho: { id: string; quantidade: number },
  quantidade: number,
  motivo: string | null,
  extra: { origem?: OrigemMovimentacaoEstoque; aquisicaoId?: string | null } = {},
): void {
  const produto = db.produtos.find((p) => p.id === produtoId);
  const variante = produto?.variantes.find((v) => v.id === varianteId);
  const tam = variante?.tamanhos.find((t) => t.id === tamanho.id);
  ledger.push({
    id: gerarId("mov"),
    produtoId,
    varianteId,
    tamanhoId: tamanho.id,
    tipo,
    quantidade,
    saldoResultante: tamanho.quantidade,
    motivo: motivo?.trim() || null,
    usuarioId: null,
    origem: extra.origem ?? "manual",
    vendaId: null,
    aquisicaoId: extra.aquisicaoId ?? null,
    codProduto: produto?.codProduto ?? null,
    nomeProduto: produto?.nome ?? null,
    cor: variante?.cor ?? null,
    tamanho: tam?.tamanho ?? null,
    criadoEm: new Date().toISOString(),
  });
}

/**
 * Aquisições — espelho de `congelarCustoDeAbertura` do backend: na 1ª entrada de um produto sem aquisição, define o custo
 * (estimado = preço ÷ 2,4, real informado, ou desconhecido). Exportada para o mock de variantes/tamanhos.
 */
export function congelarCustoDeAberturaMock(
  produto: Produto,
  escolha: CustoAbertura | undefined,
): void {
  if (produto.aquisicaoId || produto.custo?.definidoEm) return;
  const agora = new Date().toISOString();
  const modo = escolha?.modo ?? "estimado";
  if (modo === "real") {
    if (escolha?.unitario === undefined || escolha.unitario <= 0)
      throw ApiError.validation("Informe o custo unitário real da abertura.", [
        { field: "custoAbertura.unitario", message: "Informe o custo unitário real da abertura." },
      ]);
    produto.custo = { unitario: escolha.unitario, classificacao: "real", definidoEm: agora };
  } else if (modo === "desconhecido") {
    produto.custo = { unitario: null, classificacao: "desconhecido", definidoEm: agora };
  } else {
    produto.custo = {
      unitario: custoEstimadoPorPreco(produto.precoVenda),
      classificacao: "estimado",
      definidoEm: agora,
    };
  }
}

/** Aquisições — contadores derivados do ledger do mock (mesma classificação do backend). */
function contadoresDoProdutoMock(produto: Produto): ContadoresProduto {
  const vazio = () => ({
    adquirida: 0,
    vendida: 0,
    devolvida: 0,
    vendidaLiquida: 0,
    outrasEntradas: 0,
    outrasSaidas: 0,
    esperado: 0,
  });
  const somar = (alvo: ContadoresEstoque, linha: MovimentacaoEstoque) => {
    const origem = linha.origem ?? "manual";
    const sinal = linha.tipo === "entrada" ? 1 : -1;
    if (
      origem === "aquisicao" ||
      origem === "aquisicao_ajuste" ||
      origem === "abertura" ||
      origem === "cadastro"
    )
      alvo.adquirida += sinal * linha.quantidade;
    else if (origem === "venda") alvo.vendida += linha.quantidade;
    else if (origem === "cancelamento") alvo.devolvida += linha.quantidade;
    else if (linha.tipo === "entrada") alvo.outrasEntradas += linha.quantidade;
    else alvo.outrasSaidas += linha.quantidade;
  };
  const fechar = <T extends ContadoresEstoque>(c: T, disponivel: number) => {
    c.vendidaLiquida = c.vendida - c.devolvida;
    c.esperado = c.adquirida - c.vendidaLiquida + c.outrasEntradas - c.outrasSaidas;
    const situacao: SituacaoEstoque =
      disponivel === 0 ? "zerado" : c.vendidaLiquida > 0 ? "parcialmente_vendido" : "em_estoque";
    return { ...c, disponivel, situacao };
  };
  const linhas = ledger.filter((linha) => linha.produtoId === produto.id);
  const totais = vazio();
  linhas.forEach((linha) => somar(totais, linha));
  return {
    produtoId: produto.id,
    totais: fechar(totais, produto.quantidadeTotal),
    variantes: produto.variantes.map((variante) => ({
      varianteId: variante.id,
      cor: variante.cor,
      tamanhos: variante.tamanhos.map((tamanho) => {
        const c = vazio();
        linhas
          .filter((linha) => linha.tamanhoId === tamanho.id)
          .forEach((linha) => somar(c, linha));
        return {
          ...fechar(c, tamanho.quantidade),
          tamanhoId: tamanho.id,
          tamanho: tamanho.tamanho,
        };
      }),
    })),
  };
}
