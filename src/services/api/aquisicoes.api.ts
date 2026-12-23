import { apiClient } from "./client";
import type { ApiMeta } from "@/types/api";
import type {
  Aquisicao,
  CabecalhoAquisicaoPayload,
  FiltrosAquisicoes,
  ItemAquisicaoPayload,
  ModoPreco,
  ResultadoFormacaoPreco,
  UltimoCusto,
} from "@/types/aquisicao";

export interface ListaAquisicoes {
  aquisicoes: Aquisicao[];
  meta: ApiMeta;
}

/** Aquisições (spec v3) — `/aquisicoes`. Todos os cálculos vêm do Backend. */
export const aquisicoesApi = {
  async listar(filtros: FiltrosAquisicoes): Promise<ListaAquisicoes> {
    const { data, meta } = await apiClient.get<Aquisicao[]>("/aquisicoes", {
      params: {
        de: filtros.de,
        ate: filtros.ate,
        busca: filtros.busca,
        situacao: filtros.situacao,
        page: filtros.page,
        limit: filtros.limit,
      },
    });
    return { aquisicoes: data, meta: meta ?? {} };
  },
  async obter(id: string): Promise<Aquisicao> {
    const { data } = await apiClient.get<Aquisicao>(`/aquisicoes/${id}`);
    return data;
  },
  /** Cria o rascunho (nenhuma movimentação de estoque). A mesma `idempotencyKey` devolve o mesmo rascunho. */
  async criar(payload: CabecalhoAquisicaoPayload, idempotencyKey: string): Promise<Aquisicao> {
    const { data } = await apiClient.post<Aquisicao>("/aquisicoes", { ...payload, idempotencyKey });
    return data;
  },
  async atualizarCabecalho(
    id: string,
    payload: CabecalhoAquisicaoPayload,
    versao: number,
  ): Promise<Aquisicao> {
    const { data } = await apiClient.patch<Aquisicao>(`/aquisicoes/${id}`, { ...payload, versao });
    return data;
  },
  async definirItem(
    id: string,
    produtoId: string,
    payload: ItemAquisicaoPayload,
  ): Promise<Aquisicao> {
    const { data } = await apiClient.put<Aquisicao>(
      `/aquisicoes/${id}/itens/${produtoId}`,
      payload,
    );
    return data;
  },
  async removerItem(id: string, produtoId: string, versao: number): Promise<Aquisicao> {
    const { data } = await apiClient.delete<Aquisicao>(`/aquisicoes/${id}/itens/${produtoId}`, {
      params: { versao },
    });
    return data;
  },
  async confirmar(id: string, versao: number): Promise<Aquisicao> {
    const { data } = await apiClient.post<Aquisicao>(`/aquisicoes/${id}/confirmar`, { versao });
    return data;
  },
  async descartar(id: string): Promise<void> {
    await apiClient.delete<{ id: string }>(`/aquisicoes/${id}`);
  },
  async previa(payload: {
    custoUnitario: number;
    modoPreco: ModoPreco;
    percentualAcrescimo?: number | null;
    precoSugerido?: number | null;
    quantidade?: number;
  }): Promise<ResultadoFormacaoPreco> {
    const { data } = await apiClient.post<ResultadoFormacaoPreco>(
      "/aquisicoes/previa-preco",
      payload,
    );
    return data;
  },
  /** Só informativo: nunca aplicado automaticamente. */
  async ultimoCusto(
    nome: string,
    categoria: string,
    ignorarAquisicaoId?: string,
  ): Promise<UltimoCusto | null> {
    const { data } = await apiClient.get<UltimoCusto | null>("/aquisicoes/ultimo-custo", {
      params: { nome, categoria, ignorarAquisicaoId },
    });
    return data;
  },
};
