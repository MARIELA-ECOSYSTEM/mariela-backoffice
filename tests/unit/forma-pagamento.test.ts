/**
 * Fase 5.3 — formas de pagamento fechadas no Backoffice (contrato da Fase 5.1 do backend). Executar com:
 * `bun test tests/unit`.
 *
 * - `utils/forma-pagamento.ts`: os cinco códigos, os rótulos, a lista recebível (sem FIADO), as regras de cartão e os
 *   campos do payload (nunca `modalidade`).
 * - Mock API (espelho do backend): recebimento, baixa de parcela e caixa só aceitam os quatro códigos recebíveis;
 *   FIADO e texto livre são recusados; a baixa exige a forma (nunca herda a da venda); Configurações sem lista de formas.
 * - `mensagemDeErro`: num 400 de validação mostra o motivo específico devolvido pela API.
 * Tudo sintético e em memória (Mock API); nenhuma rede, nenhum backend real.
 */
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/types/api";
import type { Adquirente } from "@/types/adquirente";
import type { CaixaDetalhe } from "@/types/caixa";
import type { VendaDetalhe } from "@/types/venda";
import { mensagemDeErro } from "@/services/api/client";
import { handleMockRequest } from "@/services/mock/mock-transport";
import {
  FORMAS_PAGAMENTO,
  FORMAS_RECEBIMENTO,
  FORMA_PADRAO_CAIXA,
  ROTULO_FORMA,
  adquirentesParaCartao,
  camposDaForma,
  ehFormaPagamento,
  ehFormaRecebimento,
  exigeAdquirente,
  pendenciaDaEscolha,
  rotuloForma,
} from "@/utils/forma-pagamento";

function adquirente(
  extra: Partial<Adquirente> & Pick<Adquirente, "id" | "nome" | "tabelaTarifas">,
): Adquirente {
  return {
    ativo: true,
    observacao: null,
    excluidoEm: null,
    criadoEm: "",
    atualizadoEm: "",
    ...extra,
  } as Adquirente;
}

const ADQUIRENTES: Adquirente[] = [
  adquirente({
    id: "a1",
    nome: "Stone",
    tabelaTarifas: [
      { id: "t1", modalidade: "credito", bandeira: null, parcelas: 6, percentual: 5 },
      { id: "t2", modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1.5 },
      { id: "t3", modalidade: "credito", bandeira: null, parcelas: 1, percentual: 3 },
    ],
  }),
  adquirente({
    id: "a2",
    nome: "Cielo",
    tabelaTarifas: [
      { id: "t4", modalidade: "credito", bandeira: "ELO", parcelas: 3, percentual: 4 },
    ],
  }),
  adquirente({
    id: "a3",
    nome: "Inativa",
    ativo: false,
    tabelaTarifas: [{ id: "t5", modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1 }],
  }),
  adquirente({
    id: "a4",
    nome: "Excluída",
    excluidoEm: "2026-01-01",
    tabelaTarifas: [{ id: "t6", modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1 }],
  }),
];

async function pedir<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
  params: Record<string, string | number> = {},
) {
  return handleMockRequest<T>({ method, path, params, body, token: "t" });
}

/** Motivos (`errors[].message`) de uma recusa da Mock API. */
async function motivos(promessa: Promise<unknown>): Promise<string> {
  const erro = await promessa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(erro).toBeInstanceOf(ApiError);
  return mensagemDeErro(erro, "");
}

describe("lista fixa de formas", () => {
  test("os cinco códigos, na ordem oficial, com os rótulos oficiais", () => {
    expect([...FORMAS_PAGAMENTO]).toEqual([
      "DINHEIRO",
      "PIX",
      "CARTAO_DE_DEBITO",
      "CARTAO_DE_CREDITO",
      "FIADO",
    ]);
    expect(ROTULO_FORMA).toEqual({
      DINHEIRO: "Dinheiro",
      PIX: "PIX",
      CARTAO_DE_DEBITO: "Cartão de débito",
      CARTAO_DE_CREDITO: "Cartão de crédito",
      FIADO: "Fiado",
    });
  });

  test("fora da venda só as quatro formas recebíveis — nunca FIADO; DINHEIRO é o padrão do caixa", () => {
    expect([...FORMAS_RECEBIMENTO]).toEqual([
      "DINHEIRO",
      "PIX",
      "CARTAO_DE_DEBITO",
      "CARTAO_DE_CREDITO",
    ]);
    expect(ehFormaRecebimento("FIADO")).toBe(false);
    expect(FORMA_PADRAO_CAIXA).toBe("DINHEIRO");
  });

  test("nenhum sinônimo, grafia antiga ou texto livre é reconhecido como código", () => {
    for (const valor of [
      "Dinheiro",
      "dinheiro",
      "Pix",
      "pix",
      "Crédito",
      "Cartão de crédito",
      "CARTAO_DEBITO",
      " DINHEIRO",
      "Crediário",
      "",
      null,
      1,
    ]) {
      expect(ehFormaPagamento(valor)).toBe(false);
      expect(ehFormaRecebimento(valor)).toBe(false);
    }
  });

  test("rótulo para exibição: código → rótulo; valor desconhecido aparece como veio; vazio → travessão", () => {
    expect(rotuloForma("CARTAO_DE_CREDITO")).toBe("Cartão de crédito");
    expect(rotuloForma("FIADO")).toBe("Fiado");
    expect(rotuloForma("Vale")).toBe("Vale");
    expect(rotuloForma(null)).toBe("—");
  });
});

