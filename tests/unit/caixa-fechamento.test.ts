/**
 * Fechamento de caixa pelo DINHEIRO FÍSICO da gaveta (Fase 22.8.9.12; códigos fechados da Fase 5.1/5.3). Executar com:
 * `bun test tests/unit`.
 *
 * - `conferenciaDoFechamento` (prévia da tela): o contado é conferido contra `resumo.dinheiroEsperado`, que o backend
 *   calcula; PIX e cartões ficam só em `outrasFormas` (com o rótulo do backend) e nunca viram falta.
 * - `resumoDaGaveta` (Mock API): espelho do `gaveta.util.ts` do backend — agrupa por CÓDIGO e só DINHEIRO é da gaveta.
 * Tudo sintético e em memória.
 */
import { describe, expect, test } from "bun:test";
import { conferenciaDoFechamento, gavetaDoResumo } from "@/utils/caixa";
import { resumoDaGaveta } from "@/services/mock/caixas.lancamentos";
import type { MovimentacaoCaixa, ResumoCaixa } from "@/types/caixa";
import type { FormaRecebimento } from "@/utils/forma-pagamento";

type Mov = Pick<MovimentacaoCaixa, "formaPagamento" | "valor" | "sentido">;
const entrada = (formaPagamento: FormaRecebimento, valor: number): Mov => ({
  formaPagamento,
  valor,
  sentido: "entrada",
});
const saida = (formaPagamento: FormaRecebimento, valor: number): Mov => ({
  formaPagamento,
  valor,
  sentido: "saida",
});

/** Resumo como o backend devolve, a partir dos movimentos (saldo = todas as formas). */
function resumo(valorInicial: number, movimentos: Mov[]): ResumoCaixa {
  const soma = (sentido: "entrada" | "saida") =>
    movimentos.filter((m) => m.sentido === sentido).reduce((t, m) => t + m.valor, 0);
  return {
    valorAbertura: valorInicial,
    totalVendas: soma("entrada"),
    recebimentos: 0,
    entradasManuais: 0,
    totalEntradas: soma("entrada"),
    saidasManuais: 0,
    devolucoes: soma("saida"),
    totalSaidas: soma("saida"),
    saldoEsperado: Number((valorInicial + soma("entrada") - soma("saida")).toFixed(2)),
    quantidadeVendas: 0,
    quantidadeMovimentacoes: movimentos.length,
    ...resumoDaGaveta(movimentos, valorInicial),
  };
}

describe("resumoDaGaveta — só DINHEIRO movimenta a gaveta (espelho do backend)", () => {
  test("cenário 1 — dinheiro: 100 + 230 → 330", () => {
    expect(resumoDaGaveta([entrada("DINHEIRO", 230)], 100).dinheiroEsperado).toBe(330);
  });

  test.each([
    ["PIX", "PIX", 134],
    ["CARTAO_DE_CREDITO", "Cartão de crédito", 130],
    ["CARTAO_DE_DEBITO", "Cartão de débito", 130],
  ] as const)("cenários 2 a 4 — %s não mexe na gaveta: 100 + %d → 100", (forma, rotulo, valor) => {
    const r = resumoDaGaveta([entrada(forma, valor)], 100);
    expect(r.dinheiroEsperado).toBe(100);
    expect(r.porFormaPagamento).toEqual([
      { forma, rotulo, dinheiroFisico: false, entradas: valor, saidas: 0, saldo: valor },
    ]);
  });

  test("cenário 5 — combinado (dados do CAIXA-0001): só a parte em dinheiro entra; agrupado por código, dinheiro primeiro", () => {
    const r = resumoDaGaveta(
      [
        entrada("DINHEIRO", 100),
        entrada("PIX", 134),
        entrada("DINHEIRO", 130),
        entrada("CARTAO_DE_CREDITO", 130),
        entrada("CARTAO_DE_DEBITO", 130),
        saida("CARTAO_DE_DEBITO", 130),
      ],
      100,
    );
    expect(r.dinheiroEsperado).toBe(330);
    expect(r.porFormaPagamento.map((g) => [g.forma, g.rotulo, g.saldo])).toEqual([
      ["DINHEIRO", "Dinheiro", 230],
      ["CARTAO_DE_CREDITO", "Cartão de crédito", 130],
      ["CARTAO_DE_DEBITO", "Cartão de débito", 0],
      ["PIX", "PIX", 134],
    ]);
  });

  test("cenários 6 a 8 — cancelamento/sangria em dinheiro tiram da gaveta; suprimento põe; estorno eletrônico não mexe", () => {
    const r = resumoDaGaveta(
      [
        entrada("DINHEIRO", 200),
        entrada("PIX", 150),
        saida("PIX", 150),
        saida("DINHEIRO", 80),
        saida("DINHEIRO", 50),
        entrada("DINHEIRO", 40),
      ],
      100,
    );
    expect(r.dinheiroEsperado).toBe(210); // 100 + 200 − 80 − 50 + 40
  });
});

