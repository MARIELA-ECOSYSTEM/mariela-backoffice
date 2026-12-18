import type { StatusVenda, VendaResumo } from "@/types/venda";
import { dataCivilNoFuso, diasEntre } from "@/utils/data-brasilia";

/** Variante visual do badge de status — padrão único do backoffice. */
export const VARIANTE_STATUS_VENDA: Record<StatusVenda, "success" | "warning" | "destructive"> = {
  concluida: "success",
  em_pagamento: "warning",
  cancelada: "destructive",
};

export type OrdenacaoVenda =
  "data-desc" | "data-asc" | "valor-desc" | "valor-asc" | "pendente-desc";

export const OPCOES_ORDENACAO_VENDA: { valor: OrdenacaoVenda; label: string }[] = [
  { valor: "data-desc", label: "Mais recentes" },
  { valor: "data-asc", label: "Mais antigas" },
  { valor: "valor-desc", label: "Maior valor" },
  { valor: "valor-asc", label: "Menor valor" },
  { valor: "pendente-desc", label: "Maior valor pendente" },
];

export function ordenarVendas(vendas: VendaResumo[], ordem: OrdenacaoVenda): VendaResumo[] {
  const lista = [...vendas];
  switch (ordem) {
    case "data-asc":
      return lista.sort((a, b) => a.dataVenda.localeCompare(b.dataVenda));
    case "valor-desc":
      return lista.sort((a, b) => b.valorFinal - a.valorFinal);
    case "valor-asc":
      return lista.sort((a, b) => a.valorFinal - b.valorFinal);
    case "pendente-desc":
      return lista.sort((a, b) => b.valorPendente - a.valorPendente);
    default:
      return lista.sort((a, b) => b.dataVenda.localeCompare(a.dataVenda));
  }
}

export type PeriodoVenda = "hoje" | "7d" | "30d" | "mes" | "mes-anterior";

export const OPCOES_PERIODO_VENDA: { valor: PeriodoVenda; label: string }[] = [
  { valor: "hoje", label: "Hoje" },
  { valor: "7d", label: "Últimos 7 dias" },
  { valor: "30d", label: "Últimos 30 dias" },
  { valor: "mes", label: "Mês atual" },
  { valor: "mes-anterior", label: "Mês anterior" },
];

/**
 * Uma venda pertence ao período? Fase 8.6 (D-09) — dias CIVIS no fuso da loja (Brasília), não no fuso do computador:
 * mesma regra do backend (`vendas-filtros.util.ts`, servidor com `TZ=America/Sao_Paulo`). Usada pelo modo de
 * demonstração; com a API real o filtro é aplicado no servidor.
 */
export function vendaNoPeriodo(
  venda: Pick<VendaResumo, "dataVenda">,
  periodo: PeriodoVenda,
  agora: Date = new Date(),
): boolean {
  const dia = dataCivilNoFuso(new Date(venda.dataVenda));
  const hoje = dataCivilNoFuso(agora);
  if (periodo === "hoje") return diasEntre(dia, hoje) === 0;
  if (periodo === "7d" || periodo === "30d") {
    const atras = diasEntre(dia, hoje);
    return atras >= 0 ? atras < (periodo === "7d" ? 7 : 30) : true;
  }
  const referencia =
    periodo === "mes-anterior"
      ? hoje.mes === 1
        ? { ano: hoje.ano - 1, mes: 12 }
        : { ano: hoje.ano, mes: hoje.mes - 1 }
      : { ano: hoje.ano, mes: hoje.mes };
  return dia.ano === referencia.ano && dia.mes === referencia.mes;
}

/** Faixas de valor usadas no filtro facetado. */
export const FAIXAS_VALOR_VENDA: { valor: string; label: string; min: number; max: number }[] = [
  { valor: "ate-200", label: "Até R$ 200", min: 0, max: 200 },
  { valor: "200-500", label: "R$ 200 a R$ 500", min: 200, max: 500 },
  { valor: "500-1000", label: "R$ 500 a R$ 1.000", min: 500, max: 1000 },
  { valor: "acima-1000", label: "Acima de R$ 1.000", min: 1000, max: Number.POSITIVE_INFINITY },
];

export function vendaNaFaixa(venda: VendaResumo, faixa: string): boolean {
  const definicao = FAIXAS_VALOR_VENDA.find((item) => item.valor === faixa);
  if (!definicao) return true;
  return venda.valorFinal > definicao.min && venda.valorFinal <= definicao.max;
}

/** Percentual de desconto aplicado sobre o valor bruto. */
export function percentualDesconto(venda: VendaResumo): number {
  if (venda.valorBruto <= 0) return 0;
  return Number(((venda.descontoTotal / venda.valorBruto) * 100).toFixed(1));
}

/** Uma venda cancelada/devolvida não pode receber novas operações. */
export function vendaImutavel(venda: VendaResumo): boolean {
  return venda.status === "cancelada";
}

export function descricaoItemVenda(item: { cor: string | null; tamanho: string | null }): string {
  return (
    [item.cor, item.tamanho ? `Tam. ${item.tamanho}` : null].filter(Boolean).join(" · ") || "—"
  );
}
