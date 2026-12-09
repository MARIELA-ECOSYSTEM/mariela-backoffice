import type { MovimentacaoCaixa, ResumoCaixa, ResumoFormaPagamentoCaixa } from "@/types/caixa";
import { rotuloForma } from "@/utils/forma-pagamento";

function arredondar(valor: number): number {
  return Number(valor.toFixed(2));
}

/**
 * Espelho de `gaveta.util.ts` do backend (Fase 22.8.9.12; Fase 5.1): só DINHEIRO movimenta a gaveta; as demais formas
 * ficam só no resumo informativo, agrupado por CÓDIGO e com o rótulo oficial. Dinheiro primeiro, depois pelo rótulo.
 */
export function resumoDaGaveta(
  movimentacoes: Pick<MovimentacaoCaixa, "formaPagamento" | "valor" | "sentido">[],
  valorInicial: number,
): Pick<ResumoCaixa, "dinheiroEsperado" | "porFormaPagamento"> {
  const grupos = new Map<string, ResumoFormaPagamentoCaixa>();
  let dinheiro = valorInicial;
  for (const item of movimentacoes) {
    const sinal = item.sentido === "entrada" ? 1 : -1;
    const dinheiroFisico = item.formaPagamento === "DINHEIRO";
    if (dinheiroFisico) dinheiro += sinal * item.valor;
    const grupo = grupos.get(item.formaPagamento) ?? {
      forma: item.formaPagamento,
      rotulo: rotuloForma(item.formaPagamento),
      dinheiroFisico,
      entradas: 0,
      saidas: 0,
      saldo: 0,
    };
    if (sinal > 0) grupo.entradas = arredondar(grupo.entradas + item.valor);
    else grupo.saidas = arredondar(grupo.saidas + item.valor);
    grupo.saldo = arredondar(grupo.entradas - grupo.saidas);
    grupos.set(item.formaPagamento, grupo);
  }
  return {
    dinheiroEsperado: arredondar(dinheiro),
    porFormaPagamento: [...grupos.values()].sort(
      (a, b) =>
        Number(b.dinheiroFisico) - Number(a.dinheiroFisico) ||
        a.rotulo.localeCompare(b.rotulo, "pt-BR"),
    ),
  };
}
