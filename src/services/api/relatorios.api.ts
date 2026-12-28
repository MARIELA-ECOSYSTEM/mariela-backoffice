import { apiClient } from "./client";
import type {
  ContasAReceber,
  RelatorioAquisicoes,
  RelatorioEstoque,
  RelatorioProdutos,
  RelatorioTarifas,
  RelatorioVendas,
  RelatorioVisaoGeral,
} from "@/types/relatorio";

export interface PeriodoConsulta {
  de?: string | undefined;
  ate?: string | undefined;
}

/** Aquisições (spec v3, seção 15) — uma rota por aba; período padrão: mês corrente (Brasília). */
export const relatoriosApi = {
  async visaoGeral(periodo: PeriodoConsulta = {}): Promise<RelatorioVisaoGeral> {
    const { data } = await apiClient.get<RelatorioVisaoGeral>("/relatorios/visao-geral", {
      params: { ...periodo },
    });
    return data;
  },
  async aquisicoes(periodo: PeriodoConsulta = {}): Promise<RelatorioAquisicoes> {
    const { data } = await apiClient.get<RelatorioAquisicoes>("/relatorios/aquisicoes", {
      params: { ...periodo },
    });
    return data;
  },
  async estoque(): Promise<RelatorioEstoque> {
    const { data } = await apiClient.get<RelatorioEstoque>("/relatorios/estoque");
    return data;
  },
  async vendas(periodo: PeriodoConsulta = {}): Promise<RelatorioVendas> {
    const { data } = await apiClient.get<RelatorioVendas>("/relatorios/vendas", {
      params: { ...periodo },
    });
    return data;
  },
  async produtos(periodo: PeriodoConsulta = {}): Promise<RelatorioProdutos> {
    const { data } = await apiClient.get<RelatorioProdutos>("/relatorios/produtos", {
      params: { ...periodo },
    });
    return data;
  },
  /** Item 4 — tarifas de adquirente dos pagamentos do período (snapshots). */
  async tarifas(periodo: PeriodoConsulta = {}): Promise<RelatorioTarifas> {
    const { data } = await apiClient.get<RelatorioTarifas>("/relatorios/tarifas", {
      params: { ...periodo },
    });
    return data;
  },
  /** Fase 8.6 (C-13) — fiado em aberto por cliente, com o que já venceu. */
  async contasAReceber(): Promise<ContasAReceber> {
    const { data } = await apiClient.get<ContasAReceber>("/relatorios/contas-a-receber");
    return data;
  },
};
