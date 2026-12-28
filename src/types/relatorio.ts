/**
 * Aquisições (spec v3, seção 15) — Relatórios por aba (`/relatorios/{aba}?de=&ate=`). Nunca confundir: receita
 * realizada × potencial; custo real × estimado; resultado bruto só com custo real; lucro líquido não existe.
 */
export interface PeriodoRelatorio {
  de: string;
  ate: string;
}

export interface ValoresEstoque {
  pecas: number;
  pecasCustoReal: number;
  valorCustoReal: number;
  pecasCustoEstimado: number;
  valorCustoEstimado: number;
  pecasSemCusto: number;
  valorVendaPotencial: number;
}

export interface ResultadoBruto {
  custoReal: { pecas: number; receita: number; custo: number; resultadoBruto: number };
  custoEstimado: { pecas: number; receita: number; custoEstimado: number };
  semCusto: { pecas: number; receita: number };
}

export interface ResumoVendasRelatorio {
  quantidade: number;
  pecasVendidas: number;
  receitaBruta: number;
  receitaLiquida: number;
  ticketMedio: number;
  descontos: number;
  canceladas: number;
}

export interface ResumoAquisicoesRelatorio {
  quantidade: number;
  pecasAdquiridas: number;
  mercadorias: number;
  operacional: number;
  desembolso: number;
}

export interface RelatorioVisaoGeral {
  periodo: PeriodoRelatorio;
  vendas: ResumoVendasRelatorio;
  aquisicoes: ResumoAquisicoesRelatorio;
  estoque: ValoresEstoque;
  resultado: ResultadoBruto;
}

export interface LinhaAquisicaoRelatorio {
  id: string;
  codAquisicao: string;
  data: string;
  local: string;
  cidade: string;
  uf: string;
  mercadorias: number;
  operacional: number;
  desembolso: number;
  adquiridas: number;
  emEstoque: number;
  vendidas: number;
  devolvidas: number;
  outrasSaidas: number;
  percentualVendido: number;
  receitaRealizada: number;
  receitaPotencialAquisicao: number;
  receitaPotencialRestante: number;
  resultadoBruto: number;
}

export interface LinhaLocalRelatorio {
  local: string;
  cidade: string;
  uf: string;
  aquisicoes: number;
  adquiridas: number;
  mercadorias: number;
  operacional: number;
  desembolso: number;
  vendidas: number;
  receitaRealizada: number;
}

export interface RelatorioAquisicoes {
  periodo: PeriodoRelatorio;
  aquisicoes: LinhaAquisicaoRelatorio[];
  porLocal: LinhaLocalRelatorio[];
  totais: ResumoAquisicoesRelatorio & {
    vendidas: number;
    receitaRealizada: number;
    receitaPotencialRestante: number;
  };
}

export interface ComposicaoEstoque {
  rotulo: string;
  pecas: number;
  valorCustoReal: number;
  valorCustoEstimado: number;
}

export interface MovimentacaoMensal {
  mes: string;
  rotulo: string;
  entradas: { aquisicao: number; abertura: number; devolucao: number; outras: number };
  saidas: { venda: number; ajusteAquisicao: number; outras: number };
}

export interface RelatorioEstoque {
  estoque: ValoresEstoque;
  porCategoria: ComposicaoEstoque[];
  porTamanho: ComposicaoEstoque[];
  porCor: ComposicaoEstoque[];
  movimentacoesPorMes: MovimentacaoMensal[];
}

export interface LinhaDesempenho {
  chave: string;
  rotulo: string;
  pecas: number;
  receita: number;
}

export interface RelatorioVendas {
  periodo: PeriodoRelatorio;
  resumo: ResumoVendasRelatorio;
  evolucao: { data: string; vendas: number; receitaBruta: number }[];
  porCategoria: LinhaDesempenho[];
  porProduto: LinhaDesempenho[];
  vendedores: { vendedorId: string; nome: string; vendas: number; receitaBruta: number }[];
  resultado: ResultadoBruto;
}

export interface LinhaGiroProduto {
  produtoId: string;
  codProduto: string;
  nome: string;
  categoria: string;
  vendidas: number;
  saldo: number;
  giro: number;
}

export interface RelatorioProdutos {
  periodo: PeriodoRelatorio;
  maiorGiro: LinhaGiroProduto[];
  menorGiro: LinhaGiroProduto[];
  porCategoria: { categoria: string; vendidas: number; receita: number; saldo: number }[];
}

/** Série simples (rótulo → valor) para os gráficos de barra. */
export interface RelatorioSerie {
  label: string;
  valor: number;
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

/** Item 4 — totais de tarifas de adquirente (a partir dos snapshots dos pagamentos). Líquido = estimado. */
export interface TotaisTarifas {
  pagamentos: number;
  valorOriginal: number;
  valorProcessado: number;
  tarifas: number;
  acrescimos: number;
  liquidoEstimado: number;
  tarifasAbsorvidas: number;
  tarifasRepassadas: number;
  /** Item 4 — valor original devolvido à cliente (cancelamentos e devoluções). */
  valorOriginalDevolvido: number;
  acrescimosDevolvidos: number;
  /** Acréscimos cobrados e não devolvidos (saldo remanescente). */
  acrescimosRetidos: number;
  /** Tarifa recuperada da adquirente — regra aprovada: a adquirente não devolve (0). */
  tarifasRecuperadas: number;
  /** Tarifa da parte devolvida não recuperada da adquirente (custo da loja). */
  tarifasNaoRecuperadas: number;
}

export interface LinhaRelatorioTarifas extends TotaisTarifas {
  chave: string;
  rotulo: string;
}

export interface RelatorioTarifas {
  periodo: PeriodoRelatorio;
  resumo: TotaisTarifas;
  porAdquirente: LinhaRelatorioTarifas[];
  porModalidade: LinhaRelatorioTarifas[];
  porBandeira: LinhaRelatorioTarifas[];
}
