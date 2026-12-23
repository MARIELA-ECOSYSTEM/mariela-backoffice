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
  /** Aquisições — custo da abertura (só na 1ª entrada de produto sem aquisição; padrão estimado). */
  custoAbertura?: { modo: "estimado" | "real" | "desconhecido"; unitario?: number };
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
/** `cadastro` = nome antigo do saldo inicial (lido como abertura). */
export type OrigemMovimentacaoEstoque =
  "manual" | "venda" | "cancelamento" | "cadastro" | "abertura" | "aquisicao" | "aquisicao_ajuste";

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
  /**
   * Aquisições — aquisição de origem e SNAPSHOT do item (gravado na movimentação). Legíveis mesmo depois da exclusão
   * física do produto. Registros anteriores vêm `null` (a tela cai no catálogo atual).
   */
  aquisicaoId?: string | null;
  codProduto?: string | null;
  nomeProduto?: string | null;
  cor?: string | null;
  tamanho?: string | null;
  /** ISO 8601 (UTC). */
  criadoEm: string;
}

/** Aquisições — contadores de um tamanho, calculados do histórico de movimentações. */
export interface ContadoresEstoque {
  adquirida: number;
  vendida: number;
  devolvida: number;
  vendidaLiquida: number;
  outrasEntradas: number;
  outrasSaidas: number;
  esperado: number;
}

export type SituacaoEstoque = "em_estoque" | "parcialmente_vendido" | "zerado";

export interface ContadoresProduto {
  produtoId: string;
  totais: ContadoresEstoque & { disponivel: number; situacao: SituacaoEstoque };
  variantes: {
    varianteId: string;
    cor: string;
    tamanhos: (ContadoresEstoque & {
      tamanhoId: string;
      tamanho: string;
      disponivel: number;
      situacao: SituacaoEstoque;
    })[];
  }[];
}

/** Filtros da consulta (todos opcionais, combinados com E). `de`/`ate`: AAAA-MM-DD, dias de Brasília, inclusivos. */
export interface FiltrosMovimentacoes {
  produtoId?: string | undefined;
  varianteId?: string | undefined;
  tamanhoId?: string | undefined;
  tipo?: TipoMovimentacaoEstoque | undefined;
  origem?: OrigemMovimentacaoEstoque | undefined;
  aquisicaoId?: string | undefined;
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