describe("cartões: adquirente e parcelas", () => {
  test("só os cartões exigem adquirente", () => {
    expect(FORMAS_PAGAMENTO.filter(exigeAdquirente)).toEqual([
      "CARTAO_DE_DEBITO",
      "CARTAO_DE_CREDITO",
    ]);
  });

  test("opções: só ativas, não excluídas, com tarifa para o cartão; crédito lista as parcelas e as bandeiras de cada uma (Item 4)", () => {
    const todas = ["VISA", "MASTERCARD", "ELO", "HIPERCARD", "AMERICAN_EXPRESS"];
    expect(adquirentesParaCartao(ADQUIRENTES, "CARTAO_DE_CREDITO")).toEqual([
      // só tarifa específica (ELO) → só essa bandeira
      { id: "a2", nome: "Cielo", parcelas: [3], bandeiras: { 3: ["ELO"] } },
      // tarifa padrão → todas as bandeiras
      { id: "a1", nome: "Stone", parcelas: [1, 6], bandeiras: { 1: todas, 6: todas } },
    ]);
    expect(adquirentesParaCartao(ADQUIRENTES, "CARTAO_DE_DEBITO")).toEqual([
      { id: "a1", nome: "Stone", parcelas: [1], bandeiras: { 1: todas } },
    ]);
    expect(adquirentesParaCartao(ADQUIRENTES, "PIX")).toEqual([]);
  });

  test("a escolha só fica completa com forma; nos cartões, com adquirente; no crédito, com parcelas configuradas", () => {
    const opcoes = adquirentesParaCartao(ADQUIRENTES, "CARTAO_DE_CREDITO");
    expect(pendenciaDaEscolha({ forma: "", adquirenteId: "", parcelas: null }, [])).toBe(
      "Escolha a forma de pagamento.",
    );
    expect(
      pendenciaDaEscolha({ forma: "DINHEIRO", adquirenteId: "", parcelas: null }, []),
    ).toBeNull();
    expect(
      pendenciaDaEscolha({ forma: "CARTAO_DE_CREDITO", adquirenteId: "", parcelas: null }, opcoes),
    ).toBe("Escolha a adquirente do cartão.");
    expect(
      pendenciaDaEscolha({ forma: "CARTAO_DE_CREDITO", adquirenteId: "a1", parcelas: 3 }, opcoes),
    ).toBe("Escolha o número de parcelas do cartão.");
    expect(
      pendenciaDaEscolha({ forma: "CARTAO_DE_CREDITO", adquirenteId: "a1", parcelas: 6 }, opcoes),
    ).toBe("Escolha a bandeira do cartão.");
    expect(
      pendenciaDaEscolha(
        { forma: "CARTAO_DE_CREDITO", adquirenteId: "a2", parcelas: 3, bandeira: "VISA" },
        opcoes,
      ),
    ).toBe("Escolha a bandeira do cartão."); // Cielo 3x só aceita ELO
    expect(
      pendenciaDaEscolha(
        { forma: "CARTAO_DE_CREDITO", adquirenteId: "a1", parcelas: 6, bandeira: "VISA" },
        opcoes,
      ),
    ).toBeNull();
    // Item 4 — PIX: a adquirente é OPCIONAL (sem ela, isento); só uma adquirente indisponível impede seguir.
    const pix = [{ id: "a1", nome: "Stone", parcelas: [1], bandeiras: {} }];
    expect(pendenciaDaEscolha({ forma: "PIX", adquirenteId: "", parcelas: null }, pix)).toBeNull();
    expect(
      pendenciaDaEscolha({ forma: "PIX", adquirenteId: "a1", parcelas: null }, pix),
    ).toBeNull();
    expect(pendenciaDaEscolha({ forma: "PIX", adquirenteId: "", parcelas: null }, [])).toBeNull();
    expect(pendenciaDaEscolha({ forma: "PIX", adquirenteId: "sumiu", parcelas: null }, pix)).toBe(
      "A adquirente escolhida no PIX não está mais disponível.",
    );
    // PIX sem adquirente não envia adquirenteId (o backend registra o snapshot isento SEM_ADQUIRENTE).
    expect(camposDaForma({ forma: "PIX", adquirenteId: "", parcelas: null })).toEqual({});
  });

  test("campos do payload: DINHEIRO/PIX sem adquirente; débito sempre 1 parcela; nunca `modalidade`", () => {
    expect(camposDaForma({ forma: "DINHEIRO", adquirenteId: "a1", parcelas: 3 })).toEqual({});
    expect(camposDaForma({ forma: "PIX", adquirenteId: "", parcelas: null })).toEqual({});
    expect(camposDaForma({ forma: "PIX", adquirenteId: "a1", parcelas: null })).toEqual({
      adquirenteId: "a1",
    });
    expect(
      camposDaForma({
        forma: "CARTAO_DE_DEBITO",
        adquirenteId: "a1",
        parcelas: null,
        bandeira: "ELO",
      }),
    ).toEqual({ adquirenteId: "a1", parcelas: 1, bandeira: "ELO" });
    const credito = camposDaForma({
      forma: "CARTAO_DE_CREDITO",
      adquirenteId: "a1",
      parcelas: 6,
      bandeira: "VISA",
    });
    expect(credito).toEqual({ adquirenteId: "a1", parcelas: 6, bandeira: "VISA" });
    expect("modalidade" in credito).toBe(false);
  });
});

