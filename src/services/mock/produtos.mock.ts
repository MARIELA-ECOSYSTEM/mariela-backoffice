import { registerMock } from "./mock-transport";
import { ApiError } from "@/types/api";
import {
  calcularFacetasApi,
  filtrarPorSelecao,
  lerSelecaoDaQuery,
} from "@/lib/filtros/facetas-servidor";
import { facetasProduto } from "@/lib/filtros/produtos-facetas";
import type { ApiFieldError } from "@/types/api";
import { agora, calcularMargem, clonar, db, gerarId, precoFinal, recalcularProduto } from "./db";
import { proximoCodigo } from "./sequencias";
import type { NovidadeRequest, Produto, ProdutoPayload, PromocaoRequest } from "@/types/produto";

/** Espelha `@IsNumber({ maxDecimalPlaces: 2 })` do backend (class-validator). */
function temAteDuasCasasDecimais(valor: number): boolean {
  const partes = valor.toString().split(".");
  return partes.length === 1 || partes[1]!.length <= 2;
}

function encontrarProduto(id: string): Produto {
  const produto = db.produtos.find((p) => p.id === id);
  if (!produto) throw ApiError.notFound("Produto não encontrado.");
  return produto;
}

/**
 * O código do produto NÃO vem do cliente: é gerado aqui (e amanhã no NestJS).
 * Por isso não há validação de duplicidade de código no payload.
 */
function validarPayload(payload: Partial<ProdutoPayload>): void {
  const errors: ApiFieldError[] = [];
  if (!payload.nome?.trim()) errors.push({ field: "nome", message: "Nome é obrigatório." });
  if (!payload.categoria?.trim())
    errors.push({ field: "categoria", message: "Categoria é obrigatória." });
  if (!payload.precoCusto || payload.precoCusto <= 0)
    errors.push({ field: "precoCusto", message: "Preço de custo deve ser maior que zero." });
  else if (!temAteDuasCasasDecimais(payload.precoCusto))
    errors.push({ field: "precoCusto", message: "Informe um valor com até 2 casas decimais." });
  if (!payload.precoVenda || payload.precoVenda <= 0)
    errors.push({ field: "precoVenda", message: "Preço de venda deve ser maior que zero." });
  else if (!temAteDuasCasasDecimais(payload.precoVenda))
    errors.push({ field: "precoVenda", message: "Informe um valor com até 2 casas decimais." });

  if (errors.length) throw ApiError.validation("Dados inválidos.", errors);
}

/**
 * Fase 8.3 (DT-02) — espelho de `ProdutosService.criar` do backend (Fase 8.1): mesma `idempotencyKey` + mesmo
 * cadastro (normalizado) → devolve o produto já criado; corpo diferente, ou produto já excluído → 409
 * `IDEMPOTENCY_KEY_CONFLICT`. Sem chave, cada chamada cria um produto, como antes.
 */
const criacoesPorChave = new Map<string, { assinatura: string; produtoId: string }>();

function assinaturaDaCriacao(payload: Partial<ProdutoPayload>): string {
  return JSON.stringify([
    payload.nome?.trim() ?? "",
    payload.descricao?.trim() ?? "",
    payload.categoria?.trim() ?? "",
    payload.colecaoId?.trim() || null,
    payload.campanhaId?.trim() || null,
    payload.fornecedorId?.trim() || null,
    payload.precoCusto ?? null,
    payload.precoVenda ?? null,
    payload.ehNovidade ?? false,
  ]);
}

function replayDaCriacao(
  idempotencyKey: string | undefined,
  payload: Partial<ProdutoPayload>,
): Produto | null {
  const chave = idempotencyKey?.trim();
  if (!chave) return null;
  const anterior = criacoesPorChave.get(chave);
  if (!anterior) return null;
  const conflito = (message: string) =>
    new ApiError({ statusCode: 409, code: "IDEMPOTENCY_KEY_CONFLICT", message });
  if (anterior.assinatura !== assinaturaDaCriacao(payload)) {
    throw conflito(
      "Esta idempotencyKey já foi usada para criar um produto com dados diferentes. Gere uma nova chave para este cadastro.",
    );
  }
  const produto = db.produtos.find((p) => p.id === anterior.produtoId);
  if (!produto) {
    throw conflito(
      "O produto criado com esta idempotencyKey já foi excluído. Gere uma nova chave para cadastrar outro produto.",
    );
  }
  return produto;
}

