/**
 * Correção D2 — espelho, no Mock API, da conciliação das parcelas do FIADO feita pelo mariela-backend
 * (`src/modules/vendas/parcelas-fiado.ts`): o recebimento posterior é distribuído entre as parcelas com saldo
 * (vencimento mais antigo primeiro; empate pelo número), e a baixa quita o SALDO da parcela.
 */
import type { ParcelaVenda, VendaDetalhe } from "@/types/venda";
import type { FormaRecebimento } from "@/utils/forma-pagamento";

const centavos = (valor: number) => Math.round(Number(valor) * 100);
const reais = (emCentavos: number) => emCentavos / 100;

export function saldoDaParcela(
  parcela: Pick<ParcelaVenda, "valor" | "pagoEm" | "valorRecebido">,
): number {
  if (parcela.pagoEm) return 0;
  return reais(Math.max(0, centavos(parcela.valor) - centavos(parcela.valorRecebido ?? 0)));
}

/** Recalcula os campos derivados (`saldo`, `situacao`) de todas as parcelas da venda. */
export function recalcularParcelas(venda: Pick<VendaDetalhe, "parcelas" | "status">): void {
  for (const parcela of venda.parcelas) {
    parcela.valorRecebido = parcela.valorRecebido ?? 0;
    parcela.recebimentos = parcela.recebimentos ?? [];
    parcela.saldo = saldoDaParcela(parcela);
    parcela.situacao =
      parcela.saldo === 0
        ? "quitada"
        : venda.status === "cancelada"
          ? "cancelada"
          : centavos(parcela.valorRecebido) > 0
            ? "parcial"
            : "aberta";
  }
}

export function aplicarNaParcela(
  parcela: ParcelaVenda,
  valor: number,
  registro: {
    pagamentoId: string;
    data: string;
    forma: FormaRecebimento;
    origem: "recebimento" | "baixa";
  },
): void {
  const saldoAntes = centavos(saldoDaParcela(parcela));
  const aplicado = centavos(valor);
  parcela.valorRecebido = reais(centavos(parcela.valorRecebido ?? 0) + aplicado);
  parcela.recebimentos = [...(parcela.recebimentos ?? []), { ...registro, valor: reais(aplicado) }];
  if (aplicado === saldoAntes) {
    parcela.pagoEm = registro.data;
    parcela.formaPagamento = registro.forma;
  }
}

/** Distribui um recebimento posterior entre as parcelas com saldo. */
export function distribuirRecebimento(
  venda: Pick<VendaDetalhe, "parcelas" | "status">,
  valor: number,
  registro: { pagamentoId: string; data: string; forma: FormaRecebimento },
): void {
  let restante = centavos(valor);
  const ordem = venda.parcelas
    .filter((parcela) => saldoDaParcela(parcela) > 0)
    .sort(
      (a, b) =>
        new Date(a.vencimento).getTime() - new Date(b.vencimento).getTime() || a.numero - b.numero,
    );
  for (const parcela of ordem) {
    if (restante <= 0) break;
    const parte = Math.min(restante, centavos(saldoDaParcela(parcela)));
    aplicarNaParcela(parcela, reais(parte), { ...registro, origem: "recebimento" });
    restante -= parte;
  }
  recalcularParcelas(venda);
}

/** A baixa com este pagamento foi registrada NA trilha desta parcela? (replay de baixa com a mesma chave) */
export function baixaDestaParcela(parcela: ParcelaVenda, pagamentoId: string): boolean {
  return (parcela.recebimentos ?? []).some(
    (r) => r.pagamentoId === pagamentoId && r.origem === "baixa",
  );
}
