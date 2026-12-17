export interface EntradaEstoqueRequest {
  produtoId: string;
  varianteId: string;
  /** Informe tamanhoId para somar em um tamanho existente. */
  tamanhoId?: string | undefined;
  /** Informe tamanho para criar um novo tamanho na variante. */
  tamanho?: string | undefined;
  quantidade: number;
  /** Fase 2 — uma por operação, reusada em toda nova tentativa (`EntradaEstoqueDto.idempotencyKey`, opcional). */
  idempotencyKey?: string;
}

export interface SaidaEstoqueRequest {
  produtoId: string;
  varianteId: string;
  tamanhoId: string;
  quantidade: number;
  motivo: string;
  /** Fase 2 — uma por operação, reusada em toda nova tentativa (`SaidaEstoqueDto.idempotencyKey`, opcional). */
  idempotencyKey?: string;
}

/** Distribuição do estoque de uma cor (variante) por tamanho. */
export interface EstoqueCorResumo {
  varianteId: string;
  cor: string;
  quantidade: number;
  tamanhos: { id: string; tamanho: string; quantidade: number }[];
}

export interface ResumoEstoqueProduto {
  produtoId: string;
  codProduto: string;
  nome: string;
  categoria: string;
  foto: string | null;
  /** Todas as fotos do produto (uma por variante) para a miniatura com carrossel. */
  fotos: string[];
  /** Cores disponíveis com os tamanhos e quantidades de cada uma. */
  cores: EstoqueCorResumo[];
  /** Referência à coleção do produto (nome resolvido na UI). */
  colecaoId?: string | null;
  /** Referência à campanha do produto (nome resolvido na UI). */
  campanhaId?: string | null;
  quantidadeTotal: number;
  totalVariantes: number;
  estoqueZeradoEm?: string | null;
}

// ─── Fase 8.3 (F-05) — histórico de movimentações (`GET /estoque/movimentacoes`, Backend Fase 8.1) ───────────────

export type TipoMovimentacaoEstoque = "entrada" | "saida";
export type OrigemMovimentacaoEstoque = "manual" | "venda" | "cancelamento" | "cadastro";

/** Uma linha do ledger como a API devolve (somente leitura; só campos gravados — nada reconstruído). */
export interface MovimentacaoEstoque {
  id: string;
  produtoId: string;
  varianteId: string;
  tamanhoId: string;
  tipo: TipoMovimentacaoEstoque;
  quantidade: number;
  saldoResultante: number;
  motivo: string | null;
  usuarioId: string | null;
  /** A API sempre informa (registros anteriores à F04 vêm como `manual`); ausente só em resposta fora do contrato. */
  origem?: OrigemMovimentacaoEstoque | null;
  vendaId: string | null;
  /** ISO 8601 (UTC). */
  criadoEm: string;
}

/** Filtros da consulta (todos opcionais, combinados com E). `de`/`ate`: AAAA-MM-DD, dias de Brasília, inclusivos. */
export interface FiltrosMovimentacoes {
  produtoId?: string | undefined;
  varianteId?: string | undefined;
  tamanhoId?: string | undefined;
  tipo?: TipoMovimentacaoEstoque | undefined;
  de?: string | undefined;
  ate?: string | undefined;
  page: number;
  limit: number;
}

export interface PaginaMovimentacoes {
  movimentacoes: MovimentacaoEstoque[];
  total: number;
  page: number;
  totalPages: number;
}
