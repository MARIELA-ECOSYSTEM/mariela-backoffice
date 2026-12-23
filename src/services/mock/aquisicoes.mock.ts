import { registerMock } from "./mock-transport";
import { ApiError } from "@/types/api";
import { agora, clonar, db, gerarId, recalcularProduto } from "./db";
import { registrarNoLedger } from "./estoque.mock";
import { ErroFormacaoPreco, formarPreco, somarReais } from "@/utils/formacao-preco";
import { capaDoProduto } from "@/utils/galeria";
import { normalizarTamanho } from "@/utils/tamanho";
import type {
  Aquisicao,
  CabecalhoAquisicaoPayload,
  CombinacaoAquisicao,
  ItemAquisicao,
  ItemAquisicaoPayload,
  ModoPreco,
} from "@/types/aquisicao";
import type { Produto } from "@/types/produto";

/**
 * Aquisições (spec v3) — espelho SIMPLIFICADO de `AquisicoesService` do backend para o modo demonstração: rascunho sem
 * estoque; confirmação = entrada de todas as combinações; edição da confirmada por quantidades-alvo (abaixo do que já
 * saiu → 409 `QUANTIDADE_ABAIXO_DO_MOVIMENTADO`); descarte do rascunho só desvincula (A-3); concorrência por `versao`.
 * O backend é a autoridade; aqui não há transação nem listas de configuração (cor/tamanho livres).
 */
const aquisicoes: Aquisicao[] = [];
const criacoesPorChave = new Map<string, string>();
let sequenciaAquisicao = 0;

/** Testes unitários (`isolarMockDb`): cópia e restauração do estado das aquisições, que vive fora do `db`. */
export function capturarAquisicoesMock(): {
  aquisicoes: Aquisicao[];
  chaves: [string, string][];
  sequencia: number;
} {
  return {
    aquisicoes: clonar(aquisicoes),
    chaves: [...criacoesPorChave.entries()],
    sequencia: sequenciaAquisicao,
  };
}

export function restaurarAquisicoesMock(estado: ReturnType<typeof capturarAquisicoesMock>): void {
  aquisicoes.splice(0, aquisicoes.length, ...clonar(estado.aquisicoes));
  criacoesPorChave.clear();
  for (const [k, v] of estado.chaves) criacoesPorChave.set(k, v);
  sequenciaAquisicao = estado.sequencia;
}

/** Leitura para os mocks de Dashboard/Relatórios. */
export function listarAquisicoesMock(): readonly Aquisicao[] {
  return aquisicoes;
}

/** Usado pelo mock de produtos: produto num rascunho não pode ser excluído. */
export function aquisicaoEmRascunhoDoProduto(produtoId: string): boolean {
  return aquisicoes.some(
    (a) => a.situacao === "rascunho" && a.itens.some((i) => i.produtoId === produtoId),
  );
}

function conflito(mensagem: string, motivo: string, extra: Record<string, unknown> = {}): ApiError {
  return new ApiError({
    statusCode: 409,
    code: "CONFLICT",
    message: mensagem,
    detalhes: { motivo, ...extra },
  });
}

function encontrar(id: string): Aquisicao {
  const aquisicao = aquisicoes.find((a) => a.id === id);
  if (!aquisicao) throw ApiError.notFound("Aquisição não encontrada.");
  return aquisicao;
}

function exigirVersao(aquisicao: Aquisicao, versao: unknown): void {
  if (Number(versao) !== aquisicao.versao)
    throw conflito(
      "A aquisição foi alterada por outra operação. Recarregue e tente novamente.",
      "AQUISICAO_ALTERADA",
      {
        versaoAtual: aquisicao.versao,
      },
    );
}

