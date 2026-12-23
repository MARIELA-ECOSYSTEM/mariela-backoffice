import type { CustoAbertura } from "./produto";

export interface TamanhoVariante {
  id: string;
  tamanho: string;
  quantidade: number;
}

export interface Variante {
  id: string;
  codVariante: string;
  cor: string;
  quantidadeVariante: number;
  /**
   * Fase 7 — `id` da imagem principal da galeria DESTA variante (ou `null`: vale a primeira pela ordem). As imagens
   * ficam em `Produto.midias` com `varianteId`; os antigos `foto`/`video` da variante não existem mais.
   */
  midiaPrincipalId: string | null;
  tamanhos: TamanhoVariante[];
}

export interface CriarVarianteRequest {
  /**
   * Código gerado pelo backend (`PROD-0001-AZUL`). Não é enviado pelo cliente;
   * fica aqui apenas para compatibilidade de leitura da resposta.
   */
  codVariante?: string | undefined;
  cor: string;
}

export type AtualizarVarianteRequest = CriarVarianteRequest;

export interface AdicionarTamanhoRequest {
  tamanho: string;
  quantidade: number;
  /** Aquisições — custo da abertura (só na 1ª entrada de produto sem aquisição; padrão estimado). */
  custoAbertura?: CustoAbertura | undefined;
}

/** Fase 8.6 (A-03) — `POST /produtos/:id/variantes/:varianteId/tamanhos/lote`: todos entram, ou nenhum. */
export interface AdicionarTamanhosLoteRequest {
  tamanhos: Omit<AdicionarTamanhoRequest, "custoAbertura">[];
  custoAbertura?: CustoAbertura | undefined;
}

/** Mesmo limite do backend (`LIMITE_TAMANHOS_POR_LOTE`). */
export const LIMITE_TAMANHOS_POR_LOTE = 20;
