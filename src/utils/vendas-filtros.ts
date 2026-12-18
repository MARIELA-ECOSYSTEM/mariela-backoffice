import { parcelasDoFiado, textoBuscaFormas, vendaTemForma } from "@/utils/formas-venda";
import {
  vendaNaFaixa,
  vendaNoPeriodo,
  type OrdenacaoVenda,
  type PeriodoVenda,
} from "@/utils/venda";
import type { VendaResumo } from "@/types/venda";

/**
 * Fase 8.6 (G-06) — filtros da lista de Vendas. A lista é paginada e filtrada NO SERVIDOR (`GET /vendas` com
 * `page`/`limit`/`busca`/facetas — `VendasRepository.listarComFacetas`); estas regras são as mesmas do backend e servem
 * ao modo de demonstração (mock) e aos grupos de filtro da tela.
 */
export const FACETAS_VENDA = {
  status: "status",
  periodo: "periodo",
  vendedor: "vendedor",
  cliente: "cliente",
  pagamento: "pagamento",
  caixa: "caixa",
  valor: "valor",
  condicoes: "condicoes",
  financeiro: "financeiro",
} as const;

export const CONSUMIDOR_FINAL = "consumidor-final";

/** A venda corresponde ao valor `valor` do grupo de filtro `grupo`? (OR dentro do grupo, AND entre grupos.) */
export function vendaCorresponde(
  grupo: string,
  venda: VendaResumo,
  valor: string,
  agora: Date = new Date(),
): boolean {
  switch (grupo) {
    case FACETAS_VENDA.status:
      return venda.status === valor;
    case FACETAS_VENDA.periodo:
      return vendaNoPeriodo(venda, valor as PeriodoVenda, agora);
    case FACETAS_VENDA.vendedor:
      return venda.vendedorId === valor;
    case FACETAS_VENDA.cliente:
      return valor === CONSUMIDOR_FINAL ? venda.clienteId === null : venda.clienteId === valor;
    case FACETAS_VENDA.pagamento:
      // Fase 8.3 (F-09) / 8.6 (C-04) — QUALQUER forma da venda (todas as linhas e o FIADO).
      return vendaTemForma(venda, valor);
    case FACETAS_VENDA.caixa:
      return venda.caixaCodigo === valor;
    case FACETAS_VENDA.valor:
      return vendaNaFaixa(venda, valor);
    case FACETAS_VENDA.condicoes:
      return valor === "promocao"
        ? venda.temPromocao
        : valor === "desconto"
          ? venda.temDesconto
          : !venda.temPromocao && !venda.temDesconto;
    case FACETAS_VENDA.financeiro:
      return valor === "quitada"
        ? venda.valorPendente === 0
        : valor === "pendente"
          ? venda.valorPendente > 0
          : valor === "parcelada"
            ? (parcelasDoFiado(venda)?.total ?? 0) > 1
            : venda.valorDevolvido > 0;
    default:
      return true;
  }
}

/** Busca livre: código, número, cliente, vendedor ou qualquer forma de pagamento (rótulo ou código). */
export function vendaCorrespondeBusca(venda: VendaResumo, busca: string): boolean {
  const termo = busca.trim().toLowerCase();
  if (!termo) return true;
  return (
    venda.codigo.toLowerCase().includes(termo) ||
    venda.numero.includes(termo) ||
    venda.clienteNome.toLowerCase().includes(termo) ||
    venda.vendedorNome.toLowerCase().includes(termo) ||
    textoBuscaFormas(venda).includes(termo)
  );
}

export type OrdenarVendaPor = "data" | "valor" | "pendente";

/** Ordenação da tela → parâmetros do backend (`ordenarPor`/`ordem`). */
export function parametrosDeOrdenacao(ordenacao: OrdenacaoVenda): {
  ordenarPor: OrdenarVendaPor;
  ordem: "asc" | "desc";
} {
  const [campo, ordem] = ordenacao.split("-") as [OrdenarVendaPor, "asc" | "desc"];
  return { ordenarPor: campo, ordem };
}
