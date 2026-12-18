import { useQuery } from "@tanstack/react-query";
import { relatoriosApi } from "@/services/api/relatorios.api";

export const relatoriosKeys = {
  todos: ["relatorios"] as const,
  resumo: ["relatorios", "resumo"] as const,
  contasAReceber: ["relatorios", "contas-a-receber"] as const,
};

export function useResumoRelatorios() {
  return useQuery({
    queryKey: relatoriosKeys.resumo,
    queryFn: () => relatoriosApi.resumo(),
    staleTime: 30_000,
  });
}

/** Fase 8.6 (C-13) — sem `staleTime`: o saldo muda a cada baixa ou recebimento. */
export function useContasAReceber() {
  return useQuery({
    queryKey: relatoriosKeys.contasAReceber,
    queryFn: () => relatoriosApi.contasAReceber(),
  });
}
