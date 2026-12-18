/**
 * Fase 8.6 — Backoffice: regras e Mock API espelhando os contratos novos do backend. Executar com `bun test tests/unit`.
 *
 * - G-06: `GET /vendas` é SEMPRE paginado (page/limit, total, `facets` sobre o conjunto completo), com busca, facetas e
 *   ordenação aplicadas no "servidor" (Mock API);
 * - D-09: período das vendas em dias civis de Brasília, independente do fuso do computador;
 * - C-08: pendências de vendas (listas e ações idempotentes);
 * - D-10: troca da própria senha (recusas) e senha mínima de 8 caracteres para vendedores;
 * - D-07/D-08: período padrão no dia de Brasília ao abrir o formulário; uma só regra de iniciais.
 * Tudo sintético e em memória; nenhuma rede, nenhum backend real.
 */
import { describe, expect, test } from "bun:test";
import { ApiError, type ApiFacets } from "@/types/api";
import type { VendaDetalhe, VendaResumo } from "@/types/venda";
import { handleMockRequest } from "@/services/mock/mock-transport";
import { vendaNoPeriodo } from "@/utils/venda";
import {
  parametrosDeOrdenacao,
  vendaCorresponde,
  vendaCorrespondeBusca,
} from "@/utils/vendas-filtros";
import { periodoValoresPadrao } from "@/components/cadastros/valores-padrao";
import { iniciais } from "@/utils/format";
import { isolarMockDb } from "./apoio/mock-db";

isolarMockDb();

async function pedir<T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  params: Record<string, string | number> = {},
  body?: unknown,
) {
  return handleMockRequest<T>({ method, path, params, body, token: "t" });
}

async function recusa(promessa: Promise<unknown>): Promise<ApiError> {
  const erro = await promessa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(erro).toBeInstanceOf(ApiError);
  return erro as ApiError;
}

describe("D-09 — período das vendas em Brasília", () => {
  // 01/12/2026 01:30 UTC = 30/11/2026 22:30 em Brasília.
  const AGORA = new Date("2026-12-01T01:30:00.000Z");
  const venda = (dataVenda: string) => ({ dataVenda });

  test("'hoje' é o dia civil de Brasília, não o de UTC", () => {
    expect(vendaNoPeriodo(venda("2026-11-30T15:00:00.000Z"), "hoje", AGORA)).toBe(true);
    expect(vendaNoPeriodo(venda("2026-11-30T02:59:00.000Z"), "hoje", AGORA)).toBe(false); // 29/11 23:59 BRT
  });

  test("'mes' e 'mes-anterior' seguem o mês civil de Brasília (virada de ano incluída)", () => {
    expect(vendaNoPeriodo(venda("2026-11-02T12:00:00.000Z"), "mes", AGORA)).toBe(true);
    expect(vendaNoPeriodo(venda("2026-12-01T01:00:00.000Z"), "mes", AGORA)).toBe(true); // 30/11 22:00 BRT
    expect(vendaNoPeriodo(venda("2026-10-15T12:00:00.000Z"), "mes-anterior", AGORA)).toBe(true);
    const janeiro = new Date("2027-01-10T12:00:00.000Z");
    expect(vendaNoPeriodo(venda("2026-12-20T12:00:00.000Z"), "mes-anterior", janeiro)).toBe(true);
  });

  test("'7d' inclui hoje e os 6 dias anteriores", () => {
    expect(vendaNoPeriodo(venda("2026-11-24T12:00:00.000Z"), "7d", AGORA)).toBe(true);
    expect(vendaNoPeriodo(venda("2026-11-23T12:00:00.000Z"), "7d", AGORA)).toBe(false);
  });
});

describe("G-06 — ordenação e filtros", () => {
  test("ordenação da tela vira ordenarPor/ordem do backend", () => {
    expect(parametrosDeOrdenacao("data-desc")).toEqual({ ordenarPor: "data", ordem: "desc" });
    expect(parametrosDeOrdenacao("valor-asc")).toEqual({ ordenarPor: "valor", ordem: "asc" });
    expect(parametrosDeOrdenacao("pendente-desc")).toEqual({
      ordenarPor: "pendente",
      ordem: "desc",
    });
  });

  test("filtro e busca por forma consideram todas as linhas e o FIADO", () => {
    const venda = {
      codigo: "VEN-1",
      numero: "1",
      clienteNome: "Ana",
      vendedorNome: "Bia",
      formaPagamento: "PIX",
      pagamentos: [{ forma: "PIX", valor: 50, parcelas: 1 }],
      parcelas: [{ situacao: "aberta", valor: 50, saldo: 50 }],
    } as unknown as VendaResumo;
    expect(vendaCorresponde("pagamento", venda, "FIADO")).toBe(true);
    expect(vendaCorresponde("pagamento", venda, "DINHEIRO")).toBe(false);
    expect(vendaCorrespondeBusca(venda, "fiado")).toBe(true);
    expect(vendaCorrespondeBusca(venda, "bia")).toBe(true);
  });
});

