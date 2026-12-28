/**
 * Item 4 — tarifas por adquirente, modalidade, bandeira e parcelas no Backoffice:
 * - `utils/tarifas.ts`: grade (células ↔ tabela), validação, herança da tarifa padrão, copiar/limpar linha, PIX
 *   (formulário ↔ payload, exclusivo) e resumo da listagem;
 * - Mock API (espelho do backend): cadastro/edição com bandeiras, padrão única, PIX exclusivo, versão da tabela, prévia,
 *   e relatório de tarifas.
 * Tudo sintético e em memória; nenhuma rede.
 */
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/types/api";
import type { Adquirente } from "@/types/adquirente";
import type { RelatorioTarifas } from "@/types/relatorio";
import { handleMockRequest } from "@/services/mock/mock-transport";
import {
  celulasDaTabela,
  chaveCelula,
  complementoAdquirenteDoPagamento,
  copiarLinha,
  erroDaCelula,
  limparLinha,
  percentualEfetivo,
  pixDoFormulario,
  pixParaFormulario,
  resumoTarifas,
  tabelaDasCelulas,
} from "@/utils/tarifas";
import { isolarMockDb } from "./apoio/mock-db";

isolarMockDb();

async function pedir<T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
  params: Record<string, string> = {},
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

describe("utils/tarifas — grade de tarifas de cartão", () => {
  const tabela = [
    { modalidade: "debito" as const, bandeira: null, parcelas: 1, percentual: 1.99 },
    { modalidade: "credito" as const, bandeira: null, parcelas: 6, percentual: 5.5 },
    { modalidade: "credito" as const, bandeira: "ELO" as const, parcelas: 6, percentual: 6 },
  ];

  test("tabela → células → tabela (ida e volta), com vírgula na tela", () => {
    const celulas = celulasDaTabela(tabela);
    expect(celulas).toEqual({
      "debito|PADRAO|1": "1,99",
      "credito|PADRAO|6": "5,5",
      "credito|ELO|6": "6",
    });
    expect(tabelaDasCelulas(celulas)).toEqual(tabela);
  });

  test("células vazias, inválidas, acima de 100% e combinações fora do permitido (débito 2x, crédito 13x) não vão ao payload", () => {
    const celulas = {
      "credito|VISA|1": "",
      "credito|VISA|2": "abc",
      "credito|VISA|3": "100,01",
      "credito|VISA|4": "100",
      "credito|VISA|5": "0",
      "debito|PADRAO|2": "1",
      "credito|PADRAO|13": "9",
    };
    expect(tabelaDasCelulas(celulas)).toEqual([
      { modalidade: "credito", bandeira: "VISA", parcelas: 4, percentual: 100 },
      { modalidade: "credito", bandeira: "VISA", parcelas: 5, percentual: 0 },
    ]);
    expect(erroDaCelula("abc")).toContain("2 casas");
    expect(erroDaCelula("3,499")).toContain("2 casas");
    expect(erroDaCelula("100,01")).toBe("Máximo de 100%.");
    expect(erroDaCelula("-1")).toContain("2 casas");
    expect(erroDaCelula("")).toBeNull();
    expect(erroDaCelula("3,49")).toBeNull();
  });

  test("herança: bandeira sem tarifa própria usa a padrão (marcada como herdada); sem padrão = não aceita", () => {
    const celulas = celulasDaTabela(tabela);
    expect(percentualEfetivo(celulas, "credito", "VISA", 6)).toEqual({
      percentual: 5.5,
      herdado: true,
    });
    expect(percentualEfetivo(celulas, "credito", "ELO", 6)).toEqual({
      percentual: 6,
      herdado: false,
    });
    expect(percentualEfetivo(celulas, "credito", "VISA", 2)).toBeNull();
    expect(percentualEfetivo(celulas, "credito", "PADRAO", 6)).toEqual({
      percentual: 5.5,
      herdado: false,
    });
  });

  test("copiar a padrão para uma bandeira e limpar a linha", () => {
    const celulas = {
      [chaveCelula("credito", "PADRAO", 1)]: "3",
      [chaveCelula("credito", "PADRAO", 2)]: "4",
      [chaveCelula("credito", "VISA", 3)]: "9",
    };
    const copiadas = copiarLinha(celulas, "credito", "PADRAO", "VISA");
    expect(copiadas["credito|VISA|1"]).toBe("3");
    expect(copiadas["credito|VISA|2"]).toBe("4");
    expect(copiadas["credito|VISA|3"]).toBeUndefined(); // a cópia substitui a linha inteira
    expect(limparLinha(copiadas, "credito", "VISA")).toEqual({
      "credito|PADRAO|1": "3",
      "credito|PADRAO|2": "4",
    });
  });
});

