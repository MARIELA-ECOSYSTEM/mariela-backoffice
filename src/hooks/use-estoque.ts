import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { estoqueApi } from "@/services/api/estoque.api";
import { produtosKeys } from "./use-produtos";
import { dashboardKeys } from "./use-dashboard";
import type {
  EntradaEstoqueRequest,
  FiltrosMovimentacoes,
  SaidaEstoqueRequest,
} from "@/types/estoque";
import type { FiltroDisponibilidade } from "@/types/produto";

export const estoqueKeys = {
  todos: ["estoque"] as const,
  lista: (filtros: {
    busca?: string | undefined;
    disponibilidade?: FiltroDisponibilidade | undefined;
  }) => ["estoque", "lista", filtros] as const,
};

/**
 * Fase 8.3 (F-05) — histórico de movimentações. A chave inclui todos os filtros e a página: mudar qualquer um refaz a
 * consulta. Os dados da página anterior ficam visíveis durante a troca de página (`placeholderData`).
 */
export function useMovimentacoesEstoque(filtros: FiltrosMovimentacoes) {
  return useQuery({
    queryKey: [...estoqueKeys.todos, "movimentacoes", filtros] as const,
    queryFn: () => estoqueApi.movimentacoes(filtros),
    placeholderData: (anterior) => anterior,
  });
}

/** Aquisições — contadores do produto derivados do ledger (adquirida, vendida, devolvida, disponível). */
export function useContadoresProduto(produtoId: string | undefined) {
  return useQuery({
    queryKey: [...estoqueKeys.todos, "contadores", produtoId] as const,
    queryFn: () => estoqueApi.contadores(produtoId as string),
    enabled: Boolean(produtoId),
  });
}

export function useEstoque(filtros: {
  busca?: string | undefined;
  disponibilidade?: FiltroDisponibilidade | undefined;
}) {
  return useQuery({
    queryKey: estoqueKeys.lista(filtros),
    queryFn: () => estoqueApi.listar(filtros),
  });
}

function useInvalidarEstoque() {
  const queryClient = useQueryClient();
  return (produtoId?: string) => {
    void queryClient.invalidateQueries({ queryKey: estoqueKeys.todos });
    void queryClient.invalidateQueries({ queryKey: produtosKeys.todos });
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.todos });
    if (produtoId)
      void queryClient.invalidateQueries({ queryKey: produtosKeys.detalhe(produtoId) });
  };
}

export function useEntradaEstoque() {
  const invalidar = useInvalidarEstoque();
  return useMutation({
    mutationFn: (payload: EntradaEstoqueRequest) => estoqueApi.entrada(payload),
    onSuccess: (_produto, vars) => invalidar(vars.produtoId),
  });
}

export function useSaidaEstoque() {
  const invalidar = useInvalidarEstoque();
  return useMutation({
    mutationFn: (payload: SaidaEstoqueRequest) => estoqueApi.saida(payload),
    onSuccess: (_produto, vars) => invalidar(vars.produtoId),
  });
}