describe("conferenciaDoFechamento — prévia da tela de fechamento", () => {
  const caixa0001 = resumo(100, [
    entrada("DINHEIRO", 100),
    entrada("PIX", 134),
    entrada("DINHEIRO", 130),
    entrada("CARTAO_DE_CREDITO", 130),
    entrada("CARTAO_DE_DEBITO", 130),
    saida("CARTAO_DE_DEBITO", 130),
  ]);

  test("gaveta certa (330) com PIX e cartão NÃO mostra falta; as outras formas aparecem com o rótulo", () => {
    expect(caixa0001.saldoEsperado).toBe(594); // o saldo de todas as formas nunca é o esperado da gaveta
    const c = conferenciaDoFechamento(caixa0001, "330");
    expect(c.esperado).toBe(330);
    expect(c.diferenca).toBe(0);
    expect(c.situacao).toBe("conferido");
    expect(c.exigeObservacao).toBe(false);
    expect(c.outrasFormas.map((g) => [g.rotulo, g.saldo])).toEqual([
      ["Cartão de crédito", 130],
      ["Cartão de débito", 0],
      ["PIX", 134],
    ]);
  });

  test("o esperado é SEMPRE o dinheiroEsperado do backend — nunca recalculado a partir das formas", () => {
    const doServidor: ResumoCaixa = { ...caixa0001, dinheiroEsperado: 777 };
    expect(conferenciaDoFechamento(doServidor, "777")).toMatchObject({
      esperado: 777,
      situacao: "conferido",
    });
    expect(gavetaDoResumo(doServidor)).toEqual({
      valor: 777,
      rotulo: "Dinheiro esperado na gaveta",
    });
  });

  test("cenário 9 — diferença física REAL continua aparecendo e exigindo observação", () => {
    const falta = conferenciaDoFechamento(caixa0001, "320,50");
    expect(falta.diferenca).toBe(-9.5);
    expect(falta.situacao).toBe("falta");
    expect(falta.exigeObservacao).toBe(true);
    const sobra = conferenciaDoFechamento(caixa0001, "335");
    expect(sobra.situacao).toBe("sobra");
    expect(sobra.diferenca).toBe(5);
  });

  test("só PIX e cartões: conferido com o valor de abertura", () => {
    const r = resumo(100, [
      entrada("PIX", 134),
      entrada("CARTAO_DE_CREDITO", 130),
      entrada("CARTAO_DE_DEBITO", 130),
    ]);
    expect(conferenciaDoFechamento(r, "100")).toMatchObject({
      esperado: 100,
      diferenca: 0,
      situacao: "conferido",
    });
  });

  test("valor vazio ou inválido não gera diferença nem exige observação; negativo é aceito (caixa pode fechar negativo)", () => {
    for (const digitado of ["", "  ", "abc"]) {
      expect(conferenciaDoFechamento(caixa0001, digitado)).toMatchObject({
        informadoInvalido: true,
        diferenca: 0,
        exigeObservacao: false,
      });
    }
    const negativo = conferenciaDoFechamento(resumo(0, [saida("DINHEIRO", 50)]), "-50");
    expect(negativo).toMatchObject({
      informadoInvalido: false,
      esperado: -50,
      diferenca: 0,
      situacao: "conferido",
    });
  });
});
