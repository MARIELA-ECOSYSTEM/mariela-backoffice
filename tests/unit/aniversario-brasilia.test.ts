import { describe, expect, it } from "bun:test";
import { aniversarioNoPeriodo, diasAteAniversario } from "../../src/utils/cliente";
import {
  dataCivilNoFuso,
  diasEntre,
  ehAnoBissexto,
  somarDias,
} from "../../src/utils/data-brasilia";
import { nascimentoNoMes } from "../../src/utils/vendedor";

/**
 * Fase 8.3 (DT-03) — aniversários no Backoffice com a MESMA regra do backend (Fase 8.1): data civil de Brasília
 * (independente do fuso do navegador/processo — este arquivo também roda com `TZ=UTC`) e 29/02 comemorado em 28/02 nos
 * anos não bissextos. Instantes sempre em UTC explícito (`Z`) ou com o deslocamento de Brasília (`-03:00`).
 */
const em = (iso: string) => new Date(iso);
const NASC_29_02 = "2000-02-29";

describe("data civil de Brasília", () => {
  it("independe do fuso do processo: 22h30 de 28/02 em Brasília é 01/03 em UTC", () => {
    expect(dataCivilNoFuso(em("2027-03-01T01:30:00Z"))).toEqual({ ano: 2027, mes: 2, dia: 28 });
    expect(dataCivilNoFuso(em("2027-03-01T03:00:00Z"))).toEqual({ ano: 2027, mes: 3, dia: 1 });
  });

  it("soma e diferença de dias atravessam mês e ano", () => {
    expect(somarDias({ ano: 2026, mes: 12, dia: 31 }, 1)).toEqual({ ano: 2027, mes: 1, dia: 1 });
    expect(somarDias({ ano: 2028, mes: 2, dia: 28 }, 1)).toEqual({ ano: 2028, mes: 2, dia: 29 });
    expect(diasEntre({ ano: 2026, mes: 12, dia: 30 }, { ano: 2027, mes: 1, dia: 2 })).toBe(3);
    expect([2024, 2028, 2000, 2027, 1900].map(ehAnoBissexto)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("29/02", () => {
  it("ano NÃO bissexto: aniversário HOJE em 28/02", () => {
    expect(aniversarioNoPeriodo(NASC_29_02, "hoje", em("2027-02-28T12:00:00-03:00"))).toBe(true);
    expect(aniversarioNoPeriodo(NASC_29_02, "hoje", em("2027-03-01T12:00:00-03:00"))).toBe(false);
    expect(diasAteAniversario(NASC_29_02, em("2027-02-28T12:00:00-03:00"))).toBe(0);
  });

  it("ano NÃO bissexto: AMANHÃ quando hoje é 27/02", () => {
    expect(aniversarioNoPeriodo(NASC_29_02, "amanha", em("2027-02-27T12:00:00-03:00"))).toBe(true);
    expect(aniversarioNoPeriodo(NASC_29_02, "hoje", em("2027-02-27T12:00:00-03:00"))).toBe(false);
  });

  it("ano bissexto: o próprio 29/02 (não é antecipado para 28/02)", () => {
    expect(aniversarioNoPeriodo(NASC_29_02, "hoje", em("2028-02-29T12:00:00-03:00"))).toBe(true);
    expect(aniversarioNoPeriodo(NASC_29_02, "hoje", em("2028-02-28T12:00:00-03:00"))).toBe(false);
    expect(aniversarioNoPeriodo(NASC_29_02, "amanha", em("2028-02-28T12:00:00-03:00"))).toBe(true);
    expect(diasAteAniversario(NASC_29_02, em("2028-02-28T12:00:00-03:00"))).toBe(1);
  });

  it("semana: entra pela data comemorada do ano em curso", () => {
    expect(aniversarioNoPeriodo(NASC_29_02, "semana", em("2027-02-22T12:00:00-03:00"))).toBe(true); // 28/02 = +6
    expect(aniversarioNoPeriodo(NASC_29_02, "semana", em("2027-02-20T12:00:00-03:00"))).toBe(false); // 28/02 = +8
    expect(aniversarioNoPeriodo(NASC_29_02, "semana", em("2028-02-22T12:00:00-03:00"))).toBe(true); // 29/02 = +7
    expect(aniversarioNoPeriodo(NASC_29_02, "semana", em("2027-03-01T12:00:00-03:00"))).toBe(false);
  });

  it("dias até o próximo: depois de 28/02 num ano não bissexto, conta até 29/02 do ano bissexto seguinte", () => {
    expect(diasAteAniversario(NASC_29_02, em("2027-03-01T12:00:00-03:00"))).toBe(365); // até 29/02/2028
    expect(diasAteAniversario(NASC_29_02, em("2028-03-01T12:00:00-03:00"))).toBe(364); // até 28/02/2029
  });
});

describe("hoje, amanhã e semana", () => {
  const nasc = "1990-05-10";
  it("hoje / amanhã", () => {
    expect(aniversarioNoPeriodo(nasc, "hoje", em("2026-05-10T09:00:00-03:00"))).toBe(true);
    expect(aniversarioNoPeriodo(nasc, "amanha", em("2026-05-09T09:00:00-03:00"))).toBe(true);
    expect(aniversarioNoPeriodo(nasc, "amanha", em("2026-05-10T09:00:00-03:00"))).toBe(false); // hoje não é amanhã
  });

  it("semana = hoje + 7 dias (8 datas)", () => {
    expect(aniversarioNoPeriodo(nasc, "semana", em("2026-05-10T09:00:00-03:00"))).toBe(true); // +0
    expect(aniversarioNoPeriodo(nasc, "semana", em("2026-05-03T09:00:00-03:00"))).toBe(true); // +7
    expect(aniversarioNoPeriodo(nasc, "semana", em("2026-05-02T09:00:00-03:00"))).toBe(false); // +8
  });

  it("virada de mês e de ano", () => {
    expect(aniversarioNoPeriodo("1990-06-02", "semana", em("2026-05-28T12:00:00-03:00"))).toBe(
      true,
    );
    expect(aniversarioNoPeriodo("1990-01-03", "semana", em("2026-12-29T12:00:00-03:00"))).toBe(
      true,
    );
    expect(aniversarioNoPeriodo("1990-01-01", "amanha", em("2026-12-31T12:00:00-03:00"))).toBe(
      true,
    );
    expect(diasAteAniversario("1990-01-02", em("2026-12-30T12:00:00-03:00"))).toBe(3);
  });

  it("perto da meia-noite de Brasília: 23h59 ainda é o dia; 00h00 já é o seguinte", () => {
    expect(aniversarioNoPeriodo(nasc, "hoje", em("2026-05-10T23:59:00-03:00"))).toBe(true); // 02h59 UTC do dia 11
    expect(aniversarioNoPeriodo(nasc, "hoje", em("2026-05-11T00:00:00-03:00"))).toBe(false);
    expect(aniversarioNoPeriodo(nasc, "amanha", em("2026-05-09T23:30:00-03:00"))).toBe(true);
  });

  it("mês corrente em Brasília (clientes e vendedores): 23h de 31/01 ainda é janeiro", () => {
    expect(aniversarioNoPeriodo("1990-01-15", "mes", em("2027-02-01T02:00:00Z"))).toBe(true);
    expect(aniversarioNoPeriodo("1990-02-15", "mes", em("2027-02-01T02:00:00Z"))).toBe(false);
    expect(nascimentoNoMes("1990-01-15", em("2027-02-01T02:00:00Z"))).toBe(true);
    expect(nascimentoNoMes("1990-02-15", em("2027-02-01T03:30:00Z"))).toBe(true);
  });

  it("data ausente ou inválida nunca entra", () => {
    expect(aniversarioNoPeriodo(null, "semana")).toBe(false);
    expect(aniversarioNoPeriodo("data-ruim", "hoje")).toBe(false);
    expect(diasAteAniversario(null)).toBe(Number.MAX_SAFE_INTEGER);
  });
});
