import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { aquisicoesApi } from "@/services/api/aquisicoes.api";
import { produtosKeys } from "@/hooks/use-produtos";
import { dashboardKeys } from "@/hooks/use-dashboard";
import { relatoriosKeys } from "@/hooks/use-relatorios";
import type {
  Aquisicao,
  CabecalhoAquisicaoPayload,
  FiltrosAquisicoes,
  ItemAquisicaoPayload,
} from "@/types/aquisicao";

export const aquisicoesKeys = {
  todos: ["aquisicoes"] as const,
  lista: (filtros: FiltrosAquisicoes) => ["aquisicoes", "lista", filtros] as const,
  detalhe: (id: string) => ["aquisicoes", "detalhe", id] as const,
};

export function useAquisicoes(filtros: FiltrosAquisicoes) {
  return useQuery({
    queryKey: aquisicoesKeys.lista(filtros),
    queryFn: () => aquisicoesApi.listar(filtros),
    placeholderData: keepPreviousData,
  });
}

export function useAquisicao(id: string) {
  return useQuery({
    queryKey: aquisicoesKeys.detalhe(id),
    queryFn: () => aquisicoesApi.obter(id),
    enabled: Boolean(id),
  });
}

/** Último custo de um modelo (A-4): só informativo, nunca aplicado automaticamente. */
export function useUltimoCusto(nome: string, categoria: string, ignorarAquisicaoId?: string) {
  return useQuery({
    queryKey: [
      "aquisicoes",
      "ultimo-custo",
      nome.trim().toLowerCase(),
      categoria.trim().toLowerCase(),
      ignorarAquisicaoId ?? "",
    ] as const,
    queryFn: () => aquisicoesApi.ultimoCusto(nome, categoria, ignorarAquisicaoId),
    enabled: nome.trim().length > 0 && categoria.trim().length > 0,
    staleTime: 60_000,
  });
}

/** Conflito (versão desatualizada, quantidade abaixo do movimentado…): recarrega o detalhe para a próxima tentativa. */
function useRecarregarDetalhe(id: string) {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: aquisicoesKeys.detalhe(id) });
}

/**
 * Toda alteração de aquisição pode mexer em estoque (confirmada), vínculo e custo dos produtos e nos números de
 * Dashboard/Relatórios: invalida tudo isso. A resposta (aquisição atualizada, com a `versao` nova) entra direto no
 * cache do detalhe para a próxima edição usar a versão certa.
 */
function useAoAlterarAquisicao() {
  const queryClient = useQueryClient();
  return (aquisicao?: Aquisicao) => {
    if (aquisicao) queryClient.setQueryData(aquisicoesKeys.detalhe(aquisicao.id), aquisicao);
    if (aquisicao) {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", "lista"] });
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", "ultimo-custo"] });
    } else void queryClient.invalidateQueries({ queryKey: aquisicoesKeys.todos });
    void queryClient.invalidateQueries({ queryKey: produtosKeys.todos });
    void queryClient.invalidateQueries({ queryKey: ["estoque"] });
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.todos });
    void queryClient.invalidateQueries({ queryKey: relatoriosKeys.todos });
  };
}

export function useCriarAquisicao() {
  const ao = useAoAlterarAquisicao();
  return useMutation({
    mutationFn: ({
      payload,
      idempotencyKey,
    }: {
      payload: CabecalhoAquisicaoPayload;
      idempotencyKey: string;
    }) => aquisicoesApi.criar(payload, idempotencyKey),
    onSuccess: ao,
  });
}

export function useAtualizarCabecalhoAquisicao(id: string) {
  const ao = useAoAlterarAquisicao();
  const recarregar = useRecarregarDetalhe(id);
  return useMutation({
    mutationFn: ({ payload, versao }: { payload: CabecalhoAquisicaoPayload; versao: number }) =>
      aquisicoesApi.atualizarCabecalho(id, payload, versao),
    onSuccess: ao,
    onError: recarregar,
  });
}

export function useDefinirItemAquisicao(id: string) {
  const ao = useAoAlterarAquisicao();
  const recarregar = useRecarregarDetalhe(id);
  return useMutation({
    mutationFn: ({ produtoId, payload }: { produtoId: string; payload: ItemAquisicaoPayload }) =>
      aquisicoesApi.definirItem(id, produtoId, payload),
    onSuccess: ao,
    onError: recarregar,
  });
}

export function useRemoverItemAquisicao(id: string) {
  const ao = useAoAlterarAquisicao();
  const recarregar = useRecarregarDetalhe(id);
  return useMutation({
    mutationFn: ({ produtoId, versao }: { produtoId: string; versao: number }) =>
      aquisicoesApi.removerItem(id, produtoId, versao),
    onSuccess: ao,
    onError: recarregar,
  });
}

export function useConfirmarAquisicao(id: string) {
  const ao = useAoAlterarAquisicao();
  const recarregar = useRecarregarDetalhe(id);
  return useMutation({
    mutationFn: (versao: number) => aquisicoesApi.confirmar(id, versao),
    onSuccess: ao,
    onError: recarregar,
  });
}

export function useDescartarAquisicao() {
  const ao = useAoAlterarAquisicao();
  return useMutation({
    mutationFn: (id: string) => aquisicoesApi.descartar(id),
    onSuccess: () => ao(),
  });
}
