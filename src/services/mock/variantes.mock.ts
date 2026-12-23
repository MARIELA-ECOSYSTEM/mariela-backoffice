import { congelarCustoDeAberturaMock, registrarNoLedger } from "./estoque.mock";
import { registerMock } from "./mock-transport";
import { ApiError } from "@/types/api";
import type { ApiFieldError } from "@/types/api";
import { clonar, db, gerarId, recalcularProduto } from "./db";
import { formatarCodigoVariante } from "@/lib/codigos";
import type { Produto } from "@/types/produto";
import { conflitoTamanhoUnico, normalizarTamanho, tamanhosDaVariante } from "@/utils/tamanho";
import {
  LIMITE_TAMANHOS_POR_LOTE,
  type AdicionarTamanhoRequest,
  type AdicionarTamanhosLoteRequest,
  type CriarVarianteRequest,
  type Variante,
} from "@/types/variante";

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

function validarVariante(
  produto: Produto,
  payload: Partial<CriarVarianteRequest>,
  idAtual?: string,
): void {
  const errors: ApiFieldError[] = [];
  if (!payload.cor?.trim()) errors.push({ field: "cor", message: "Cor é obrigatória." });
  if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

  const corDuplicada = produto.variantes.some(
    (v) => v.cor.toLowerCase() === payload.cor!.trim().toLowerCase() && v.id !== idAtual,
  );
  if (corDuplicada) {
    throw ApiError.validation("Dados inválidos.", [
      { field: "cor", message: "Esta cor já está cadastrada neste produto." },
    ]);
  }
}

/** Aplica a regra do tamanho único (U) dentro da variante. */
function validarRegraTamanhoUnico(variante: Variante, tamanho: string): void {
  const conflito = conflitoTamanhoUnico(tamanhosDaVariante(variante), tamanho);
  if (conflito)
    throw ApiError.validation("Dados inválidos.", [{ field: "tamanho", message: conflito }]);
}

/** Aquisições — produto de aquisição recebe estoque só pela aquisição (espelho do backend: 422). */
function recusarSaldoInicialDeAquisicao(produto: Produto, quantidade: number): void {
  if (!produto.aquisicaoId || quantidade <= 0) return;
  const mensagem =
    "Este produto pertence a uma aquisição: as quantidades entram pela aquisição. Cadastre o tamanho com quantidade 0 ou edite a aquisição.";
  throw new ApiError({
    statusCode: 422,
    code: "VALIDATION_ERROR",
    message: mensagem,
    errors: [{ field: "quantidade", message: mensagem }],
  });
}

