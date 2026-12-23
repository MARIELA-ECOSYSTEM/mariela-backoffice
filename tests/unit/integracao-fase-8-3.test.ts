/**
 * Fase 8.3 — integração funcional do Backoffice. Executar com: `bun test tests/unit`.
 *
 * - `utils/formas-venda.ts` (F-09, F-10, F-12): formas, filtro, rótulo, composição e busca derivados SÓ de
 *   `pagamentos[]` e `parcelas[]` — nunca de `totalParcelas`/`parcelasPagas`.
 * - Mock API, espelho do Backend 8.1:
 *   - DT-02: `POST /produtos` com `idempotencyKey` (replay, corpo diferente → 409, produto excluído → 409, sem chave);
 *   - DT-01: `DELETE /produtos/:id` com estoque → 409 `PRODUCT_HAS_STOCK`;
 *   - F-05: `GET /estoque/movimentacoes` (ledger das entradas e saídas, filtros, ordem, paginação e validação).
 * Tudo sintético e em memória (Mock API); nenhuma rede, nenhum backend real.
 */
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/types/api";
import type { MovimentacaoEstoque } from "@/types/estoque";
import type { Produto } from "@/types/produto";
import { handleMockRequest } from "@/services/mock/mock-transport";
import {
  composicaoDoPagamento,
  formasDaVenda,
  parcelasDoFiado,
  rotuloFormasDaVenda,
  textoBuscaFormas,
  vendaTemForma,
} from "@/utils/formas-venda";
import { isolarMockDb } from "./apoio/mock-db";
import { db } from "@/services/mock/db";

// Fase 8.3.1 — este arquivo cadastra produtos (sem variantes, como o backend) e movimenta estoque no banco da Mock
// API, que é da suíte inteira; ao terminar, devolve-o exatamente como o encontrou (ver tests/unit/apoio/mock-db.ts).
isolarMockDb();

type Metodo = "GET" | "POST" | "DELETE";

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

// ─── formas-venda ──────────────────────────────────────────────────────────────────────────────────────────────────

const pag = (forma: string, valor: number, parcelas = 1) => ({ forma, valor, parcelas }) as const;
const parc = (situacao: "aberta" | "parcial" | "quitada", valor: number, saldo: number) =>
  ({ situacao, valor, saldo }) as const;

