import { rotuloForma, type FormaPagamento } from "@/utils/forma-pagamento";
import type { PagamentoVenda, ParcelaVenda } from "@/types/venda";

/**
 * Fase 8.3 (F-09, F-10, F-12) — formas de pagamento e parcelas de uma venda DERIVADAS dos dados que a API devolve
 * (`pagamentos[]` e `parcelas[]`), nunca de `totalParcelas`/`parcelasPagas` nem só da forma "principal".
 *
 * - Cada linha de `pagamentos` é uma forma recebida (na venda ou depois: recebimento posterior e baixa de parcela).
 * - FIADO nunca é pagamento recebido (Fase 5.1): a venda tem FIADO quando tem parcelas.
 * - Sem `pagamentos` nem `parcelas` na resposta, só a forma principal (`formaPagamento`) é conhecida — nada é inventado.
 */
export interface DadosPagamentoVenda {
  formaPagamento: FormaPagamento | string;
  pagamentos?: readonly Pick<PagamentoVenda, "forma" | "valor" | "parcelas">[] | undefined;
  parcelas?: readonly Pick<ParcelaVenda, "situacao">[] | undefined;
}

/** Formas da venda, sem repetição, na ordem em que aparecem; FIADO por último quando houver parcelas. */
export function formasDaVenda(venda: DadosPagamentoVenda): string[] {
  const formas: string[] = [];
  for (const pagamento of venda.pagamentos ?? []) {
    if (!formas.includes(pagamento.forma)) formas.push(pagamento.forma);
  }
  if ((venda.parcelas?.length ?? 0) > 0 && !formas.includes("FIADO")) formas.push("FIADO");
  if (formas.length === 0 && venda.formaPagamento) formas.push(venda.formaPagamento);
  return formas;
}

/** A venda corresponde à forma quando QUALQUER linha de pagamento (ou o FIADO) é dela. */
export function vendaTemForma(venda: DadosPagamentoVenda, forma: string): boolean {
  return formasDaVenda(venda).includes(forma);
}

/** Parcelas do FIADO (quantas existem e quantas estão quitadas); `null` se a venda não tem FIADO. */
export function parcelasDoFiado(
  venda: DadosPagamentoVenda,
): { total: number; quitadas: number } | null {
  const parcelas = venda.parcelas ?? [];
  if (parcelas.length === 0) return null;
  return {
    total: parcelas.length,
    quitadas: parcelas.filter((parcela) => parcela.situacao === "quitada").length,
  };
}

/** Texto curto com todas as formas: "Dinheiro + PIX" / "Dinheiro + Fiado (1/3 parcelas quitadas)". */
export function rotuloFormasDaVenda(venda: DadosPagamentoVenda): string {
  const fiado = parcelasDoFiado(venda);
  return formasDaVenda(venda)
    .map((forma) =>
      forma === "FIADO" && fiado
        ? `${rotuloForma(forma)} (${fiado.quitadas}/${fiado.total} ${fiado.total === 1 ? "parcela quitada" : "parcelas quitadas"})`
        : rotuloForma(forma),
    )
    .join(" + ");
}

/** Uma forma RECEBIDA, com a soma das suas linhas de pagamento e os parcelamentos de cartão (> 1x) usados. */
export interface FormaRecebidaNaVenda {
  forma: string;
  valor: number;
  parcelamentos: number[];
}

/**
 * Fase 8.3 (F-10) — composição para o cabeçalho do detalhe:
 *   - `recebidas`: cada forma das linhas de `pagamentos` (na venda e depois), somada — Σ = `valorPago`;
 *   - `fiado`: o saldo financiado no FIADO (Σ do valor ORIGINAL das parcelas), as parcelas e o saldo ainda aberto
 *     (Σ dos saldos das parcelas = `valorPendente`, Correção D2). Fica separado das recebidas: somá-lo a elas
 *     contaria duas vezes o que já foi recebido depois.
 */
export function composicaoDoPagamento(
  venda: Omit<DadosPagamentoVenda, "parcelas"> & {
    parcelas?: readonly Pick<ParcelaVenda, "situacao" | "valor" | "saldo">[] | undefined;
  },
): {
  recebidas: FormaRecebidaNaVenda[];
  fiado: { valor: number; saldo: number; total: number; quitadas: number } | null;
} {
  const recebidas: FormaRecebidaNaVenda[] = [];
  for (const pagamento of venda.pagamentos ?? []) {
    let item = recebidas.find((r) => r.forma === pagamento.forma);
    if (!item) {
      item = { forma: pagamento.forma, valor: 0, parcelamentos: [] };
      recebidas.push(item);
    }
    item.valor = Math.round((item.valor + pagamento.valor) * 100) / 100;
    if (pagamento.parcelas > 1 && !item.parcelamentos.includes(pagamento.parcelas)) {
      item.parcelamentos.push(pagamento.parcelas);
    }
  }
  const parcelas = venda.parcelas ?? [];
  const somar = (valores: number[]) =>
    Math.round(valores.reduce((total, valor) => total + valor, 0) * 100) / 100;
  const fiado =
    parcelas.length > 0
      ? {
          valor: somar(parcelas.map((p) => p.valor)),
          saldo: somar(parcelas.map((p) => p.saldo)),
          total: parcelas.length,
          quitadas: parcelas.filter((p) => p.situacao === "quitada").length,
        }
      : null;
  return { recebidas, fiado };
}

/** Texto de busca: rótulos e códigos de todas as formas (busca por "pix", "cartão", "fiado"…). */
export function textoBuscaFormas(venda: DadosPagamentoVenda): string {
  return formasDaVenda(venda)
    .map((forma) => `${rotuloForma(forma)} ${forma}`)
    .join(" ")
    .toLowerCase();
}