describe("utils/tarifas — PIX e resumo", () => {
  test("PIX: só o campo do tipo escolhido vai no payload; formulário a partir do gravado", () => {
    expect(pixDoFormulario({ tipo: "ISENTO", percentual: "1", valorFixo: "2" })).toEqual({
      tipo: "ISENTO",
    });
    expect(pixDoFormulario({ tipo: "PERCENTUAL", percentual: "0,99", valorFixo: "0,5" })).toEqual({
      tipo: "PERCENTUAL",
      percentual: 0.99,
    });
    expect(pixDoFormulario({ tipo: "FIXO", percentual: "1", valorFixo: "0,50" })).toEqual({
      tipo: "FIXO",
      valorFixo: 0.5,
    });
    expect(pixParaFormulario(undefined)).toEqual({ tipo: "ISENTO", percentual: "", valorFixo: "" });
    expect(pixParaFormulario({ tipo: "FIXO", percentual: null, valorFixo: 0.5 })).toEqual({
      tipo: "FIXO",
      percentual: "",
      valorFixo: "0,5",
    });
  });

  test("resumo da listagem: padrão/bandeiras por modalidade, faixa do crédito e PIX", () => {
    const adquirente = {
      tabelaTarifas: [
        { id: "1", modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1 },
        { id: "2", modalidade: "credito", bandeira: null, parcelas: 1, percentual: 3 },
        { id: "3", modalidade: "credito", bandeira: "ELO", parcelas: 12, percentual: 9 },
      ],
      pix: { tipo: "FIXO", percentual: null, valorFixo: 0.5 },
    } as Pick<Adquirente, "tabelaTarifas" | "pix">;
    expect(resumoTarifas(adquirente)).toEqual({
      debito: "Débito: padrão",
      credito: "Crédito 1x–12x: padrão + 1 bandeira(s)",
      pix: "PIX: R$ 0,50 por transação",
    });
  });
});

describe("utils/tarifas — adquirente no rótulo do pagamento (detalhe da venda)", () => {
  test("com adquirente: mostra o nome do snapshot (e as parcelas acima de 1x)", () => {
    expect(
      complementoAdquirenteDoPagamento({
        tarifaAplicada: { adquirenteNome: "Stone" },
        parcelas: 1,
      }),
    ).toBe(" · Stone");
    expect(
      complementoAdquirenteDoPagamento({
        tarifaAplicada: { adquirenteNome: "Stone" },
        parcelas: 6,
      }),
    ).toBe(" · Stone · 6x");
  });

  test("PIX sem adquirente (adquirenteNome null): 'Sem adquirente', nunca 'null'", () => {
    const rotulo = complementoAdquirenteDoPagamento({
      tarifaAplicada: { adquirenteNome: null },
      parcelas: 1,
    });
    expect(rotulo).toBe(" · Sem adquirente");
    expect(rotulo).not.toContain("null");
  });

  test("sem snapshot de tarifa (dinheiro, fiado): sem complemento", () => {
    expect(complementoAdquirenteDoPagamento({ parcelas: 1 })).toBe("");
    expect(complementoAdquirenteDoPagamento({ tarifaAplicada: null, parcelas: 1 })).toBe("");
  });
});