function ordenar(lista: Produto[], campo: string, ordem: string): Produto[] {
  const fator = ordem === "desc" ? -1 : 1;
  return [...lista].sort((a, b) => {
    switch (campo) {
      case "codProduto":
        return a.codProduto.localeCompare(b.codProduto) * fator;
      case "precoVenda":
        return (precoFinal(a) - precoFinal(b)) * fator;
      case "quantidadeTotal":
        return (a.quantidadeTotal - b.quantidadeTotal) * fator;
      case "criadoEm":
        return (new Date(a.criadoEm).getTime() - new Date(b.criadoEm).getTime()) * fator;
      default:
        return a.nome.localeCompare(b.nome) * fator;
    }
  });
}

export function registerProdutosMocks(): void {
  registerMock("GET", "/produtos", ({ query }) => {
    const busca = String(query["busca"] ?? "")
      .trim()
      .toLowerCase();
    let lista = db.produtos.filter((produto) => {
      // Busca livre: nome, código (PROD-0001) e categoria.
      const alvoBusca = `${produto.nome} ${produto.codProduto} ${produto.categoria}`.toLowerCase();
      if (busca && !alvoBusca.includes(busca)) return false;
      if (query["categoria"] && produto.categoria !== query["categoria"]) return false;
      if (query["colecaoId"] && produto.colecaoId !== query["colecaoId"]) return false;
      if (query["campanhaId"] && produto.campanhaId !== query["campanhaId"]) return false;
      if (query["fornecedorId"] && produto.fornecedorId !== query["fornecedorId"]) return false;
      const disponibilidade = query["disponibilidade"];
      if (disponibilidade === "disponivel" && produto.quantidadeTotal <= 0) return false;
      if (disponibilidade === "sem-estoque" && produto.quantidadeTotal > 0) return false;
      const promocao = query["promocao"];
      if (promocao === "sim" && !produto.ehPromocao) return false;
      if (promocao === "nao" && produto.ehPromocao) return false;
      const novidade = query["novidade"];
      if (novidade === "sim" && !produto.ehNovidade) return false;
      if (novidade === "nao" && produto.ehNovidade) return false;
      return true;
    });

    // Facetas: counts sempre sobre o conjunto completo desta consulta
    // (nunca sobre a página) e recalculados conforme os filtros combinados.
    const selecao = lerSelecaoDaQuery(query, facetasProduto);
    const facets = calcularFacetasApi(lista, facetasProduto, selecao);

    lista = filtrarPorSelecao(lista, facetasProduto, selecao);
    lista = ordenar(lista, String(query["ordenarPor"] ?? "nome"), String(query["ordem"] ?? "asc"));

    return {
      data: clonar(lista),
      meta: { total: lista.length, page: 1, limit: lista.length },
      facets,
    };
  });

  registerMock("GET", "/produtos/:id", ({ params }) => ({
    data: clonar(encontrarProduto(params["id"]!)),
  }));

  registerMock("POST", "/produtos", ({ body }) => {
    const { idempotencyKey, ...payload } = (body ?? {}) as ProdutoPayload & {
      idempotencyKey?: string;
    };
    const replay = replayDaCriacao(idempotencyKey, payload);
    if (replay) return { data: clonar(replay) };
    validarPayload(payload);
    const produto: Produto = {
      id: gerarId("prd"),
      // Sequência monotônica: códigos excluídos nunca são reaproveitados.
      codProduto: proximoCodigo("produto"),
      nome: payload.nome.trim(),
      descricao: payload.descricao?.trim() ?? "",
      categoria: payload.categoria,
      colecaoId: payload.colecaoId ?? null,
      campanhaId: payload.campanhaId ?? null,
      fornecedorId: payload.fornecedorId ?? null,
      precoCusto: payload.precoCusto,
      margemLucro: calcularMargem(payload.precoCusto, payload.precoVenda),
      precoVenda: payload.precoVenda,
      ehNovidade: payload.ehNovidade ?? false,
      ehPromocao: false,
      precoPromocional: null,
      quantidadeTotal: 0,
      estoqueZeradoEm: agora(),
      variantes: [],
      midias: [],
      criadoEm: agora(),
      atualizadoEm: agora(),
    };
    db.produtos.unshift(produto);
    if (idempotencyKey?.trim()) {
      criacoesPorChave.set(idempotencyKey.trim(), {
        assinatura: assinaturaDaCriacao(payload),
        produtoId: produto.id,
      });
    }
    return { data: clonar(produto) };
  });

  registerMock("PUT", "/produtos/:id", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const payload = (body ?? {}) as ProdutoPayload;
    validarPayload(payload);
    // Integridade > conveniência: reduzir o preço de venda para menos do que
    // o preço promocional ativo quebraria o invariante "promocional < venda"
    // silenciosamente — bloqueado, ao invés de desativar a promoção sem avisar.
    if (
      produto.ehPromocao &&
      produto.precoPromocional &&
      payload.precoVenda <= produto.precoPromocional
    ) {
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "precoVenda",
          message:
            "O preço de venda deve ser maior que o preço promocional ativo. Desative a promoção antes de reduzir o preço.",
        },
      ]);
    }
    // O código é imutável: gerado na criação e nunca reeditado.
    produto.nome = payload.nome.trim();
    produto.descricao = payload.descricao?.trim() ?? "";
    produto.categoria = payload.categoria;
    produto.colecaoId = payload.colecaoId ?? null;
    produto.campanhaId = payload.campanhaId ?? null;
    produto.fornecedorId = payload.fornecedorId ?? null;
    produto.precoCusto = payload.precoCusto;
    produto.precoVenda = payload.precoVenda;
    produto.ehNovidade = payload.ehNovidade ?? false;
    recalcularProduto(produto);
    return { data: clonar(produto) };
  });

  registerMock("DELETE", "/produtos/:id", ({ params }) => {
    const index = db.produtos.findIndex((p) => p.id === params["id"]);
    if (index < 0) throw ApiError.notFound("Produto não encontrado.");
    // Fase 8.3 — espelho do backend (Fase 8.1, DT-01): saldo em qualquer tamanho bloqueia a exclusão.
    const pecas = db.produtos[index]!.variantes.reduce(
      (total, variante) =>
        total + variante.tamanhos.reduce((soma, tamanho) => soma + tamanho.quantidade, 0),
      0,
    );
    if (pecas !== 0) {
      const mensagem = `Este produto ainda tem ${pecas} peça(s) em estoque. Zere o estoque de todos os tamanhos com uma saída de estoque (com motivo) antes de excluir o produto.`;
      throw new ApiError({
        statusCode: 409,
        code: "PRODUCT_HAS_STOCK",
        message: mensagem,
        errors: [{ field: "produtoId", message: mensagem }],
      });
    }
    db.produtos.splice(index, 1);
    return { data: { id: params["id"]! } };
  });

  registerMock("PATCH", "/produtos/:id/novidade", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const payload = (body ?? {}) as NovidadeRequest;
    produto.ehNovidade = Boolean(payload.ehNovidade);
    produto.atualizadoEm = agora();
    return { data: clonar(produto) };
  });

  registerMock("PATCH", "/produtos/:id/promocao", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const payload = (body ?? {}) as PromocaoRequest;
    if (payload.ehPromocao) {
      const preco = payload.precoPromocional ?? 0;
      if (preco <= 0)
        throw ApiError.validation("Dados inválidos.", [
          { field: "precoPromocional", message: "Preço promocional deve ser maior que zero." },
        ]);
      if (!temAteDuasCasasDecimais(preco))
        throw ApiError.validation("Dados inválidos.", [
          { field: "precoPromocional", message: "Informe um valor com até 2 casas decimais." },
        ]);
      if (preco >= produto.precoVenda)
        throw ApiError.validation("Dados inválidos.", [
          {
            field: "precoPromocional",
            message: "Preço promocional deve ser menor que o preço de venda.",
          },
        ]);
      produto.ehPromocao = true;
      produto.precoPromocional = preco;
    } else {
      produto.ehPromocao = false;
    }
    recalcularProduto(produto);
    return { data: clonar(produto) };
  });
}
