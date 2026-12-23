/**
 * Aquisições (spec v3, seção 15.1) — Dashboard SIMPLES (`GET /dashboard/resumo?mes=YYYY-MM`). Todos os números vêm do
 * servidor; a UI nunca deriva métricas. Análises completas ficam em Relatórios.
 */
export interface MesReferencia {
  /** Formato YYYY-MM. */
  valor: string;
  /** Rótulo pronto para exibição (ex.: "agosto 2026"). */
  label: string;
}

export interface PontoEvolucaoVendas {
  data: string;
  label: string;
  vendas: number;
  receitaBruta: number;
}

export interface ResumoDashboard {
  mesReferencia: string;
  mesLabel: string;
  mesesDisponiveis: MesReferencia[];
  vendasHoje: { quantidade: number; receitaBruta: number };
  mes: {
    vendas: number;
    receitaBruta: number;
    receitaLiquida: number;
    ticketMedio: number;
    receitaBrutaMesAnterior: number;
    variacaoPercentual: number | null;
  };
  estoque: {
    pecas: number;
    valorCustoReal: number;
    valorCustoEstimado: number;
    pecasSemCusto: number;
  };
  aquisicoesMes: { quantidade: number; pecas: number; desembolso: number };
  aptosExclusao: number;
  evolucao: PontoEvolucaoVendas[];
}
