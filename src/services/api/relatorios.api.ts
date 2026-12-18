import { apiClient } from "./client";
import type { ContasAReceber, ResumoRelatorios } from "@/types/relatorio";

export const relatoriosApi = {
  async resumo(): Promise<ResumoRelatorios> {
    const { data } = await apiClient.get<ResumoRelatorios>("/relatorios/resumo");
    return data;
  },
  /** Fase 8.6 (C-13) — fiado em aberto por cliente, com o que já venceu. */
  async contasAReceber(): Promise<ContasAReceber> {
    const { data } = await apiClient.get<ContasAReceber>("/relatorios/contas-a-receber");
    return data;
  },
};