describe("Mock API — recebimento e baixa (espelho do backend)", () => {
  async function vendaFiadaEmAberto(): Promise<VendaDetalhe> {
    const lista = await pedir<VendaDetalhe[]>("GET", "/vendas", undefined, { limit: 100 });
    const resumo = lista.data.find((v) => v.status === "em_pagamento" && v.valorPendente >= 10);
    if (!resumo) throw new Error("seed sem venda em pagamento");
    return (await pedir<VendaDetalhe>("GET", `/vendas/${resumo.id}`)).data;
  }

  test("venda com saldo a receber é FIADO; o saldo não aparece como pagamento recebido", async () => {
    const venda = await vendaFiadaEmAberto();
    expect(venda.formaPagamento).toBe("FIADO");
    expect(venda.pagamentos.every((p) => ehFormaRecebimento(p.forma))).toBe(true);
    expect(venda.valorPago).toBeCloseTo(
      venda.pagamentos.reduce((t, p) => t + p.valor, 0),
      2,
    );
  });

  test("recebimento: FIADO, texto livre e forma ausente são recusados; os quatro códigos são aceitos", async () => {
    const venda = await vendaFiadaEmAberto();
    const receber = (corpo: Record<string, unknown>) =>
      pedir<VendaDetalhe>("POST", `/vendas/${venda.id}/recebimentos`, {
        valor: 1,
        idempotencyKey: crypto.randomUUID(),
        ...corpo,
      });

    expect(await motivos(receber({ forma: "FIADO" }))).toContain(
      "FIADO só é aceito na criação da venda",
    );
    expect(await motivos(receber({ forma: "Dinheiro" }))).toContain("Forma de pagamento inválida");
    expect(await motivos(receber({}))).toContain("Forma de pagamento inválida");
    expect(await motivos(receber({ forma: "DINHEIRO", adquirenteId: "adq_001" }))).toContain(
      "Adquirente não deve ser informado",
    );
    expect(await motivos(receber({ forma: "CARTAO_DE_DEBITO" }))).toContain(
      "Adquirente é obrigatório para pagamento no débito",
    );
    expect(
      await motivos(receber({ forma: "CARTAO_DE_CREDITO", adquirenteId: "adq_001", parcelas: 4 })),
    ).toContain("Crédito em 4x não está configurado para esta adquirente");

    const dinheiro = await receber({ forma: "DINHEIRO" });
    expect(dinheiro.data.pagamentos.at(-1)?.forma).toBe("DINHEIRO");
    const pix = await receber({ forma: "PIX" });
    expect(pix.data.pagamentos.at(-1)?.forma).toBe("PIX");
    const debito = await receber({
      forma: "CARTAO_DE_DEBITO",
      adquirenteId: "adq_001",
      parcelas: 1,
    });
    expect(debito.data.pagamentos.at(-1)?.tarifaAplicada?.modalidade).toBe("debito");
    // Item 4 — crédito acima de 3x: sem o total confirmado → 409; com o total da prévia → aceito.
    const semConfirmar = await receber({
      forma: "CARTAO_DE_CREDITO",
      adquirenteId: "adq_001",
      parcelas: 6,
    }).then(
      () => null,
      (e: unknown) => e as ApiError,
    );
    expect(semConfirmar?.code).toBe("ACRESCIMO_NAO_CONFIRMADO");
    const previa = (
      await pedir<{ valorCobrado: number; acrescimo: number }>(
        "POST",
        "/vendas/pagamentos/previa",
        {
          forma: "CARTAO_DE_CREDITO",
          valor: 1,
          adquirenteId: "adq_001",
          parcelas: 6,
          bandeira: "VISA",
        },
      )
    ).data;
    expect(previa).toMatchObject({ valorCobrado: 1.06, acrescimo: 0.06 }); // 5,99% sobre R$ 1: 1,06 − round(0,0635) = 1,00
    const credito = await receber({
      forma: "CARTAO_DE_CREDITO",
      adquirenteId: "adq_001",
      parcelas: 6,
      bandeira: "VISA",
      valorCobradoConfirmado: previa.valorCobrado,
    });
    expect(credito.data.pagamentos.at(-1)).toMatchObject({
      forma: "CARTAO_DE_CREDITO",
      parcelas: 6,
      valor: 1,
    });
    expect(credito.data.pagamentos.at(-1)?.tarifaAplicada).toMatchObject({
      bandeira: "VISA",
      acrescimo: 0.06,
      responsavel: "CLIENTE",
    });
    expect(credito.data.valorPendente).toBeCloseTo(venda.valorPendente - 4, 2);
  });

  test("baixa: sem forma é recusada (nunca herda a forma da venda); FIADO recusado; com código grava a forma da baixa", async () => {
    const venda = await vendaFiadaEmAberto();
    const parcela = venda.parcelas.find((p) => p.saldo > 0 && p.saldo <= venda.valorPendente);
    if (!parcela) throw new Error("seed sem parcela em aberto");
    const baixar = (corpo: Record<string, unknown>) =>
      pedir<VendaDetalhe>("POST", `/vendas/${venda.id}/parcelas/${parcela.id}/baixa`, {
        idempotencyKey: crypto.randomUUID(),
        ...corpo,
      });

    expect(await motivos(baixar({}))).toContain("Forma de pagamento inválida");
    expect(await motivos(baixar({ formaPagamento: "FIADO" }))).toContain(
      "FIADO só é aceito na criação da venda",
    );
    expect(await motivos(baixar({ formaPagamento: "Pix" }))).toContain(
      "Forma de pagamento inválida",
    );

    const baixada = await baixar({ formaPagamento: "PIX" });
    const atualizada = baixada.data.parcelas.find((p) => p.id === parcela.id);
    expect(atualizada?.formaPagamento).toBe("PIX");
    expect(baixada.data.pagamentos.at(-1)?.forma).toBe("PIX");
    // Correção D2 — a baixa cobra o SALDO da parcela (recebimentos anteriores já abateram parte dela).
    expect(baixada.data.valorPendente).toBeCloseTo(venda.valorPendente - parcela.saldo, 2);
    expect(baixada.data.pagamentos.at(-1)?.valor).toBeCloseTo(parcela.saldo, 2);
    expect(atualizada?.situacao).toBe("quitada");
  });
});