describe("formas-venda (F-09, F-10, F-12)", () => {
  test("uma forma", () => {
    const venda = { formaPagamento: "PIX", pagamentos: [pag("PIX", 100)], parcelas: [] };
    expect(formasDaVenda(venda)).toEqual(["PIX"]);
    expect(rotuloFormasDaVenda(venda)).toBe("PIX");
    expect(parcelasDoFiado(venda)).toBeNull();
  });

  test("várias formas, sem repetir a mesma forma usada duas vezes", () => {
    const venda = {
      formaPagamento: "DINHEIRO",
      pagamentos: [pag("DINHEIRO", 20), pag("PIX", 30), pag("DINHEIRO", 10)],
    };
    expect(formasDaVenda(venda)).toEqual(["DINHEIRO", "PIX"]);
    expect(rotuloFormasDaVenda(venda)).toBe("Dinheiro + PIX");
    expect(vendaTemForma(venda, "PIX")).toBe(true);
    expect(vendaTemForma(venda, "DINHEIRO")).toBe(true);
    expect(vendaTemForma(venda, "CARTAO_DE_CREDITO")).toBe(false);
  });

  test("Dinheiro + cartão: a forma não precisa ser a principal", () => {
    const venda = {
      formaPagamento: "DINHEIRO",
      pagamentos: [pag("DINHEIRO", 60), pag("CARTAO_DE_CREDITO", 240, 3)],
    };
    expect(vendaTemForma(venda, "CARTAO_DE_CREDITO")).toBe(true);
    expect(composicaoDoPagamento(venda).recebidas).toEqual([
      { forma: "DINHEIRO", valor: 60, parcelamentos: [] },
      { forma: "CARTAO_DE_CREDITO", valor: 240, parcelamentos: [3] },
    ]);
  });

  test("FIADO combinado: entra pelas parcelas (nunca é pagamento recebido) e conta as quitadas", () => {
    const venda = {
      formaPagamento: "PIX",
      pagamentos: [pag("PIX", 50), pag("DINHEIRO", 25)],
      parcelas: [parc("quitada", 25, 0), parc("aberta", 25, 25)],
    };
    expect(formasDaVenda(venda)).toEqual(["PIX", "DINHEIRO", "FIADO"]);
    expect(vendaTemForma(venda, "FIADO")).toBe(true);
    expect(parcelasDoFiado(venda)).toEqual({ total: 2, quitadas: 1 });
    expect(rotuloFormasDaVenda(venda)).toBe("PIX + Dinheiro + Fiado (1/2 parcelas quitadas)");
    // Recebimento posterior (Dinheiro) separado do FIADO: soma das recebidas = valor pago; o saldo = valor pendente.
    const { recebidas, fiado } = composicaoDoPagamento(venda);
    expect(recebidas.reduce((t, r) => t + r.valor, 0)).toBe(75);
    expect(fiado).toEqual({ valor: 50, saldo: 25, total: 2, quitadas: 1 });
  });

  test("só FIADO e parcela parcial não conta como quitada", () => {
    const venda = {
      formaPagamento: "FIADO",
      pagamentos: [pag("PIX", 10)],
      parcelas: [parc("parcial", 30, 20), parc("aberta", 30, 30), parc("aberta", 30, 30)],
    };
    expect(parcelasDoFiado(venda)).toEqual({ total: 3, quitadas: 0 });
    expect(rotuloFormasDaVenda({ ...venda, pagamentos: [] })).toBe("Fiado (0/3 parcelas quitadas)");
    expect(composicaoDoPagamento(venda).fiado).toEqual({
      valor: 90,
      saldo: 80,
      total: 3,
      quitadas: 0,
    });
  });

  test("uma parcela: rótulo no singular", () => {
    const venda = { formaPagamento: "FIADO", pagamentos: [], parcelas: [parc("aberta", 90, 90)] };
    expect(rotuloFormasDaVenda(venda)).toBe("Fiado (0/1 parcela quitada)");
  });

  test("sem pagamentos nem parcelas na resposta: só a forma principal, nada inventado", () => {
    const venda = { formaPagamento: "CARTAO_DE_DEBITO" };
    expect(formasDaVenda(venda)).toEqual(["CARTAO_DE_DEBITO"]);
    expect(parcelasDoFiado(venda)).toBeNull();
    expect(composicaoDoPagamento(venda)).toEqual({ recebidas: [], fiado: null });
  });

  test("um `totalParcelas` que ainda venha na resposta é ignorado", () => {
    const venda = {
      formaPagamento: "PIX",
      totalParcelas: 7,
      parcelasPagas: 7,
      pagamentos: [pag("PIX", 40)],
      parcelas: [parc("aberta", 30, 30), parc("aberta", 30, 30)],
    };
    expect(parcelasDoFiado(venda)).toEqual({ total: 2, quitadas: 0 });
  });

  test("busca: rótulos e códigos de todas as formas, em minúsculas", () => {
    const venda = {
      formaPagamento: "DINHEIRO",
      pagamentos: [pag("DINHEIRO", 10), pag("CARTAO_DE_DEBITO", 10)],
      parcelas: [parc("aberta", 5, 5)],
    };
    const texto = textoBuscaFormas(venda);
    for (const termo of ["dinheiro", "cartão de débito", "cartao_de_debito", "fiado"]) {
      expect(texto).toContain(termo);
    }
    expect(texto).not.toContain("pix");
  });
});

// ─── Mock API: DT-02 / DT-01 ───────────────────────────────────────────────────────────────────────────────────────

function cadastro(nome: string) {
  return { nome, categoria: "Vestidos", precoVenda: 130, ehNovidade: false };
}

