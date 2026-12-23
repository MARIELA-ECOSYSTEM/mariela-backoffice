import { apiClient } from "./client";
import type { ApiFacets, ApiMeta, QueryParams } from "@/types/api";
import { selecaoParaQuery } from "@/lib/filtros/facetas-servidor";
import type {
  NovidadeRequest,
  Produto,
  ProdutoFiltros,
  ProdutoPayload,
  PromocaoRequest,
  ResultadoExclusaoEmLote,
} from "@/types/produto";

export interface ListaProdutos {
  produtos: Produto[];
  meta: ApiMeta;
  /** Contagens dos filtros vindas da camada de dados (mock hoje, API amanhã). */
  facets: ApiFacets;
}

export const produtosApi = {
  async listar(filtros: ProdutoFiltros = {}): Promise<ListaProdutos> {
    const params: QueryParams = {
      busca: filtros.busca,
      ordenarPor: filtros.ordenarPor,
      ordem: filtros.ordem,
      // Seleção multivalorada das facetas: `?categorias=a,b&estoque=com_estoque&novidade=novidade&promocao=sem_promocao`.
      // `novidade`/`promocao` viajam por AQUI (nunca como parâmetro simples
      // `sim`/`nao`) — o backend real só aceita o valor de faceta
      // (`novidade`/`sem_novidade`, `promocao`/`sem_promocao`), o mesmo já
      // usado por `estoque` (`com_estoque`/`sem_estoque`). Achado da Fase 5.1:
      // um `promocao`/`novidade` de nível superior chegou a existir aqui
      // (valores `sim`/`nao`), mas nunca foi populado por nenhuma tela real —
      // a única fonte de verdade sempre foi `filtros.facetas` (ver
      // `produtos/index.tsx`, grupo `FACETAS_PRODUTO.novidade`/`.promocao`).
      ...selecaoParaQuery(filtros.facetas),
    };
    const { data, meta, facets } = await apiClient.get<Produto[]>("/produtos", { params });
    return { produtos: data, meta: meta ?? {}, facets: facets ?? {} };
  },

  async obter(id: string): Promise<Produto> {
    const { data } = await apiClient.get<Produto>(`/produtos/${id}`);
    return data;
  },

  /**
   * Fase 8.3 (DT-02) — `idempotencyKey` (UUID) identifica a OPERAÇÃO lógica de cadastro: a mesma chave em toda nova
   * tentativa (timeout, rede) faz o backend devolver o produto já criado, sem duplicar (contrato da Fase 8.1).
   */
  async criar(payload: ProdutoPayload, idempotencyKey: string): Promise<Produto> {
    const { data } = await apiClient.post<Produto>("/produtos", { ...payload, idempotencyKey });
    return data;
  },

  async atualizar(id: string, payload: ProdutoPayload): Promise<Produto> {
    const { data } = await apiClient.put<Produto>(`/produtos/${id}`, payload);
    return data;
  },

  /** Aquisições — exclusão FÍSICA (7 dias zerado). Bloqueios chegam como 409 com `detalhes.motivo`. */
  async excluir(id: string): Promise<void> {
    await apiClient.delete<{ id: string }>(`/produtos/${id}`);
  },

  /** Aquisições — exclusão em lote (até 25 ids por requisição; uma transação por produto). */
  async excluirEmLote(ids: string[]): Promise<ResultadoExclusaoEmLote> {
    const { data } = await apiClient.post<ResultadoExclusaoEmLote>("/produtos/exclusao", { ids });
    return data;
  },

  /** Aquisições — ação EXPLÍCITA de aplicar um preço de venda (ex.: o sugerido de uma aquisição). */
  async definirPrecoVenda(id: string, precoVenda: number): Promise<Produto> {
    const { data } = await apiClient.patch<Produto>(`/produtos/${id}/preco-venda`, { precoVenda });
    return data;
  },

  async definirNovidade(id: string, payload: NovidadeRequest): Promise<Produto> {
    const { data } = await apiClient.patch<Produto>(`/produtos/${id}/novidade`, payload);
    return data;
  },

  async definirPromocao(id: string, payload: PromocaoRequest): Promise<Produto> {
    const { data } = await apiClient.patch<Produto>(`/produtos/${id}/promocao`, payload);
    return data;
  },
};
