/**
 * Aquisições (spec v3) — contrato de `/aquisicoes`. O Backend é a autoridade de todos os cálculos (preço sugerido,
 * totais); o Backoffice só mostra a prévia com a mesma função (`utils/formacao-preco.ts`).
 */

export type SituacaoAquisicao = "rascunho" | "confirmada";
export type ModoPreco = "percentual" | "preco";

export interface CombinacaoAquisicao {
  varianteId: string | null;
  codVariante: string | null;
  tamanhoId: string | null;
  cor: string;
  tamanho: string;
  quantidade: number;
}

export interface ItemAquisicao {
  id: string;
  produtoId: string;
  codProduto: string;
  nomeProduto: string;
  categoria: string;
  fornecedorId: string | null;
  custoUnitario: number;
  modoPreco: ModoPreco;
  percentualAcrescimo: number | null;
  precoSugerido: number;
  quantidadeTotal: number;
  custoTotal: number;
  receitaPotencial: number;
  combinacoes: CombinacaoAquisicao[];
  /** Só no detalhe: estado ATUAL do produto (pode ter sido excluído). */
  produtoExiste?: boolean;
  precoVendaAtual?: number | null;
  estoqueAtual?: number | null;
  foto?: string | null;
}

export interface Aquisicao {
  id: string;
  codAquisicao: string;
  situacao: SituacaoAquisicao;
  /** ISO; dia da compra (12:00 UTC). */
  data: string;
  local: string;
  cidade: string;
  uf: string;
  observacao: string | null;
  valorOperacional: number;
  complementoOperacional: string | null;
  itens: ItemAquisicao[];
  totalMercadorias: number;
  desembolsoTotal: number;
  quantidadeProdutos: number;
  quantidadeUnidades: number;
  receitaPotencial: number;
  confirmadaEm: string | null;
  /** Concorrência otimista: devolvida em toda edição. */
  versao: number;
  criadoEm: string;
  atualizadoEm: string;
}

export interface CabecalhoAquisicaoPayload {
  data: string;
  local: string;
  cidade: string;
  uf: string;
  observacao?: string | null;
  valorOperacional?: number | null;
  complementoOperacional?: string | null;
}

export interface ItemAquisicaoPayload {
  custoUnitario: number;
  modoPreco: ModoPreco;
  percentualAcrescimo?: number | null;
  precoSugerido?: number | null;
  quantidadeTotal?: number;
  combinacoes: { cor: string; tamanho: string; quantidade: number }[];
  versao: number;
}

export interface FiltrosAquisicoes {
  de?: string | undefined;
  ate?: string | undefined;
  busca?: string | undefined;
  situacao?: SituacaoAquisicao | undefined;
  page: number;
  limit: number;
}

export interface UltimoCusto {
  custoUnitario: number;
  precoSugerido: number;
  data: string;
  local: string;
  cidade: string;
  uf: string;
  aquisicaoId: string;
  codAquisicao: string;
}

export interface ResultadoFormacaoPreco {
  custoUnitario: number;
  modoPreco: ModoPreco;
  percentualAcrescimo: number | null;
  precoSugerido: number;
  quantidade: number;
  custoTotal: number;
  receitaPotencial: number;
}

export const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;