function salvar(aquisicao: Aquisicao): Aquisicao {
  aquisicao.totalMercadorias = somarReais(aquisicao.itens.map((i) => i.custoTotal));
  aquisicao.receitaPotencial = somarReais(aquisicao.itens.map((i) => i.receitaPotencial));
  aquisicao.desembolsoTotal = somarReais([aquisicao.totalMercadorias, aquisicao.valorOperacional]);
  aquisicao.quantidadeProdutos = aquisicao.itens.length;
  aquisicao.quantidadeUnidades = aquisicao.itens.reduce((t, i) => t + i.quantidadeTotal, 0);
  aquisicao.versao += 1;
  aquisicao.atualizadoEm = agora();
  return aquisicao;
}

function validarCabecalho(payload: Partial<CabecalhoAquisicaoPayload>): CabecalhoAquisicaoPayload {
  const erros: { field: string; message: string }[] = [];
  if (!payload.data || !/^\d{4}-\d{2}-\d{2}/.test(payload.data))
    erros.push({ field: "data", message: "Informe a data da compra." });
  else if (payload.data.slice(0, 10) > new Date().toISOString().slice(0, 10))
    erros.push({ field: "data", message: "A data da compra não pode estar no futuro." });
  if (!payload.local?.trim()) erros.push({ field: "local", message: "Informe o local da compra." });
  if (!payload.cidade?.trim()) erros.push({ field: "cidade", message: "Informe a cidade." });
  if (!payload.uf?.trim()) erros.push({ field: "uf", message: "Informe a UF." });
  if ((payload.valorOperacional ?? 0) < 0)
    erros.push({
      field: "valorOperacional",
      message: "O valor operacional não pode ser negativo.",
    });
  if (erros.length) throw ApiError.validation("Dados inválidos.", erros);
  return payload as CabecalhoAquisicaoPayload;
}

function aplicarCabecalho(aquisicao: Aquisicao, payload: CabecalhoAquisicaoPayload): void {
  aquisicao.data = `${payload.data.slice(0, 10)}T12:00:00.000Z`;
  aquisicao.local = payload.local.trim();
  aquisicao.cidade = payload.cidade.trim();
  aquisicao.uf = payload.uf.trim().toUpperCase();
  aquisicao.observacao = payload.observacao?.trim() || null;
  aquisicao.valorOperacional = payload.valorOperacional ?? 0;
  aquisicao.complementoOperacional = payload.complementoOperacional?.trim() || null;
}

function formar(
  payload: {
    custoUnitario: number;
    modoPreco: ModoPreco;
    percentualAcrescimo?: number | null;
    precoSugerido?: number | null;
  },
  quantidade: number,
) {
  try {
    return formarPreco({ ...payload, quantidade });
  } catch (erro) {
    if (erro instanceof ErroFormacaoPreco)
      throw new ApiError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: erro.message,
        errors: [{ field: erro.campo, message: erro.message }],
        detalhes: { motivo: erro.codigo },
      });
    throw erro;
  }
}

const chave = (cor: string, tamanho: string) =>
  `${cor.trim().toLowerCase()}|${normalizarTamanho(tamanho)}`;

function validarCombinacoes(
  payload: ItemAquisicaoPayload,
): { cor: string; tamanho: string; quantidade: number }[] {
  const vistos = new Set<string>();
  return (payload.combinacoes ?? []).map((c, indice) => {
    if (!c.cor?.trim() || !c.tamanho?.trim() || !Number.isInteger(c.quantidade) || c.quantidade < 1)
      throw ApiError.validation("Dados inválidos.", [
        { field: `combinacoes.${indice}`, message: "Combinação inválida." },
      ]);
    const k = chave(c.cor, c.tamanho);
    if (vistos.has(k))
      throw ApiError.validation("Dados inválidos.", [
        {
          field: `combinacoes.${indice}`,
          message: `A combinação ${c.cor} / ${c.tamanho} aparece mais de uma vez.`,
        },
      ]);
    vistos.add(k);
    return { cor: c.cor.trim(), tamanho: normalizarTamanho(c.tamanho), quantidade: c.quantidade };
  });
}