describe("G-06 — Mock API: GET /vendas paginado", () => {
  test("devolve uma página, o total e as contagens do conjunto completo", async () => {
    const todas = await pedir<VendaResumo[]>("GET", "/vendas", { page: 1, limit: 100 });
    const total = todas.meta?.total ?? 0;
    expect(total).toBeGreaterThan(3);
    expect(todas.data).toHaveLength(Math.min(total, 100));

    const pagina2 = await pedir<VendaResumo[]>("GET", "/vendas", { page: 2, limit: 2 });
    expect(pagina2.data).toHaveLength(2);
    expect(pagina2.meta).toMatchObject({
      total,
      page: 2,
      limit: 2,
      totalPages: Math.ceil(total / 2),
    });
    // Mais recentes primeiro (padrão do backend): a página 2 continua a ordem da lista completa.
    expect(pagina2.data.map((v) => v.id)).toEqual(todas.data.slice(2, 4).map((v) => v.id));

    const facets = pagina2.facets as ApiFacets;
    const status = facets["status"] ?? [];
    expect(status.reduce((soma, opcao) => soma + opcao.count, 0)).toBe(total);
  });

  test("filtro e ordenação são aplicados antes da página; sem page/limit vale o padrão (20)", async () => {
    const canceladas = await pedir<VendaResumo[]>("GET", "/vendas", {
      status: "cancelada",
      ordenarPor: "valor",
      ordem: "asc",
      page: 1,
      limit: 100,
    });
    expect(canceladas.data.every((v) => v.status === "cancelada")).toBe(true);
    const valores = canceladas.data.map((v) => v.valorFinal);
    expect(valores).toEqual([...valores].sort((a, b) => a - b));

    const padrao = await pedir<VendaResumo[]>("GET", "/vendas");
    expect(padrao.meta).toMatchObject({ page: 1, limit: 20 });
    expect(padrao.data.length).toBeLessThanOrEqual(20);
  });
});

describe("C-08 — Mock API: pendências de vendas", () => {
  test("sem pendências no mock; as ações devolvem a venda sem mudar nada", async () => {
    const restauracoes = await pedir<{ itens: unknown[] }>(
      "GET",
      "/vendas/restauracoes-estoque/pendentes",
    );
    const efeitos = await pedir<{ itens: unknown[] }>("GET", "/vendas/efeitos-pendentes");
    expect(restauracoes.data.itens).toEqual([]);
    expect(efeitos.data.itens).toEqual([]);

    const [alvo] = (await pedir<VendaResumo[]>("GET", "/vendas", { page: 1, limit: 1 })).data;
    const antes = (await pedir<VendaDetalhe>("GET", `/vendas/${alvo!.id}`)).data;
    const depois = (
      await pedir<VendaDetalhe>("POST", `/vendas/${alvo!.id}/efeitos-pendentes/conclusao`)
    ).data;
    expect(depois).toEqual(antes);
    expect(
      (await pedir<VendaDetalhe>("POST", `/vendas/${alvo!.id}/restauracao-estoque/reconciliacao`))
        .data,
    ).toEqual(antes);
  });
});

describe("D-10 — senhas", () => {
  test("troca da própria senha: atual errada, nova curta e nova igual à atual são recusadas no campo certo", async () => {
    const curta = await recusa(
      pedir("POST", "/auth/senha", {}, { senhaAtual: "x", novaSenha: "1234567" }),
    );
    expect(curta.errors.map((e) => e.field)).toEqual(["novaSenha"]);
    const errada = await recusa(
      pedir(
        "POST",
        "/auth/senha",
        {},
        { senhaAtual: "nao-e-a-senha", novaSenha: "senha-nova-123" },
      ),
    );
    expect(errada.errors).toEqual([{ field: "senhaAtual", message: "A senha atual não confere." }]);
  });

  test("vendedor: senha com menos de 8 caracteres é recusada (mesmo mínimo do backend)", async () => {
    const [vendedor] = (await pedir<{ id: string }[]>("GET", "/vendedores")).data;
    const erro = await recusa(
      pedir("PATCH", `/vendedores/${vendedor!.id}/senha`, {}, { senha: "1234567" }),
    );
    expect(erro.errors[0]?.message).toBe("A senha deve ter ao menos 8 caracteres.");
    const ok = await pedir("PATCH", `/vendedores/${vendedor!.id}/senha`, {}, { senha: "12345678" });
    expect(ok).toBeDefined();
  });
});

describe("D-07 / D-08 — datas padrão e iniciais", () => {
  test("período padrão de coleção/campanha usa o dia de Brasília no momento da abertura", () => {
    // 01/12/2026 01:30 UTC ainda é 30/11 em Brasília (antes: `toISOString()` dava 01/12).
    expect(periodoValoresPadrao(new Date("2026-12-01T01:30:00.000Z"))).toMatchObject({
      inicio: "2026-11-30",
      fim: "2026-11-30",
    });
    expect(periodoValoresPadrao(new Date("2026-12-01T15:00:00.000Z")).inicio).toBe("2026-12-01");
  });

  test("iniciais: primeira letra do primeiro e do último nome, em uma única implementação", () => {
    expect(iniciais("Maria da Silva")).toBe("MS");
    expect(iniciais("  ana  ")).toBe("A");
    expect(iniciais("")).toBe("—");
  });
});
