/**
 * Aquisições (spec v3) — Backoffice: regras de exibição (`utils/produto.ts`) e o espelho da Mock API (aquisição em
 * rascunho → confirmação → edição por quantidades-alvo → recusa abaixo do movimentado; descarte só desvincula (A-3);
 * exclusão física com 7 dias e relatório em lote; custo da abertura). Tudo em memória, nenhuma rede.
 */
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/types/api";
import type { Aquisicao } from "@/types/aquisicao";
import type { ContadoresProduto } from "@/types/estoque";
import type { Produto, ResultadoExclusaoEmLote } from "@/types/produto";
import type { Variante } from "@/types/variante";
import { handleMockRequest } from "@/services/mock/mock-transport";
import { db } from "@/services/mock/db";
import { aptoParaExclusaoEm, rotuloCustoDoLote, situacaoExclusao } from "@/utils/produto";
import { custoAberturaDoEstado, pedeCustoAbertura } from "@/utils/custo-abertura";
import { lerValor } from "@/utils/valor-digitado";
import { isolarMockDb } from "./apoio/mock-db";

isolarMockDb();

const DIA = 86_400_000;
type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function pedir<T>(
  method: Metodo,
  path: string,
  body?: unknown,
  params: Record<string, unknown> = {},
) {
  return handleMockRequest<T>({ method, path, params, body, token: "t" });
}

async function erroDe(promessa: Promise<unknown>): Promise<ApiError> {
  const erro = await promessa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(erro).toBeInstanceOf(ApiError);
  return erro as ApiError;
}

async function novoProduto(nome: string, precoVenda = 120): Promise<Produto> {
  const { data } = await pedir<Produto>("POST", "/produtos", {
    nome,
    categoria: "Vestidos",
    precoVenda,
    ehNovidade: false,
  });
  return data;
}