describe("Mock API — Correção D2: recebimentos distribuídos entre as parcelas do FIADO", () => {
  async function vendaComParcelasAbertas() {
    const lista = (await pedir<VendaDetalhe[]>("GET", "/vendas", undefined, { limit: 100 })).data;
    const candidata = lista.find(
      // F-12 — parcelas abertas derivadas das parcelas persistidas, não de contadores.
      (v) => v.status === "em_pagamento" && v.parcelas.filter((p) => p.saldo > 0).length >= 2,
    );
    if (!candidata) throw new Error("seed sem venda com duas parcelas abertas");
    return (await pedir<VendaDetalhe>("GET", `/vendas/${candidata.id}`)).data;
  }
  const centavos = (v: number) => Math.round(v * 100);

  test("recebimento parcial quita a parcela mais antiga e abate a seguinte; soma dos saldos = saldo da venda; baixa cobra só o saldo", async () => {
    const venda = await vendaComParcelasAbertas();
    const abertas = venda.parcelas.filter((p) => p.saldo > 0);
    const valor = Math.round((abertas[0]!.saldo + abertas[1]!.saldo / 2) * 100) / 100;
    const recebida = (
      await pedir<VendaDetalhe>("POST", `/vendas/${venda.id}/recebimentos`, {
        forma: "DINHEIRO",
        valor,
        idempotencyKey: crypto.randomUUID(),
      })
    ).data;
    const p1 = recebida.parcelas.find((p) => p.id === abertas[0]!.id)!;
    const p2 = recebida.parcelas.find((p) => p.id === abertas[1]!.id)!;
    expect(p1.situacao).toBe("quitada");
    expect(p2.situacao).toBe("parcial");
    expect(centavos(p2.saldo)).toBe(
      centavos(abertas[1]!.saldo) - (centavos(valor) - centavos(abertas[0]!.saldo)),
    );
    expect(recebida.parcelas.reduce((t, p) => t + centavos(p.saldo), 0)).toBe(
      centavos(recebida.valorPendente),
    );

    const acima = await motivos(
      pedir("POST", `/vendas/${venda.id}/parcelas/${p2.id}/baixa`, {
        formaPagamento: "PIX",
        valor: p2.valor,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    expect(acima).toContain(`é maior que o saldo da parcela ${p2.numero}/${p2.total}`);

    const baixada = (
      await pedir<VendaDetalhe>("POST", `/vendas/${venda.id}/parcelas/${p2.id}/baixa`, {
        formaPagamento: "PIX",
        valor: p2.saldo,
        idempotencyKey: crypto.randomUUID(),
      })
    ).data;
    expect(baixada.pagamentos.at(-1)?.valor).toBeCloseTo(p2.saldo, 2);
    expect(baixada.parcelas.find((p) => p.id === p2.id)?.situacao).toBe("quitada");
    expect(baixada.parcelas.reduce((t, p) => t + centavos(p.saldo), 0)).toBe(
      centavos(baixada.valorPendente),
    );
  });
});

describe("Mock API — caixa e Configurações", () => {
  test("entrada e saída aceitam só os quatro códigos; FIADO e texto livre recusados; DINHEIRO entra na gaveta", async () => {
    const atual = (await pedir<CaixaDetalhe | null>("GET", "/caixas/atual")).data;
    if (!atual) throw new Error("seed sem caixa aberto");
    const entrar = (formaPagamento: string) =>
      pedir<CaixaDetalhe>("POST", `/caixas/${atual.id}/entrada`, {
        descricao: "Suprimento",
        valor: 10,
        formaPagamento,
        idempotencyKey: crypto.randomUUID(),
      });

    expect(await motivos(entrar("FIADO"))).toContain("FIADO não é aceito aqui");
    expect(await motivos(entrar("Dinheiro"))).toContain("Forma de pagamento inválida");
    const antes = atual.resumo.dinheiroEsperado;
    const depois = await entrar("DINHEIRO");
    expect(depois.data.resumo.dinheiroEsperado).toBeCloseTo(antes + 10, 2);
    const comPix = await entrar("PIX");
    expect(comPix.data.resumo.dinheiroEsperado).toBeCloseTo(antes + 10, 2);
    expect(comPix.data.resumo.porFormaPagamento.find((g) => g.forma === "PIX")?.rotulo).toBe("PIX");
  });

  test("Configurações não têm mais lista de formas: incluir é recusado", async () => {
    const configuracao = (await pedir<Record<string, unknown>>("GET", "/configuracoes")).data;
    expect("formasPagamento" in configuracao).toBe(false);
    await expect(
      pedir("POST", "/configuracoes/formasPagamento", { valor: "Vale" }),
    ).rejects.toThrow(ApiError);
  });
});

describe("mensagemDeErro — 400 de validação", () => {
  test("mostra o motivo específico (errors[]) no lugar da mensagem genérica, sem repetir", () => {
    const erro = ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: "Crédito em 4x não está configurado para esta adquirente." },
      { field: "pagamentos", message: "Crédito em 4x não está configurado para esta adquirente." },
    ]);
    expect(mensagemDeErro(erro, "x")).toBe(
      "Crédito em 4x não está configurado para esta adquirente.",
    );
    expect(mensagemDeErro(ApiError.validation("Venda cancelada."), "x")).toBe("Venda cancelada.");
  });
});
