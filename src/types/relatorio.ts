/**
 * Contratos de relatórios preparados para a futura API NestJS.
 * `demonstracao: true` sinaliza que os números vêm de dados de demonstração.
 */
export interface RelatorioSerie {
  label: string;
  valor: number;
}

export interface ResumoRelatorios {
  demonstracao: boolean;
  geradoEm: string;
  totalProdutos: number;
  totalVariantes: number;
  pecasEmEstoque: number;
  produtosSemEstoque: number;
  valorCustoEstoque: number;
  valorVendaEstoque: number;
  margemMediaPercentual: number;
  produtosPorCategoria: RelatorioSerie[];
  pecasPorCategoria: RelatorioSerie[];
  topEstoque: RelatorioSerie[];
  cadastrosPorMes: RelatorioSerie[];
}

/**
 * Fase 8.6 (C-13) — `GET /relatorios/contas-a-receber`: o FIADO em aberto de vendas não canceladas, por cliente.
 * Uma parcela está VENCIDA quando o vencimento é anterior a HOJE no fuso da loja (vence hoje = ainda não venceu).
 */
export interface ParcelaAReceber {
  numero: number;
  total: number;
  vencimento: string;
  valor: number;
  valorRecebido: number;
  saldo: number;
  situacao: string;
  vencida: boolean;
  diasEmAtraso: number;
}

export interface VendaAReceber {
  vendaId: string;
  codigo: string;
  dataVenda: string;
  saldo: number;
  parcelas: ParcelaAReceber[];
}

export interface ClienteAReceber {
  clienteId: string | null;
  clienteNome: string;
  totalEmAberto: number;
  totalVencido: number;
  parcelasEmAberto: number;
  parcelasVencidas: number;
  proximoVencimento: string | null;
  vendas: VendaAReceber[];
}

export interface ContasAReceber {
  geradoEm: string;
  resumo: {
    totalEmAberto: number;
    totalVencido: number;
    clientes: number;
    parcelasEmAberto: number;
    parcelasVencidas: number;
  };
  clientes: ClienteAReceber[];
}