/** Ajusta o saldo de uma combinação no produto (cria cor/tamanho na entrada) e registra no ledger. */
function movimentar(
  produto: Produto,
  aquisicao: Aquisicao,
  cor: string,
  tamanho: string,
  delta: number,
  origem: "aquisicao" | "aquisicao_ajuste",
) {
  let variante = produto.variantes.find((v) => v.cor.toLowerCase() === cor.toLowerCase());
  if (!variante) {
    variante = {
      id: gerarId("var"),
      codVariante: `${produto.codProduto}-${cor.toUpperCase()}`,
      cor,
      quantidadeVariante: 0,
      midiaPrincipalId: null,
      tamanhos: [],
    };
    produto.variantes.push(variante);
  }
  let alvo = variante.tamanhos.find((t) => normalizarTamanho(t.tamanho) === tamanho);
  if (!alvo) {
    alvo = { id: gerarId("tam"), tamanho, quantidade: 0 };
    variante.tamanhos.push(alvo);
  }
  alvo.quantidade += delta;
  registrarNoLedger(
    delta > 0 ? "entrada" : "saida",
    produto.id,
    variante.id,
    alvo,
    Math.abs(delta),
    `Aquisição ${aquisicao.codAquisicao}`,
    {
      origem,
      aquisicaoId: aquisicao.id,
    },
  );
  return { varianteId: variante.id, codVariante: variante.codVariante, tamanhoId: alvo.id };
}

function aplicarDiferencas(
  aquisicao: Aquisicao,
  produto: Produto,
  atuais: CombinacaoAquisicao[],
  alvo: { cor: string; tamanho: string; quantidade: number }[],
  origem: "aquisicao" | "aquisicao_ajuste",
): CombinacaoAquisicao[] {
  // Valida tudo antes de mexer (o backend faz numa transação).
  for (const atual of atuais) {
    const novo =
      alvo.find((c) => chave(c.cor, c.tamanho) === chave(atual.cor, atual.tamanho))?.quantidade ??
      0;
    const reducao = atual.quantidade - novo;
    if (reducao <= 0) continue;
    const saldo =
      produto.variantes
        .find((v) => v.id === atual.varianteId)
        ?.tamanhos.find((t) => t.id === atual.tamanhoId)?.quantidade ?? 0;
    if (reducao > saldo) {
      const minimo = atual.quantidade - saldo;
      throw conflito(
        `${atual.cor} / ${atual.tamanho}: já saíram ${minimo} unidade(s). A quantidade não pode ficar abaixo de ${minimo}.`,
        "QUANTIDADE_ABAIXO_DO_MOVIMENTADO",
        { cor: atual.cor, tamanho: atual.tamanho, minimo },
      );
    }
  }
  const resultado: CombinacaoAquisicao[] = [];
  for (const c of alvo) {
    const anterior =
      atuais.find((a) => chave(a.cor, a.tamanho) === chave(c.cor, c.tamanho))?.quantidade ?? 0;
    const delta = c.quantidade - anterior;
    const ids =
      delta !== 0
        ? movimentar(produto, aquisicao, c.cor, c.tamanho, delta, origem)
        : idsDe(produto, c.cor, c.tamanho);
    resultado.push({ ...c, ...ids });
  }
  for (const a of atuais) {
    if (!alvo.some((c) => chave(c.cor, c.tamanho) === chave(a.cor, a.tamanho)) && a.quantidade > 0)
      movimentar(produto, aquisicao, a.cor, a.tamanho, -a.quantidade, "aquisicao_ajuste");
  }
  recalcularProduto(produto);
  return resultado;
}

function idsDe(produto: Produto | undefined, cor: string, tamanho: string) {
  const variante = produto?.variantes.find((v) => v.cor.toLowerCase() === cor.toLowerCase());
  const t = variante?.tamanhos.find((x) => normalizarTamanho(x.tamanho) === tamanho);
  return {
    varianteId: variante?.id ?? null,
    codVariante: variante?.codVariante ?? null,
    tamanhoId: t?.id ?? null,
  };
}

