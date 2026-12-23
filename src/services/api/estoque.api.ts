import { apiClient } from "./client";
import type {
  EntradaEstoqueRequest,
  FiltrosMovimentacoes,
  MovimentacaoEstoque,
  PaginaMovimentacoes,
  ResumoEstoqueProduto,
  SaidaEstoqueRequest,
  ContadoresProduto,
} from "@/types/estoque";
import type { Produto } from "@/types/produto";
import type { FiltroDisponibilidade } from "@/types/produto";

export const estoqueApi = {
  async listar(
    filtros: {
      busca?: string | undefined;
      disponibilidade?: FiltroDisponibilidade | undefined;
    } = {},
  ): Promise<ResumoEstoqueProduto[]> {
    const { data } = await apiClient.get<ResumoEstoqueProduto[]>("/estoque", {
      params: { busca: filtros.busca, disponibilidade: filtros.disponibilidade },
    });
    return data;
  },
  async entrada(payload: EntradaEstoqueRequest): Promise<Produto> {
    const { data } = await apiClient.post<Produto>("/estoque/entrada", payload);
    return data;
  },
  async saida(payload: SaidaEstoqueRequest): Promise<Produto> {
    const { data } = await apiClient.post<Produto>("/estoque/saida", payload);
    return data;
  },
  /** Aquisições — contadores por variante/tamanho (adquirida, vendida, devolvida, saídas), do histórico. */
  async contadores(produtoId: string): Promise<ContadoresProduto> {
    const { data } = await apiClient.get<ContadoresProduto>(
      `/estoque/produtos/${produtoId}/contadores`,
    );
    return data;
  },
  /** Fase 8.3 (F-05) — histórico paginado do ledger (somente leitura), mais recentes primeiro. */
  async movimentacoes(filtros: FiltrosMovimentacoes): Promise<PaginaMovimentacoes> {
    const { data, meta } = await apiClient.get<MovimentacaoEstoque[]>("/estoque/movimentacoes", {
      params: {
        produtoId: filtros.produtoId,
        varianteId: filtros.varianteId,
        tamanhoId: filtros.tamanhoId,
        tipo: filtros.tipo,
        origem: filtros.origem,
        aquisicaoId: filtros.aquisicaoId,
        de: filtros.de,
        ate: filtros.ate,
        page: filtros.page,
        limit: filtros.limit,
      },
    });
    return {
      movimentacoes: data,
      total: meta?.total ?? data.length,
      page: meta?.page ?? filtros.page,
      totalPages: meta?.totalPages ?? 1,
    };
  },
};