function hoje(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("utils de exibição", () => {
  const base = {
    quantidadeTotal: 0,
    aquisicaoId: null,
    criadoEm: new Date(Date.now() - 3 * DIA).toISOString(),
  };

  test("apto à exclusão: 7 dias depois de zerar; nunca estocado e sem aquisição conta do cadastro", () => {
    const zerado = new Date(Date.now() - 8 * DIA).toISOString();
    expect(aptoParaExclusaoEm({ ...base, estoqueZeradoEm: zerado })!.getTime()).toBeLessThan(
      Date.now(),
    );
    expect(situacaoExclusao({ ...base, estoqueZeradoEm: zerado })).toEqual({
      apto: true,
      texto: "Apto à exclusão",
    });
    expect(situacaoExclusao({ ...base, estoqueZeradoEm: null })).toEqual({
      apto: false,
      texto: "Zerado — apto em 4 dias",
    });
    expect(aptoParaExclusaoEm({ ...base, estoqueZeradoEm: null, aquisicaoId: "aq" })).toBeNull();
    expect(aptoParaExclusaoEm({ ...base, quantidadeTotal: 2, estoqueZeradoEm: zerado })).toBeNull();
  });

  test("rótulo do custo do lote: real, estimado e desconhecido", () => {
    expect(
      rotuloCustoDoLote({ custo: { unitario: 50, classificacao: "real", definidoEm: "x" } })
        .classificacao,
    ).toBe("real");
    expect(
      rotuloCustoDoLote({ custo: { unitario: 50, classificacao: "estimado", definidoEm: "x" } })
        .texto,
    ).toContain("Custo estimado");
    expect(rotuloCustoDoLote({}).texto).toBe("Custo desconhecido");
  });

  test("custo da abertura: só sem aquisição e sem custo definido; real exige valor positivo", () => {
    expect(
      pedeCustoAbertura({
        aquisicaoId: null,
        custo: { unitario: null, classificacao: "desconhecido", definidoEm: null },
      }),
    ).toBe(true);
    expect(pedeCustoAbertura({ aquisicaoId: "aq" })).toBe(false);
    expect(
      pedeCustoAbertura({
        aquisicaoId: null,
        custo: { unitario: 10, classificacao: "real", definidoEm: "x" },
      }),
    ).toBe(false);
    expect(custoAberturaDoEstado({ modo: "real", custoReal: "12,50" })).toEqual({
      modo: "real",
      unitario: 12.5,
    });
    expect(typeof custoAberturaDoEstado({ modo: "real", custoReal: "" })).toBe("string");
    expect(custoAberturaDoEstado({ modo: "desconhecido", custoReal: "" })).toEqual({
      modo: "desconhecido",
    });
    expect(lerValor("1.234,56")).toBe(1234.56);
    expect(lerValor(" ")).toBeNull();
  });
});

describe("Mock API — aquisição", () => {
  test("rascunho não movimenta; confirmação entra no estoque com custo real; edição abaixo do movimentado → 409", async () => {
    const produto = await novoProduto("Aq Vestido Lote");
    const { data: rascunho } = await pedir<Aquisicao>("POST", "/aquisicoes", {
      data: hoje(),
      local: "Feira",
      cidade: "Goiânia",
      uf: "GO",
      valorOperacional: 30,
      idempotencyKey: "chave-aq-1",
    });
    // Mesma chave → mesmo rascunho.
    const repetido = await pedir<Aquisicao>("POST", "/aquisicoes", {
      data: hoje(),
      local: "Feira",
      cidade: "Goiânia",
      uf: "GO",
      idempotencyKey: "chave-aq-1",
    });
    expect(repetido.data.id).toBe(rascunho.id);

    const { data: comItem } = await pedir<Aquisicao>(
      "PUT",
      `/aquisicoes/${rascunho.id}/itens/${produto.id}`,
      {
        custoUnitario: 50,
        modoPreco: "percentual",
        percentualAcrescimo: 100,
        combinacoes: [
          { cor: "Azul", tamanho: "M", quantidade: 3 },
          { cor: "Azul", tamanho: "G", quantidade: 2 },
        ],
        versao: rascunho.versao,
      },
    );
    expect(comItem.itens[0]).toMatchObject({
      precoSugerido: 100,
      quantidadeTotal: 5,
      custoTotal: 250,
    });
    expect(comItem.desembolsoTotal).toBe(280);
    expect(db.produtos.find((p) => p.id === produto.id)!.quantidadeTotal).toBe(0);

    // Versão desatualizada → 409 AQUISICAO_ALTERADA.
    const conflito = await erroDe(
      pedir("POST", `/aquisicoes/${rascunho.id}/confirmar`, { versao: rascunho.versao }),
    );
    expect(conflito.detalhes).toMatchObject({ motivo: "AQUISICAO_ALTERADA" });

    const { data: confirmada } = await pedir<Aquisicao>(
      "POST",
      `/aquisicoes/${rascunho.id}/confirmar`,
      { versao: comItem.versao },
    );
    expect(confirmada.situacao).toBe("confirmada");
    const atual = db.produtos.find((p) => p.id === produto.id)!;
    expect(atual.quantidadeTotal).toBe(5);
    expect(atual.custo).toMatchObject({ unitario: 50, classificacao: "real" });

    const contadores = await pedir<ContadoresProduto>(
      "GET",
      `/estoque/produtos/${produto.id}/contadores`,
    );
    expect(contadores.data.totais).toMatchObject({ adquirida: 5, vendida: 0, disponivel: 5 });

    // Saem 2 peças do M; reduzir o M para 0 fica abaixo do movimentado (mínimo 2).
    const variante = atual.variantes.find((v: Variante) => v.cor === "Azul")!;
    const m = variante.tamanhos.find((t) => t.tamanho === "M")!;
    await pedir("POST", "/estoque/saida", {
      produtoId: produto.id,
      varianteId: variante.id,
      tamanhoId: m.id,
      quantidade: 2,
      motivo: "Teste",
    });
    const abaixo = await erroDe(
      pedir("PUT", `/aquisicoes/${rascunho.id}/itens/${produto.id}`, {
        custoUnitario: 50,
        modoPreco: "percentual",
        percentualAcrescimo: 100,
        // Zerar a combinação = tirar a linha (como no backend, quantidade explícita 0 é recusada com 400).
        combinacoes: [{ cor: "Azul", tamanho: "G", quantidade: 2 }],
        versao: confirmada.versao,
      }),
    );
    expect(abaixo.detalhes).toMatchObject({
      motivo: "QUANTIDADE_ABAIXO_DO_MOVIMENTADO",
      minimo: 2,
    });

    const zeroExplicito = await erroDe(
      pedir("PUT", `/aquisicoes/${rascunho.id}/itens/${produto.id}`, {
        custoUnitario: 50,
        modoPreco: "percentual",
        percentualAcrescimo: 100,
        combinacoes: [{ cor: "Azul", tamanho: "M", quantidade: 0 }],
        versao: confirmada.versao,
      }),
    );
    expect(zeroExplicito.statusCode).toBe(400);

    // Confirmada não se descarta.
    const descarte = await erroDe(pedir("DELETE", `/aquisicoes/${rascunho.id}`));
    expect(descarte.detalhes).toMatchObject({ motivo: "AQUISICAO_CONFIRMADA" });
  });

  test("descartar o rascunho só desvincula (A-3): o produto continua, sem estoque", async () => {
    const produto = await novoProduto("Aq Descartado");
    const { data: rascunho } = await pedir<Aquisicao>("POST", "/aquisicoes", {
      data: hoje(),
      local: "Loja",
      cidade: "SP",
      uf: "SP",
    });
    await pedir("PUT", `/aquisicoes/${rascunho.id}/itens/${produto.id}`, {
      custoUnitario: 40,
      modoPreco: "preco",
      precoSugerido: 99.9,
      combinacoes: [{ cor: "Preto", tamanho: "P", quantidade: 1 }],
      versao: rascunho.versao,
    });
    expect(db.produtos.find((p) => p.id === produto.id)!.aquisicaoId).toBe(rascunho.id);
    // Produto em rascunho não pode ser excluído.
    db.produtos.find((p) => p.id === produto.id)!.criadoEm = new Date(
      Date.now() - 10 * DIA,
    ).toISOString();
    const bloqueio = await erroDe(pedir("DELETE", `/produtos/${produto.id}`));
    expect(bloqueio.detalhes).toMatchObject({ motivo: "EM_AQUISICAO_RASCUNHO" });

    await pedir("DELETE", `/aquisicoes/${rascunho.id}`);
    const depois = db.produtos.find((p) => p.id === produto.id)!;
    expect(depois.aquisicaoId).toBeNull();
    expect(depois.quantidadeTotal).toBe(0);
  });

  test("preço abaixo do custo é recusado com o motivo", async () => {
    const erro = await erroDe(
      pedir("POST", "/aquisicoes/previa-preco", {
        custoUnitario: 50,
        modoPreco: "preco",
        precoSugerido: 40,
      }),
    );
    expect(erro.detalhes).toMatchObject({ motivo: "PRECO_ABAIXO_DO_CUSTO" });
  });
});

describe("Mock API — exclusão física", () => {
  test("individual: prazo dos 7 dias com aptoEm; lote: relatório com excluídos e bloqueados", async () => {
    const recente = await novoProduto("Ex Recente");
    const prazo = await erroDe(pedir("DELETE", `/produtos/${recente.id}`));
    expect(prazo.detalhes).toMatchObject({ motivo: "PRAZO_NAO_CUMPRIDO" });
    expect(typeof prazo.detalhes!["aptoEm"]).toBe("string");

    const antigo = await novoProduto("Ex Antigo");
    db.produtos.find((p) => p.id === antigo.id)!.criadoEm = new Date(
      Date.now() - 9 * DIA,
    ).toISOString();
    const { data } = await pedir<ResultadoExclusaoEmLote>("POST", "/produtos/exclusao", {
      ids: [recente.id, antigo.id],
    });
    expect(data).toMatchObject({ solicitados: 2, excluidos: 1 });
    expect(data.bloqueados).toHaveLength(1);
    expect(data.bloqueados[0]).toMatchObject({ id: recente.id, motivo: "PRAZO_NAO_CUMPRIDO" });
    expect(db.produtos.some((p) => p.id === antigo.id)).toBe(false);
  });

  test("lote acima de 25 ids é recusado", async () => {
    const ids = Array.from({ length: 26 }, (_, i) => `x${i}`);
    const erro = await erroDe(pedir("POST", "/produtos/exclusao", { ids }));
    expect(erro.statusCode).toBe(400);
  });
});

describe("Mock API — custo da abertura", () => {
  test("1ª entrada de produto sem aquisição congela o custo estimado (preço ÷ 2,4); depois não muda", async () => {
    const produto = await novoProduto("Ab Estimado", 120);
    const { data: variante } = await pedir<Variante>("POST", `/produtos/${produto.id}/variantes`, {
      cor: "Verde",
    });
    await pedir("POST", `/produtos/${produto.id}/variantes/${variante.id}/tamanhos`, {
      tamanho: "M",
      quantidade: 2,
    });
    const depois = db.produtos.find((p) => p.id === produto.id)!;
    expect(depois.custo).toMatchObject({ unitario: 50, classificacao: "estimado" });
    await pedir("POST", `/produtos/${produto.id}/variantes/${variante.id}/tamanhos`, {
      tamanho: "G",
      quantidade: 1,
      custoAbertura: { modo: "real", unitario: 10 },
    });
    expect(db.produtos.find((p) => p.id === produto.id)!.custo).toMatchObject({
      unitario: 50,
      classificacao: "estimado",
    });
  });
});
