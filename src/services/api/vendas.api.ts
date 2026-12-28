import { apiClient } from "./client";
import type { ApiFacets, ApiMeta, QueryParams } from "@/types/api";
import { selecaoParaQuery } from "@/lib/filtros/facetas-servidor";
import type { SelecaoFacetas } from "@/lib/filtros/facetas";
import type { OrdenarVendaPor } from "@/utils/vendas-filtros";
import type {
  PreviaPagamento,
  PreviaPagamentoPayload,
  BaixaParcelaPayload,
  CancelamentoPayload,
  RegistrarRecebimentoPayload,
  VendaDetalhe,
  VendaResumo,
  VendasEstatisticas,
} from "@/types/venda";
import type { EfeitosPendentes, PendenciasRestauracaoEstoque } from "@/types/pendencias-venda";

/** Fase 8.6 (G-06) — consulta da lista: tudo é aplicado no servidor (busca, facetas, ordenação e página). */
export interface FiltrosListaVendas {
  busca?: string | undefined;
  ordenarPor: OrdenarVendaPor;
  ordem: "asc" | "desc";
  facetas: SelecaoFacetas;
  page: number;
  limit: number;
}

export interface ListaVendas {
  vendas: VendaResumo[];
  meta: ApiMeta;
  /** Contagens dos filtros sobre o conjunto COMPLETO da consulta (não sobre a página). */
  facets: ApiFacets;
}

/**
 * Serviço de VENDAS — somente consulta e administração.
 * A criação de vendas pertence ao MARIELA PDV e não existe neste contrato.
 */
export const vendasApi = {
  /**
   * Fase 8.6 (G-06) — SEMPRE o contrato paginado (`page`/`limit` presentes): o backend nunca devolve mais que uma
   * página, e as contagens dos filtros vêm em `facets`.
   */
  async listar(filtros: FiltrosListaVendas): Promise<ListaVendas> {
    const params: QueryParams = {
      busca: filtros.busca?.trim() || undefined,
      ordenarPor: filtros.ordenarPor,
      ordem: filtros.ordem,
      page: filtros.page,
      limit: filtros.limit,
      ...selecaoParaQuery(filtros.facetas),
    };
    const { data, meta, facets } = await apiClient.get<VendaResumo[]>("/vendas", { params });
    return { vendas: data, meta: meta ?? {}, facets: facets ?? {} };
  },
  async estatisticas(): Promise<VendasEstatisticas> {
    const { data } = await apiClient.get<VendasEstatisticas>("/vendas/estatisticas");
    return data;
  },
  async obter(id: string): Promise<VendaDetalhe> {
    const { data } = await apiClient.get<VendaDetalhe>(`/vendas/${id}`);
    return data;
  },
  async baixarParcela(
    id: string,
    parcelaId: string,
    payload: BaixaParcelaPayload,
  ): Promise<VendaDetalhe> {
    const { data } = await apiClient.post<VendaDetalhe>(
      `/vendas/${id}/parcelas/${parcelaId}/baixa`,
      payload,
    );
    return data;
  },
  async cancelar(id: string, payload: CancelamentoPayload): Promise<VendaDetalhe> {
    const { data } = await apiClient.post<VendaDetalhe>(`/vendas/${id}/cancelamento`, payload);
    return data;
  },
  /** Item 4 — prévia de um recebimento/baixa (mesmo cálculo da confirmação). Nada é gravado. */
  async previaPagamento(payload: PreviaPagamentoPayload): Promise<PreviaPagamento> {
    const { data } = await apiClient.post<PreviaPagamento>("/vendas/pagamentos/previa", payload);
    return data;
  },
  async receberPagamento(id: string, payload: RegistrarRecebimentoPayload): Promise<VendaDetalhe> {
    const { data } = await apiClient.post<VendaDetalhe>(`/vendas/${id}/recebimentos`, payload);
    return data;
  },
  /** Fase 8.6 — itens cancelados/devolvidos cujo estoque ainda não voltou (somente leitura). */
  async restauracoesPendentes(): Promise<PendenciasRestauracaoEstoque> {
    const { data } = await apiClient.get<PendenciasRestauracaoEstoque>(
      "/vendas/restauracoes-estoque/pendentes",
    );
    return data;
  },
  /** Fase 8.6 — tenta de novo devolver ao estoque os itens pendentes da venda (idempotente no backend). */
  async reconciliarRestauracao(id: string): Promise<VendaDetalhe> {
    const { data } = await apiClient.post<VendaDetalhe>(
      `/vendas/${id}/restauracao-estoque/reconciliacao`,
    );
    return data;
  },
  /** Fase 8.6 (C-08) — efeitos pós-cancelamento ainda pendentes (somente leitura). */
  async efeitosPendentes(): Promise<EfeitosPendentes> {
    const { data } = await apiClient.get<EfeitosPendentes>("/vendas/efeitos-pendentes");
    return data;
  },
  /** Fase 8.6 (C-08) — conclui os efeitos pendentes da venda (exatamente uma vez, no backend). */
  async concluirEfeitosPendentes(id: string): Promise<VendaDetalhe> {
    const { data } = await apiClient.post<VendaDetalhe>(
      `/vendas/${id}/efeitos-pendentes/conclusao`,
    );
    return data;
  },
};