describe("Mock API — adquirentes com bandeiras, PIX e versão (espelho do backend)", () => {
  test("cadastro e edição: bandeiras, padrão única, crédito até 12x, PIX exclusivo, versão só com mudança efetiva", async () => {
    const criada = (
      await pedir<Adquirente>("POST", "/adquirentes", {
        nome: `Adq Item4 ${crypto.randomUUID()}`,
        tabelaTarifas: [
          { modalidade: "credito", bandeira: null, parcelas: 6, percentual: 5 },
          { modalidade: "credito", bandeira: "AMERICAN_EXPRESS", parcelas: 6, percentual: 6.5 },
        ],
        pix: { tipo: "PERCENTUAL", percentual: 0.99 },
      })
    ).data;
    expect(criada.versaoTabela).toBe(1);
    expect(criada.pix).toEqual({ tipo: "PERCENTUAL", percentual: 0.99, valorFixo: null });
    expect(criada.tabelaTarifas.map((t) => t.bandeira)).toEqual([null, "AMERICAN_EXPRESS"]);

    const repetida = await erroDe(
      pedir("PATCH", `/adquirentes/${criada.id}`, {
        tabelaTarifas: [
          { modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1 },
          { modalidade: "debito", bandeira: null, parcelas: 1, percentual: 2 },
        ],
      }),
    );
    expect(repetida.errors[0]?.field).toBe("tabelaTarifas");
    expect(
      (
        await erroDe(
          pedir("PATCH", `/adquirentes/${criada.id}`, {
            tabelaTarifas: [{ modalidade: "credito", bandeira: null, parcelas: 13, percentual: 1 }],
          }),
        )
      ).errors[0]?.message,
    ).toContain("12x");
    expect(
      (
        await erroDe(
          pedir("PATCH", `/adquirentes/${criada.id}`, {
            pix: { tipo: "FIXO", valorFixo: 0.5, percentual: 1 },
          }),
        )
      ).errors[0]?.field,
    ).toBe("pix");

    const mesma = (
      await pedir<Adquirente>("PATCH", `/adquirentes/${criada.id}`, {
        pix: { tipo: "PERCENTUAL", percentual: 0.99 },
        observacao: "x",
      })
    ).data;
    expect(mesma.versaoTabela).toBe(1);
    const nova = (
      await pedir<Adquirente>("PATCH", `/adquirentes/${criada.id}`, { pix: { tipo: "ISENTO" } })
    ).data;
    expect(nova.versaoTabela).toBe(2);
    expect(nova.pix.tipo).toBe("ISENTO");
  });

  test("prévia: específica da bandeira > padrão; até 3x sem acréscimo; acima de 3x gross-up; PIX com a tarifa da adquirente", async () => {
    const adquirente = (
      await pedir<Adquirente>("POST", "/adquirentes", {
        nome: `Adq Previa ${crypto.randomUUID()}`,
        tabelaTarifas: [
          { modalidade: "credito", bandeira: null, parcelas: 3, percentual: 3 },
          { modalidade: "credito", bandeira: null, parcelas: 6, percentual: 5 },
          { modalidade: "credito", bandeira: "ELO", parcelas: 6, percentual: 6 },
        ],
        pix: { tipo: "FIXO", valorFixo: 0.5 },
      })
    ).data;
    const previa = async (corpo: Record<string, unknown>) =>
      (
        await pedir<{
          acrescimo: number;
          valorCobrado: number;
          responsavel: string;
          tarifa: { origemConfiguracao: string; valorTarifa: number };
        }>("POST", "/vendas/pagamentos/previa", {
          valor: 100,
          adquirenteId: adquirente.id,
          ...corpo,
        })
      ).data;

    expect(
      await previa({ forma: "CARTAO_DE_CREDITO", parcelas: 3, bandeira: "VISA" }),
    ).toMatchObject({ acrescimo: 0, valorCobrado: 100, responsavel: "LOJA" });
    expect(
      await previa({ forma: "CARTAO_DE_CREDITO", parcelas: 6, bandeira: "VISA" }),
    ).toMatchObject({
      acrescimo: 5.26,
      valorCobrado: 105.26,
      responsavel: "CLIENTE",
      tarifa: { origemConfiguracao: "PADRAO" },
    });
    expect(
      await previa({ forma: "CARTAO_DE_CREDITO", parcelas: 6, bandeira: "ELO" }),
    ).toMatchObject({ valorCobrado: 106.38, tarifa: { origemConfiguracao: "ESPECIFICA" } });
    expect(await previa({ forma: "PIX" })).toMatchObject({
      acrescimo: 0,
      valorCobrado: 100,
      tarifa: { origemConfiguracao: "PIX", valorTarifa: 0.5 },
    });
    expect(
      (
        await erroDe(
          pedir("POST", "/vendas/pagamentos/previa", {
            forma: "CARTAO_DE_DEBITO",
            valor: 100,
            adquirenteId: adquirente.id,
            bandeira: "VISA",
          }),
        )
      ).errors[0]?.message,
    ).toContain("débito não está configurado");
  });

  test("relatório de tarifas: somente pagamentos com snapshot; absorvidas × repassadas; por adquirente, modalidade e bandeira", async () => {
    const r = (
      await pedir<RelatorioTarifas>("GET", "/relatorios/tarifas", undefined, {
        de: "2000-01-01",
        ate: "2100-12-31",
      })
    ).data;
    expect(r.resumo.tarifas).toBeCloseTo(
      r.resumo.tarifasAbsorvidas + r.resumo.tarifasRepassadas,
      2,
    );
    expect(r.porAdquirente.reduce((t, l) => t + l.pagamentos, 0)).toBe(r.resumo.pagamentos);
    expect(r.porModalidade.every((l) => ["debito", "credito", "pix"].includes(l.chave))).toBe(true);
    expect(r.porBandeira.every((l) => l.chave !== "pix")).toBe(true);
  });
});