function comEstadoAtual(aquisicao: Aquisicao): Aquisicao {
  const copia = clonar(aquisicao);
  copia.itens = copia.itens.map((item) => {
    const produto = db.produtos.find((p) => p.id === item.produtoId);
    return {
      ...item,
      produtoExiste: Boolean(produto),
      precoVendaAtual: produto?.precoVenda ?? null,
      estoqueAtual: produto?.quantidadeTotal ?? null,
      foto: produto ? capaDoProduto(produto) : null,
    };
  });
  return copia;
}

export function registerAquisicoesMocks(): void {
  registerMock("GET", "/aquisicoes", ({ query }) => {
    const page = Number(query["page"] ?? 1);
    const limit = Number(query["limit"] ?? 20);
    const busca = String(query["busca"] ?? "")
      .trim()
      .toLowerCase();
    const situacao = query["situacao"] ? String(query["situacao"]) : undefined;
    const de = query["de"] ? String(query["de"]) : undefined;
    const ate = query["ate"] ? String(query["ate"]) : undefined;
    const filtradas = aquisicoes
      .filter(
        (a) =>
          (!situacao || a.situacao === situacao) &&
          (!de || a.data.slice(0, 10) >= de) &&
          (!ate || a.data.slice(0, 10) <= ate) &&
          (!busca ||
            [a.codAquisicao, a.local, a.cidade].some((t) => t.toLowerCase().includes(busca))),
      )
      .sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm.localeCompare(a.criadoEm));
    return {
      data: clonar(filtradas.slice((page - 1) * limit, page * limit)),
      meta: {
        total: filtradas.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filtradas.length / limit)),
      },
    };
  });

  registerMock("POST", "/aquisicoes/previa-preco", ({ body }) => {
    const payload = (body ?? {}) as ItemAquisicaoPayload & { quantidade?: number };
    return { data: formar(payload, payload.quantidade ?? 1) };
  });

  registerMock("GET", "/aquisicoes/ultimo-custo", ({ query }) => {
    const nome = String(query["nome"] ?? "")
      .trim()
      .toLowerCase();
    const categoria = String(query["categoria"] ?? "")
      .trim()
      .toLowerCase();
    const ignorar = query["ignorarAquisicaoId"] ? String(query["ignorarAquisicaoId"]) : null;
    if (!nome) return { data: null };
    const candidatas = aquisicoes
      .filter((a) => a.situacao === "confirmada" && a.id !== ignorar)
      .sort((a, b) => b.data.localeCompare(a.data));
    for (const a of candidatas) {
      const item = a.itens.find(
        (i) =>
          i.nomeProduto.trim().toLowerCase() === nome &&
          i.categoria.trim().toLowerCase() === categoria,
      );
      if (item)
        return {
          data: {
            custoUnitario: item.custoUnitario,
            precoSugerido: item.precoSugerido,
            data: a.data.slice(0, 10),
            local: a.local,
            cidade: a.cidade,
            uf: a.uf,
            aquisicaoId: a.id,
            codAquisicao: a.codAquisicao,
          },
        };
    }
    return { data: null };
  });

  registerMock("GET", "/aquisicoes/:id", ({ params }) => ({
    data: comEstadoAtual(encontrar(params["id"]!)),
  }));

  registerMock("POST", "/aquisicoes", ({ body }) => {
    const { idempotencyKey, ...resto } = (body ?? {}) as CabecalhoAquisicaoPayload & {
      idempotencyKey?: string;
    };
    const anterior = idempotencyKey ? criacoesPorChave.get(idempotencyKey) : undefined;
    if (anterior) return { data: clonar(encontrar(anterior)) };
    const payload = validarCabecalho(resto);
    sequenciaAquisicao += 1;
    const aquisicao: Aquisicao = {
      id: gerarId("aq"),
      codAquisicao: `AQ-${String(sequenciaAquisicao).padStart(6, "0")}`,
      situacao: "rascunho",
      data: "",
      local: "",
      cidade: "",
      uf: "",
      observacao: null,
      valorOperacional: 0,
      complementoOperacional: null,
      itens: [],
      totalMercadorias: 0,
      desembolsoTotal: 0,
      quantidadeProdutos: 0,
      quantidadeUnidades: 0,
      receitaPotencial: 0,
      confirmadaEm: null,
      versao: -1,
      criadoEm: agora(),
      atualizadoEm: agora(),
    };
    aplicarCabecalho(aquisicao, payload);
    aquisicoes.unshift(salvar(aquisicao));
    if (idempotencyKey) criacoesPorChave.set(idempotencyKey, aquisicao.id);
    return { data: clonar(aquisicao) };
  });

  registerMock("PATCH", "/aquisicoes/:id", ({ params, body }) => {
    const aquisicao = encontrar(params["id"]!);
    const { versao, ...resto } = (body ?? {}) as CabecalhoAquisicaoPayload & { versao: number };
    exigirVersao(aquisicao, versao);
    aplicarCabecalho(aquisicao, validarCabecalho(resto));
    return { data: comEstadoAtual(salvar(aquisicao)) };
  });

  registerMock("PUT", "/aquisicoes/:id/itens/:produtoId", ({ params, body }) => {
    const aquisicao = encontrar(params["id"]!);
    const produtoId = params["produtoId"]!;
    const payload = (body ?? {}) as ItemAquisicaoPayload;
    const alvo = validarCombinacoes(payload);
    const soma = alvo.reduce((t, c) => t + c.quantidade, 0);
    if (payload.quantidadeTotal !== undefined && payload.quantidadeTotal !== soma)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "quantidadeTotal",
          message: `A quantidade total (${payload.quantidadeTotal}) é diferente da soma das combinações (${soma}).`,
        },
      ]);
    const preco = formar(payload, soma);
    exigirVersao(aquisicao, payload.versao);
    const indice = aquisicao.itens.findIndex((i) => i.produtoId === produtoId);
    const atual = indice >= 0 ? aquisicao.itens[indice]! : null;
    const produto = db.produtos.find((p) => p.id === produtoId);

    if (!atual) {
      if (!produto) throw ApiError.notFound("Produto não encontrado.");
      if (produto.aquisicaoId && produto.aquisicaoId !== aquisicao.id)
        throw conflito(
          "Este produto já pertence a outra aquisição. Cada nova compra deve ser um novo cadastro de produto.",
          "PRODUTO_EM_OUTRA_AQUISICAO",
        );
      if (produto.quantidadeTotal > 0 || produto.custo?.definidoEm)
        throw conflito(
          "Este produto já tem estoque registrado (abertura ou outra entrada). Cadastre um novo produto para esta aquisição.",
          "PRODUTO_COM_ESTOQUE",
        );
      produto.aquisicaoId = aquisicao.id;
    }

    let combinacoes: CombinacaoAquisicao[];
    if (aquisicao.situacao === "rascunho")
      combinacoes = alvo.map((c) => ({ ...c, ...idsDe(produto, c.cor, c.tamanho) }));
    else if (produto) {
      combinacoes = aplicarDiferencas(
        aquisicao,
        produto,
        atual?.combinacoes ?? [],
        alvo,
        atual ? "aquisicao_ajuste" : "aquisicao",
      );
      produto.custo = { unitario: preco.custoUnitario, classificacao: "real", definidoEm: agora() };
    } else {
      const mesmas =
        atual &&
        atual.combinacoes.length === alvo.length &&
        alvo.every((c) =>
          atual.combinacoes.some(
            (a) =>
              chave(a.cor, a.tamanho) === chave(c.cor, c.tamanho) && a.quantidade === c.quantidade,
          ),
        );
      if (!mesmas)
        throw conflito(
          "O produto deste item foi excluído: as quantidades não podem mais ser alteradas.",
          "PRODUTO_EXCLUIDO",
        );
      combinacoes = atual!.combinacoes;
    }

    const item: ItemAquisicao = {
      id: atual?.id ?? gerarId("item"),
      produtoId,
      codProduto: produto?.codProduto ?? atual!.codProduto,
      nomeProduto: produto?.nome ?? atual!.nomeProduto,
      categoria: produto?.categoria ?? atual!.categoria,
      fornecedorId: produto?.fornecedorId ?? atual?.fornecedorId ?? null,
      custoUnitario: preco.custoUnitario,
      modoPreco: preco.modoPreco,
      percentualAcrescimo: preco.percentualAcrescimo,
      precoSugerido: preco.precoSugerido,
      quantidadeTotal: soma,
      custoTotal: preco.custoTotal,
      receitaPotencial: preco.receitaPotencial,
      combinacoes,
    };
    if (atual) aquisicao.itens.splice(indice, 1, item);
    else aquisicao.itens.push(item);
    return { data: comEstadoAtual(salvar(aquisicao)) };
  });

  registerMock("DELETE", "/aquisicoes/:id/itens/:produtoId", ({ params, query }) => {
    const aquisicao = encontrar(params["id"]!);
    const indice = aquisicao.itens.findIndex((i) => i.produtoId === params["produtoId"]);
    if (indice < 0) return { data: comEstadoAtual(aquisicao) };
    exigirVersao(aquisicao, query["versao"]);
    const item = aquisicao.itens[indice]!;
    const produto = db.produtos.find((p) => p.id === item.produtoId);
    if (aquisicao.situacao === "confirmada") {
      if (!produto)
        throw conflito(
          "O produto deste item foi excluído: o item não pode ser removido da aquisição.",
          "PRODUTO_EXCLUIDO",
        );
      aplicarDiferencas(aquisicao, produto, item.combinacoes, [], "aquisicao_ajuste");
    }
    aquisicao.itens.splice(indice, 1);
    if (produto && produto.aquisicaoId === aquisicao.id) {
      produto.aquisicaoId = null;
      if (aquisicao.situacao === "confirmada")
        produto.custo = { unitario: null, classificacao: "desconhecido", definidoEm: null };
    }
    return { data: comEstadoAtual(salvar(aquisicao)) };
  });

  registerMock("POST", "/aquisicoes/:id/confirmar", ({ params, body }) => {
    const aquisicao = encontrar(params["id"]!);
    if (aquisicao.situacao === "confirmada") return { data: comEstadoAtual(aquisicao) };
    exigirVersao(aquisicao, ((body ?? {}) as { versao?: number }).versao);
    if (aquisicao.itens.length === 0)
      throw ApiError.validation("Inclua ao menos um produto antes de confirmar a aquisição.");
    for (const item of aquisicao.itens) {
      const produto = db.produtos.find((p) => p.id === item.produtoId);
      if (!produto || produto.aquisicaoId !== aquisicao.id)
        throw conflito(
          `O produto ${item.codProduto} não existe mais ou não está vinculado a esta aquisição.`,
          "PRODUTO_INDISPONIVEL",
        );
    }
    for (const item of aquisicao.itens) {
      const produto = db.produtos.find((p) => p.id === item.produtoId)!;
      item.combinacoes = aplicarDiferencas(aquisicao, produto, [], item.combinacoes, "aquisicao");
      produto.custo = { unitario: item.custoUnitario, classificacao: "real", definidoEm: agora() };
    }
    aquisicao.situacao = "confirmada";
    aquisicao.confirmadaEm = agora();
    return { data: comEstadoAtual(salvar(aquisicao)) };
  });

  registerMock("DELETE", "/aquisicoes/:id", ({ params }) => {
    const indice = aquisicoes.findIndex((a) => a.id === params["id"]);
    if (indice < 0) return { data: { id: params["id"]! } };
    const aquisicao = aquisicoes[indice]!;
    if (aquisicao.situacao !== "rascunho")
      throw conflito(
        "Uma aquisição confirmada não pode ser descartada. Edite as quantidades se precisar corrigir.",
        "AQUISICAO_CONFIRMADA",
      );
    // A-3: só desvincula; os produtos continuam cadastros normais, sem estoque.
    for (const item of aquisicao.itens) {
      const produto = db.produtos.find((p) => p.id === item.produtoId);
      if (produto && produto.aquisicaoId === aquisicao.id) produto.aquisicaoId = null;
    }
    aquisicoes.splice(indice, 1);
    return { data: { id: aquisicao.id } };
  });
}