export function registerVariantesMocks(): void {
  registerMock("GET", "/produtos/:id/variantes", ({ params }) => ({
    data: clonar(encontrarProduto(params["id"]!).variantes),
  }));

  registerMock("POST", "/produtos/:id/variantes", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const payload = (body ?? {}) as CriarVarianteRequest;
    validarVariante(produto, payload);
    const variante: Variante = {
      id: gerarId("var"),
      // O código NÃO vem do cliente: é derivado do código do produto + cor.
      codVariante: formatarCodigoVariante(produto.codProduto, payload.cor.trim()),
      cor: payload.cor.trim(),
      quantidadeVariante: 0,
      midiaPrincipalId: null,
      tamanhos: [],
    };
    produto.variantes.push(variante);
    recalcularProduto(produto);
    return { data: clonar(variante) };
  });

  registerMock("PUT", "/produtos/:id/variantes/:varianteId", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const variante = encontrarVariante(produto, params["varianteId"]!);
    const payload = (body ?? {}) as CriarVarianteRequest;
    validarVariante(produto, payload, variante.id);
    // codVariante é imutável após a criação (decisão de negócio já aprovada no
    // backend): editar a cor NÃO recalcula o código, só o registro de exibição.
    variante.cor = payload.cor.trim();
    recalcularProduto(produto);
    return { data: clonar(variante) };
  });

  registerMock("DELETE", "/produtos/:id/variantes/:varianteId", ({ params }) => {
    const produto = encontrarProduto(params["id"]!);
    const index = produto.variantes.findIndex((v) => v.id === params["varianteId"]);
    if (index < 0) throw ApiError.notFound("Variante não encontrada.");
    // Fase 7 — mesma regra do backend: variante com fotos na galeria não é removida (422).
    const fotos = (produto.midias ?? []).filter(
      (m) => m.varianteId === params["varianteId"],
    ).length;
    if (fotos > 0) {
      throw new ApiError({
        statusCode: 422,
        code: "VALIDATION_ERROR",
        message: `Esta variante ainda tem ${fotos} foto(s) na galeria. Remova as fotos da variante antes de removê-la.`,
        errors: [
          { field: "varianteId", message: "Remova as fotos da variante antes de removê-la." },
        ],
      });
    }
    produto.variantes.splice(index, 1);
    recalcularProduto(produto);
    return { data: clonar(produto) };
  });

  registerMock("POST", "/produtos/:id/variantes/:varianteId/tamanhos", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const variante = encontrarVariante(produto, params["varianteId"]!);
    const payload = (body ?? {}) as AdicionarTamanhoRequest;

    const errors: ApiFieldError[] = [];
    if (!payload.tamanho?.trim())
      errors.push({ field: "tamanho", message: "Tamanho é obrigatório." });
    if (payload.quantidade === undefined || payload.quantidade < 0)
      errors.push({ field: "quantidade", message: "Quantidade deve ser maior ou igual a zero." });
    if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

    const tamanho = normalizarTamanho(payload.tamanho);

    const duplicado = variante.tamanhos.some((t) => normalizarTamanho(t.tamanho) === tamanho);
    if (duplicado) {
      throw ApiError.validation("Dados inválidos.", [
        { field: "tamanho", message: "Este tamanho já está cadastrado nesta variante." },
      ]);
    }

    validarRegraTamanhoUnico(variante, tamanho);
    recusarSaldoInicialDeAquisicao(produto, payload.quantidade);
    if (payload.quantidade > 0) congelarCustoDeAberturaMock(produto, payload.custoAbertura);

    const novo = { id: gerarId("tam"), tamanho, quantidade: payload.quantidade };
    variante.tamanhos.push(novo);
    if (novo.quantidade > 0)
      registrarNoLedger(
        "entrada",
        produto.id,
        variante.id,
        novo,
        novo.quantidade,
        "Abertura de estoque",
        { origem: "abertura" },
      );
    recalcularProduto(produto);
    return { data: clonar(variante) };
  });

  // Fase 8.6 (A-03) — espelho de `ProdutosService.adicionarTamanhos` (backend): todos entram, ou nenhum.
  registerMock("POST", "/produtos/:id/variantes/:varianteId/tamanhos/lote", ({ params, body }) => {
    const produto = encontrarProduto(params["id"]!);
    const variante = encontrarVariante(produto, params["varianteId"]!);
    const itens = ((body ?? {}) as Partial<AdicionarTamanhosLoteRequest>).tamanhos;
    if (!Array.isArray(itens) || itens.length === 0)
      throw ApiError.validation("Dados inválidos.", [
        { field: "tamanhos", message: "Informe ao menos um tamanho." },
      ]);
    if (itens.length > LIMITE_TAMANHOS_POR_LOTE)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "tamanhos",
          message: `Informe no máximo ${LIMITE_TAMANHOS_POR_LOTE} tamanhos por vez.`,
        },
      ]);
    const errors: ApiFieldError[] = [];
    itens.forEach((item, i) => {
      if (!item?.tamanho?.trim())
        errors.push({ field: `tamanhos.${i}.tamanho`, message: "Tamanho é obrigatório." });
      if (!Number.isInteger(item?.quantidade) || (item?.quantidade ?? -1) < 0)
        errors.push({
          field: `tamanhos.${i}.quantidade`,
          message: "Quantidade deve ser maior ou igual a zero.",
        });
    });
    if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

    // Simula o lote numa cópia: qualquer recusa desfaz tudo.
    const existentes = tamanhosDaVariante(variante);
    const novos: string[] = [];
    itens.forEach((item, i) => {
      const tamanho = normalizarTamanho(item.tamanho);
      const campo = `tamanhos.${i}.tamanho`;
      if (novos.includes(tamanho))
        throw ApiError.validation("Dados inválidos.", [
          { field: campo, message: `O tamanho ${tamanho} aparece mais de uma vez no lote.` },
        ]);
      if (existentes.includes(tamanho))
        throw ApiError.validation("Dados inválidos.", [
          { field: campo, message: `O tamanho ${tamanho} já está cadastrado nesta variante.` },
        ]);
      const conflito = conflitoTamanhoUnico([...existentes, ...novos], tamanho);
      if (conflito)
        throw ApiError.validation("Dados inválidos.", [{ field: campo, message: conflito }]);
      novos.push(tamanho);
    });
    const somaInicial = itens.reduce((total, item) => total + item.quantidade, 0);
    recusarSaldoInicialDeAquisicao(produto, somaInicial);
    if (somaInicial > 0)
      congelarCustoDeAberturaMock(
        produto,
        ((body ?? {}) as AdicionarTamanhosLoteRequest).custoAbertura,
      );
    itens.forEach((item, i) => {
      const novo = { id: gerarId("tam"), tamanho: novos[i]!, quantidade: item.quantidade };
      variante.tamanhos.push(novo);
      if (novo.quantidade > 0)
        registrarNoLedger(
          "entrada",
          produto.id,
          variante.id,
          novo,
          novo.quantidade,
          "Abertura de estoque",
          { origem: "abertura" },
        );
    });
    recalcularProduto(produto);
    return { data: clonar(variante) };
  });

  registerMock(
    "DELETE",
    "/produtos/:id/variantes/:varianteId/tamanhos/:tamanhoId",
    ({ params }) => {
      const produto = encontrarProduto(params["id"]!);
      const variante = encontrarVariante(produto, params["varianteId"]!);
      const index = variante.tamanhos.findIndex((t) => t.id === params["tamanhoId"]);
      if (index < 0) throw ApiError.notFound("Tamanho não encontrado.");
      variante.tamanhos.splice(index, 1);
      recalcularProduto(produto);
      return { data: clonar(variante) };
    },
  );
}