const contarPorNome = async (nome: string) =>
  (await pedir<Produto[]>("GET", "/produtos")).data.filter((p) => p.nome === nome).length;

describe("Mock API — POST /produtos com idempotencyKey (DT-02)", () => {
  test("mesma chave + mesmo corpo: devolve o MESMO produto, sem duplicar", async () => {
    const chave = crypto.randomUUID();
    const primeiro = await pedir<Produto>("POST", "/produtos", {
      ...cadastro("Idem Mesmo Corpo"),
      idempotencyKey: chave,
    });
    const repeticao = await pedir<Produto>("POST", "/produtos", {
      ...cadastro("Idem Mesmo Corpo"),
      idempotencyKey: chave,
    });
    expect(repeticao.data.id).toBe(primeiro.data.id);
    expect(await contarPorNome("Idem Mesmo Corpo")).toBe(1);
  });

  test("mesma chave + corpo diferente: 409 IDEMPOTENCY_KEY_CONFLICT, nada criado", async () => {
    const chave = crypto.randomUUID();
    await pedir("POST", "/produtos", { ...cadastro("Idem Corpo A"), idempotencyKey: chave });
    const erro = await erroDe(
      pedir("POST", "/produtos", { ...cadastro("Idem Corpo B"), idempotencyKey: chave }),
    );
    expect(erro.statusCode).toBe(409);
    expect(erro.code).toBe("IDEMPOTENCY_KEY_CONFLICT");
    expect(await contarPorNome("Idem Corpo B")).toBe(0);
  });

  test("mesma chave depois de o produto ser excluído: 409, não recria", async () => {
    const chave = crypto.randomUUID();
    const criado = await pedir<Produto>("POST", "/produtos", {
      ...cadastro("Idem Excluido"),
      idempotencyKey: chave,
    });
    // Aquisições — exclusão física só depois de 7 dias (nunca estocado: contados do cadastro).
    db.produtos.find((p) => p.id === criado.data.id)!.criadoEm = new Date(
      Date.now() - 8 * 86_400_000,
    ).toISOString();
    await pedir("DELETE", `/produtos/${criado.data.id}`);
    const erro = await erroDe(
      pedir("POST", "/produtos", { ...cadastro("Idem Excluido"), idempotencyKey: chave }),
    );
    expect(erro.code).toBe("IDEMPOTENCY_KEY_CONFLICT");
    expect(await contarPorNome("Idem Excluido")).toBe(0);
  });

  test("chaves diferentes (ou sem chave): cadastros independentes", async () => {
    await pedir("POST", "/produtos", {
      ...cadastro("Idem Independente"),
      idempotencyKey: crypto.randomUUID(),
    });
    await pedir("POST", "/produtos", {
      ...cadastro("Idem Independente"),
      idempotencyKey: crypto.randomUUID(),
    });
    await pedir("POST", "/produtos", cadastro("Idem Independente"));
    expect(await contarPorNome("Idem Independente")).toBe(3);
  });
});

describe("Mock API — DELETE /produtos/:id com estoque (DT-01)", () => {
  test("produto com peças em qualquer tamanho: 409 PRODUCT_HAS_STOCK com o motivo; não exclui", async () => {
    const produtos = (await pedir<Produto[]>("GET", "/produtos")).data;
    const comEstoque = produtos.find((p) => p.quantidadeTotal > 0)!;
    expect(comEstoque).toBeDefined();
    const erro = await erroDe(pedir("DELETE", `/produtos/${comEstoque.id}`));
    expect(erro.statusCode).toBe(409);
    expect(erro.code).toBe("PRODUCT_HAS_STOCK");
    expect(erro.errors[0]).toMatchObject({ field: "produtoId" });
    expect(erro.detalhes).toMatchObject({ motivo: "SALDO_POSITIVO" });
    expect(erro.message).toContain("ainda tem estoque");
    const ainda = await pedir<Produto>("GET", `/produtos/${comEstoque.id}`);
    expect(ainda.data.id).toBe(comEstoque.id);
  });
});

