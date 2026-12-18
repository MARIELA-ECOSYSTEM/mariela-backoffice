/**
 * Fase 8.6 (C-13) — `montarContasAReceber` do modo de demonstração segue a regra do backend
 * (`relatorios/contas-a-receber.ts`): vencida só a partir do dia seguinte ao vencimento no fuso da loja,
 * canceladas e parcelas quitadas fora, somas em centavos e ordem por valor vencido.
 */
import { describe, expect, test } from "bun:test";
import { montarContasAReceber } from "@/utils/contas-a-receber";
import type { ParcelaVenda, VendaDetalhe } from "@/types/venda";

// 15/12/2026 10:00 em Brasília (13:00 UTC).
const AGORA = new Date("2026-12-15T13:00:00.000Z");

function parcela(
  numero: number,
  total: number,
  vencimento: string,
  valor: number,
  extra: Partial<ParcelaVenda> = {},
): ParcelaVenda {
  return {
    id: `p${numero}`,
    numero,
    total,
    valor,
    vencimento,
    pagoEm: null,
    formaPagamento: null,
    valorRecebido: 0,
    saldo: valor,
    situacao: "aberta",
    ...extra,
  } as ParcelaVenda;
}

type Venda = Pick<
  VendaDetalhe,
  "id" | "codigo" | "dataVenda" | "clienteId" | "clienteNome" | "status" | "parcelas"
>;

function venda(
  id: string,
  clienteNome: string,
  parcelas: ParcelaVenda[],
  status: Venda["status"] = "em_pagamento",
): Venda {
  return {
    id,
    codigo: `VENDA-${id}`,
    dataVenda: "2026-11-01T15:00:00.000Z",
    clienteId: `cli-${clienteNome}`,
    clienteNome,
    status,
    parcelas,
  };
}

describe("montarContasAReceber (C-13)", () => {
  test("vence hoje não está vencida; ontem (Brasília) está, com 1 dia de atraso", () => {
    // 15/12 02:00 UTC = 14/12 23:00 em Brasília → venceu ontem; 16/12 02:00 UTC = 15/12 23:00 → vence hoje.
    const r = montarContasAReceber(
      [
        venda("a", "Ana", [
          parcela(1, 2, "2026-12-15T02:00:00.000Z", 50),
          parcela(2, 2, "2026-12-16T02:00:00.000Z", 50),
        ]),
      ],
      AGORA,
    );
    const [p1, p2] = r.clientes[0]!.vendas[0]!.parcelas;
    expect(p1).toMatchObject({ vencida: true, diasEmAtraso: 1 });
    expect(p2).toMatchObject({ vencida: false, diasEmAtraso: 0 });
    expect(r.resumo).toEqual({
      totalEmAberto: 100,
      totalVencido: 50,
      clientes: 1,
      parcelasEmAberto: 2,
      parcelasVencidas: 1,
    });
  });

  test("ignora vendas canceladas e parcelas quitadas; usa o saldo de parcelas parciais", () => {
    const r = montarContasAReceber(
      [
        venda("c", "Cancelada", [parcela(1, 1, "2026-12-01T15:00:00.000Z", 80)], "cancelada"),
        venda("b", "Bia", [
          parcela(1, 2, "2026-12-01T15:00:00.000Z", 33.33, {
            pagoEm: "2026-12-01T15:00:00.000Z",
            valorRecebido: 33.33,
          }),
          parcela(2, 2, "2027-01-01T15:00:00.000Z", 33.34, { valorRecebido: 10.01 }),
        ]),
      ],
      AGORA,
    );
    expect(r.clientes.map((c) => c.clienteNome)).toEqual(["Bia"]);
    expect(r.clientes[0]!.vendas[0]!.parcelas.map((p) => p.numero)).toEqual([2]);
    expect(r.resumo.totalEmAberto).toBe(23.33);
  });

  test("agrupa por cliente e ordena: maior vencido primeiro, depois vencimento mais próximo", () => {
    const r = montarContasAReceber(
      [
        venda("1", "Carla", [parcela(1, 1, "2027-02-01T15:00:00.000Z", 500)]),
        venda("2", "Dora", [parcela(1, 1, "2026-12-10T15:00:00.000Z", 20)]),
        venda("3", "Eva", [parcela(1, 1, "2026-12-01T15:00:00.000Z", 90)]),
        venda("4", "Dora", [parcela(1, 1, "2027-01-05T15:00:00.000Z", 30)]),
        venda("5", "Fabi", [parcela(1, 1, "2026-12-20T15:00:00.000Z", 10)]),
      ],
      AGORA,
    );
    expect(r.clientes.map((c) => c.clienteNome)).toEqual(["Eva", "Dora", "Fabi", "Carla"]);
    const dora = r.clientes[1]!;
    expect(dora).toMatchObject({
      totalEmAberto: 50,
      totalVencido: 20,
      parcelasEmAberto: 2,
      parcelasVencidas: 1,
    });
    expect(dora.proximoVencimento).toBe("2026-12-10T15:00:00.000Z");
    expect(dora.vendas).toHaveLength(2);
  });

  test("sem fiado em aberto, nada a receber", () => {
    expect(montarContasAReceber([venda("x", "Zé", [])], AGORA)).toMatchObject({
      resumo: {
        totalEmAberto: 0,
        totalVencido: 0,
        clientes: 0,
        parcelasEmAberto: 0,
        parcelasVencidas: 0,
      },
      clientes: [],
    });
  });
});
