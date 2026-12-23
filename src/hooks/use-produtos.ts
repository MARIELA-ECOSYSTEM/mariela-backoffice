import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { produtosApi } from "@/services/api/produtos.api";
import { dashboardKeys } from "@/hooks/use-dashboard";
import type {
  NovidadeRequest,
  Produto,
  ProdutoFiltros,
  ProdutoPayload,
  PromocaoRequest,
} from "@/types/produto";

export const produtosKeys = {
  todos: ["produtos"] as const,
  lista: (filtros: ProdutoFiltros) => ["produtos", "lista", filtros] as const,
  detalhe: (id: string) => ["produtos", "detalhe", id] as const,
};

export function useProdutos(filtros: ProdutoFiltros) {
  return useQuery({
    queryKey: produtosKeys.lista(filtros),
    queryFn: () => produtosApi.listar(filtros),
  });
}

export function useProduto(id: string) {
  return useQuery({
    queryKey: produtosKeys.detalhe(id),
    queryFn: () => produtosApi.obter(id),
    enabled: Boolean(id),
  });
}

function useInvalidarProdutos() {
  const queryClient = useQueryClient();
  return (id?: string) => {
    void queryClient.invalidateQueries({ queryKey: produtosKeys.todos });
    void queryClient.invalidateQueries({ queryKey: ["estoque"] });
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.todos });
    void queryClient.invalidateQueries({ queryKey: ["relatorios"] });
    void queryClient.invalidateQueries({ queryKey: ["aquisicoes"] });
    if (id) void queryClient.invalidateQueries({ queryKey: produtosKeys.detalhe(id) });
  };
}

export function useCriarProduto() {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    // Fase 8.3 (DT-02) — a chave vem de quem monta a operação (`iniciarOperacao`), nunca é gerada aqui.
    mutationFn: ({
      payload,
      idempotencyKey,
    }: {
      payload: ProdutoPayload;
      idempotencyKey: string;
    }) => produtosApi.criar(payload, idempotencyKey),
    onSuccess: (produto: Produto) => invalidar(produto.id),
  });
}

export function useAtualizarProduto(id: string) {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: (payload: ProdutoPayload) => produtosApi.atualizar(id, payload),
    onSuccess: () => invalidar(id),
  });
}

export function useExcluirProduto() {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: (id: string) => produtosApi.excluir(id),
    onSuccess: () => invalidar(),
  });
}

/** Aquisições — exclusão física em lote (até 25 ids por chamada; quem chama divide em blocos). */
export function useExcluirProdutosEmLote() {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: (ids: string[]) => produtosApi.excluirEmLote(ids),
    onSettled: () => invalidar(),
  });
}

/** Aquisições — aplicar um preço de venda explicitamente (ex.: o sugerido da aquisição). */
export function useDefinirPrecoVenda() {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: ({ id, precoVenda }: { id: string; precoVenda: number }) =>
      produtosApi.definirPrecoVenda(id, precoVenda),
    onSuccess: (_produto, vars) => invalidar(vars.id),
  });
}

export function useDefinirPromocao(id: string) {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: (payload: PromocaoRequest) => produtosApi.definirPromocao(id, payload),
    onSuccess: () => invalidar(id),
  });
}

export function useDefinirNovidade(id: string) {
  const invalidar = useInvalidarProdutos();
  return useMutation({
    mutationFn: (payload: NovidadeRequest) => produtosApi.definirNovidade(id, payload),
    onSuccess: () => invalidar(id),
  });
}