// ─── Mock API: F-05 ────────────────────────────────────────────────────────────────────────────────────────────────

describe("Mock API — GET /estoque/movimentacoes (F-05)", () => {
  async function produtoComTamanho() {
    const produtos = (await pedir<Produto[]>("GET", "/produtos")).data;
    const produto = produtos.find((p) => p.variantes.some((v) => v.tamanhos.length > 0))!;
    const variante = produto.variantes.find((v) => v.tamanhos.length > 0)!;
    return { produto, variante, tamanho: variante.tamanhos[0]! };
  }

  test("entradas e saídas manuais entram no ledger: mais recentes primeiro, filtros e paginação", async () => {
    const { produto, variante, tamanho } = await produtoComTamanho();
    const base = { produtoId: produto.id, varianteId: variante.id, tamanhoId: tamanho.id };
    const saldoInicial = tamanho.quantidade;
    await pedir("POST", "/estoque/entrada", { ...base, quantidade: 3 });
    await pedir("POST", "/estoque/saida", { ...base, quantidade: 1, motivo: "Avaria (teste)" });

    const pagina = await pedir<MovimentacaoEstoque[]>("GET", "/estoque/movimentacoes", undefined, {
      ...base,
      page: 1,
      limit: 1,
    });
    expect(pagina.meta).toMatchObject({ page: 1, limit: 1 });
    expect(pagina.meta!.total).toBeGreaterThanOrEqual(2);
    const [ultima] = pagina.data;
    expect(ultima).toMatchObject({
      tipo: "saida",
      quantidade: 1,
      motivo: "Avaria (teste)",
      saldoResultante: saldoInicial + 2,
      origem: "manual",
      vendaId: null,
    });

    const entradas = await pedir<MovimentacaoEstoque[]>(
      "GET",
      "/estoque/movimentacoes",
      undefined,
      {
        ...base,
        tipo: "entrada",
      },
    );
    expect(entradas.data.every((m) => m.tipo === "entrada")).toBe(true);
    expect(entradas.data[0]).toMatchObject({ quantidade: 3, saldoResultante: saldoInicial + 3 });

    const datas = (await pedir<MovimentacaoEstoque[]>("GET", "/estoque/movimentacoes")).data.map(
      (m) => m.criadoEm,
    );
    expect([...datas].sort().reverse()).toEqual(datas);
  });

  test("período em dia civil de Brasília: um movimento de agora está no filtro de hoje", async () => {
    const { produto, variante, tamanho } = await produtoComTamanho();
    await pedir("POST", "/estoque/entrada", {
      produtoId: produto.id,
      varianteId: variante.id,
      tamanhoId: tamanho.id,
      quantidade: 1,
    });
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
      new Date(),
    );
    const doDia = await pedir<MovimentacaoEstoque[]>("GET", "/estoque/movimentacoes", undefined, {
      de: hoje,
      ate: hoje,
    });
    expect(doDia.meta!.total).toBeGreaterThanOrEqual(1);
    const amanha = await pedir<MovimentacaoEstoque[]>("GET", "/estoque/movimentacoes", undefined, {
      de: "2999-01-01",
    });
    expect(amanha.data).toEqual([]);
  });

  test("parâmetros inválidos: 400 com o motivo de cada campo", async () => {
    const motivos = async (params: Record<string, unknown>) =>
      (await erroDe(pedir("GET", "/estoque/movimentacoes", undefined, params))).errors;
    expect(await motivos({ tipo: "transferencia" })).toEqual([
      { field: "tipo", message: "Tipo deve ser entrada ou saida." },
    ]);
    expect(await motivos({ limit: 101 })).toEqual([
      { field: "limit", message: "O limite máximo é 100." },
    ]);
    expect(await motivos({ page: 0 })).toEqual([
      { field: "page", message: "A página mínima é 1." },
    ]);
    expect(await motivos({ de: "2026-11-20", ate: "2026-11-01" })).toEqual([
      { field: "ate", message: "A data final deve ser igual ou posterior à data inicial." },
    ]);
  });
});
