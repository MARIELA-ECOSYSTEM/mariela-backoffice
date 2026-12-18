import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { vendasApi, type FiltrosListaVendas } from "@/services/api/vendas.api";
import { clientesKeys, fornecedoresKeys } from "@/hooks/use-cadastros";
import { vendedoresKeys } from "@/hooks/use-vendedores";
import { produtosKeys } from "@/hooks/use-produtos";
import { estoqueKeys } from "@/hooks/use-estoque";
import { caixasKeys } from "@/hooks/use-caixas";
import { dashboardKeys } from "@/hooks/use-dashboard";
import { relatoriosKeys } from "@/hooks/use-relatorios";
import type {
  BaixaParcelaPayload,
  CancelamentoPayload,
  RegistrarRecebimentoPayload,
} from "@/types/venda";

export const vendasKeys = {
  todas: ["vendas"] as const,
  lista: (filtros: FiltrosListaVendas) => ["vendas", "lista", filtros] as const,
  estatisticas: ["vendas", "estatisticas"] as const,
  detalhe: (id: string) => ["vendas", "detalhe", id] as const,
  /** Fase 8.6 — pendências do operador (estoque não devolvido e efeitos de cancelamento). */
  pendencias: ["vendas", "pendencias"] as const,
};

/**
 * Vendas afetam estoque, agregados de clientes/vendedores/fornecedores, o
 * saldo do Caixa (baixa/recebimento/cancelamento lançam movimentação no
 * caixa aberto — ver `src/types/caixa.ts`) e o resumo do Dashboard.
 */
function useInvalidar() {
  const queryClient = useQueryClient();
  return async (id?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: vendasKeys.todas }),
      queryClient.invalidateQueries({ queryKey: produtosKeys.todos }),
      queryClient.invalidateQueries({ queryKey: estoqueKeys.todos }),
      queryClient.invalidateQueries({ queryKey: clientesKeys.todos }),
      queryClient.invalidateQueries({ queryKey: fornecedoresKeys.todos }),
      queryClient.invalidateQueries({ queryKey: vendedoresKeys.todos }),
      queryClient.invalidateQueries({ queryKey: caixasKeys.todos }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.todos }),
      queryClient.invalidateQueries({ queryKey: relatoriosKeys.todos }),
      ...(id ? [queryClient.invalidateQueries({ queryKey: vendasKeys.detalhe(id) })] : []),
    ]);
  };
}

/** Fase 8.6 (G-06) — uma página da lista; a página anterior continua visível enquanto a próxima carrega. */
export function useVendas(filtros: FiltrosListaVendas) {
  return useQuery({
    queryKey: vendasKeys.lista(filtros),
    queryFn: () => vendasApi.listar(filtros),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useEstatisticasVendas() {
  return useQuery({
    queryKey: vendasKeys.estatisticas,
    queryFn: () => vendasApi.estatisticas(),
    staleTime: 30_000,
  });
}

export function useVenda(id: string) {
  return useQuery({
    queryKey: vendasKeys.detalhe(id),
    queryFn: () => vendasApi.obter(id),
    enabled: Boolean(id),
  });
}

export function useBaixarParcela(id: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (vars: { parcelaId: string; payload: BaixaParcelaPayload }) =>
      vendasApi.baixarParcela(id, vars.parcelaId, vars.payload),
    onSuccess: () => void invalidar(id),
  });
}

export function useReceberPagamento(id: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (payload: RegistrarRecebimentoPayload) => vendasApi.receberPagamento(id, payload),
    onSuccess: () => void invalidar(id),
  });
}

/** Fase 8.6 — as duas listas de pendências, atualizadas juntas. */
export function usePendenciasVendas() {
  const restauracoes = useQuery({
    queryKey: [...vendasKeys.pendencias, "restauracoes"],
    queryFn: () => vendasApi.restauracoesPendentes(),
  });
  const efeitos = useQuery({
    queryKey: [...vendasKeys.pendencias, "efeitos"],
    queryFn: () => vendasApi.efeitosPendentes(),
  });
  return { restauracoes, efeitos };
}

/** Fase 8.6 — tentar de novo a devolução de estoque de UMA venda. */
export function useReconciliarRestauracao() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id: string) => vendasApi.reconciliarRestauracao(id),
    onSettled: (_dados, _erro, id) => void invalidar(id),
  });
}

/** Fase 8.6 (C-08) — concluir os efeitos pendentes de UMA venda. */
export function useConcluirEfeitosPendentes() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id: string) => vendasApi.concluirEfeitosPendentes(id),
    onSettled: (_dados, _erro, id) => void invalidar(id),
  });
}

export function useCancelarVenda(id: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (payload: CancelamentoPayload) => vendasApi.cancelar(id, payload),
    onSuccess: () => void invalidar(id),
  });
}
