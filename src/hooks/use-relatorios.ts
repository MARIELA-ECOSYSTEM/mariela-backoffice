import { useQuery } from "@tanstack/react-query";
import { relatoriosApi, type PeriodoConsulta } from "@/services/api/relatorios.api";

export const relatoriosKeys = {
  todos: ["relatorios"] as const,
  aba: (aba: string, periodo: PeriodoConsulta) =>
    ["relatorios", aba, periodo.de ?? "", periodo.ate ?? ""] as const,
  contasAReceber: ["relatorios", "contas-a-receber"] as const,
};

const STALE = 30_000;

export function useRelatorioVisaoGeral(periodo: PeriodoConsulta, ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("visao-geral", periodo),
    queryFn: () => relatoriosApi.visaoGeral(periodo),
    staleTime: STALE,
    enabled: ativo,
  });
}
export function useRelatorioAquisicoes(periodo: PeriodoConsulta, ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("aquisicoes", periodo),
    queryFn: () => relatoriosApi.aquisicoes(periodo),
    staleTime: STALE,
    enabled: ativo,
  });
}
export function useRelatorioEstoque(ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("estoque", {}),
    queryFn: () => relatoriosApi.estoque(),
    staleTime: STALE,
    enabled: ativo,
  });
}
export function useRelatorioVendas(periodo: PeriodoConsulta, ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("vendas", periodo),
    queryFn: () => relatoriosApi.vendas(periodo),
    staleTime: STALE,
    enabled: ativo,
  });
}
export function useRelatorioProdutos(periodo: PeriodoConsulta, ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("produtos", periodo),
    queryFn: () => relatoriosApi.produtos(periodo),
    staleTime: STALE,
    enabled: ativo,
  });
}

export function useRelatorioTarifas(periodo: PeriodoConsulta, ativo = true) {
  return useQuery({
    queryKey: relatoriosKeys.aba("tarifas", periodo),
    queryFn: () => relatoriosApi.tarifas(periodo),
    staleTime: STALE,
    enabled: ativo,
  });
}

/** Fase 8.6 (C-13) — sem `staleTime`: o saldo muda a cada baixa ou recebimento. */
export function useContasAReceber() {
  return useQuery({
    queryKey: relatoriosKeys.contasAReceber,
    queryFn: () => relatoriosApi.contasAReceber(),
  });
}
