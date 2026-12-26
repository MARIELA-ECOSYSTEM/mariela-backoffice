import type { SelecaoFacetas } from "@/lib/filtros/facetas";
import type { InstagramStatus } from "@/utils/instagram";
import type { MidiaProduto } from "./media";
import type { Variante } from "./variante";

export interface Produto {
  id: string;
  /** Código sequencial gerado pela API (`PROD-0001`). Somente leitura. */
  codProduto: string;
  nome: string;
  descricao?: string;
  categoria: string;
  colecaoId?: string | null;
  campanhaId?: string | null;
  fornecedorId?: string | null;
  precoVenda: number;
  /**
   * Aquisições — cada produto é UM lote: a aquisição de origem (`null` = estoque de abertura ou ainda sem estoque) e o
   * custo do lote, com a classificação (real, estimado = preço ÷ 2,4 na abertura, desconhecido). Nunca editados pelo
   * formulário do produto.
   */
  aquisicaoId?: string | null;
  custo?: CustoProduto;
  /** Preenchido quando o cadastro foi recriado por uma devolução depois da exclusão física. */
  reconstruidoEm?: string | null;
  ehNovidade: boolean;
  /**
   * Item 2 do backlog — link opcional da publicação no Instagram e status manual. Opcionais no tipo porque produtos
   * anteriores ao item (ou respostas antigas em cache) podem não trazê-los: ausência = sem link e "Não publicado"
   * (`statusInstagramDoProduto`).
   */
  instagramUrl?: string | null;
  instagramStatus?: InstagramStatus;
  ehPromocao: boolean;
  precoPromocional?: number | null;
  quantidadeTotal: number;
  estoqueZeradoEm?: string | null;
  variantes: Variante[];
  /**
   * Galeria do produto (`Produto.midias` do backend). Fase 7 — cada imagem pertence a uma variante (`varianteId`), com
   * ordem e principal (`Variante.midiaPrincipalId`) próprias; o vídeo é do produto. Regras de leitura:
   * `utils/galeria.ts` (mesmas do backend). Opcional só para respostas parciais (ex.: listas antigas em cache).
   */
  midias?: MidiaProduto[];
  criadoEm: string;
  atualizadoEm: string;
}

/** O código NÃO faz parte do payload: quem gera é a API. */
export interface ProdutoPayload {
  nome: string;
  descricao?: string | undefined;
  categoria: string;
  colecaoId?: string | null | undefined;
  campanhaId?: string | null | undefined;
  fornecedorId?: string | null | undefined;
  precoVenda: number;
  ehNovidade: boolean;
  /** Item 2 do backlog — `null` remove o link; o formulário sempre envia os dois campos. */
  instagramUrl?: string | null | undefined;
  instagramStatus?: InstagramStatus | undefined;
}

export type ClassificacaoCusto = "real" | "estimado" | "desconhecido";

export interface CustoProduto {
  unitario: number | null;
  classificacao: ClassificacaoCusto;
  definidoEm: string | null;
}

/** Aquisições — custo da abertura escolhido na 1ª entrada de um produto sem aquisição (padrão: estimado). */
export interface CustoAbertura {
  modo: "estimado" | "real" | "desconhecido";
  unitario?: number;
}

/** Resultado de `POST /produtos/exclusao` (lote). */
export interface ResultadoExclusaoEmLote {
  solicitados: number;
  excluidos: number;
  bloqueados: {
    id: string;
    codProduto: string | null;
    nome: string | null;
    motivo: string;
    mensagem: string;
  }[];
}

export type OrdenarProdutoPor =
  "nome" | "codProduto" | "precoVenda" | "quantidadeTotal" | "criadoEm";
export type Ordem = "asc" | "desc";
/**
 * Fase 10.2 (Achado 10.2) — `"todos"` foi removido: o backend real
 * (`ListarEstoqueQueryDto.disponibilidade`) só aceita `disponivel`/`sem-estoque`
 * (`400` para qualquer outro valor), e nenhuma tela chegou a enviar esse
 * parâmetro ao servidor (o filtro de Estoque é aplicado 100% no cliente sobre
 * a lista completa — ver `estoque/index.tsx`). `"todos"` nunca foi atribuído
 * em lugar nenhum (dead code); removê-lo não muda nenhum comportamento.
 * Migrar este filtro para o servidor fica para uma fase dedicada de
 * paginação/filtros (Achado 10.1).
 */
export type FiltroDisponibilidade = "disponivel" | "sem-estoque";

/**
 * Etapa 18.32 — os filtros singulares (`categoria`, `colecaoId`, `campanhaId`,
 * `fornecedorId`, `disponibilidade`) foram removidos: o backend real rejeita
 * esses parâmetros com 400 (`ListarProdutosQueryDto` só aceita a seleção em
 * CSV/plural — `categorias`, `colecoes`, `campanhas`, `fornecedores`,
 * `estoque` —, já coberta por `facetas`/`selecaoParaQuery`). Confirmado que
 * nenhuma tela chegou a popular esses campos (dead code desde sempre).
 *
 * Etapa 5.1 (validação pré-corte) — pelo mesmo motivo, `promocao`/`novidade`
 * de nível superior (antigo tipo `FiltroBooleano`, valores `sim`/`nao`) foram
 * removidos daqui: nenhuma tela populava esses campos (dead code), e o
 * backend real só reconhece esses dois filtros dentro do esquema de facetas
 * (`facetas.promocao`/`facetas.novidade`, valores `promocao`/`sem_promocao`
 * e `novidade`/`sem_novidade` — ver `FACETAS_PRODUTO` em
 * `src/lib/filtros/produtos-facetas.ts`, já correto, já em uso pela tela real
 * desde sempre).
 */
export interface ProdutoFiltros {
  /** Seleção multivalorada das facetas (`{ categorias: ["Vestidos"] }`). */
  facetas?: SelecaoFacetas | undefined;
  busca?: string | undefined;
  ordenarPor?: OrdenarProdutoPor | undefined;
  ordem?: Ordem | undefined;
}

export interface PromocaoRequest {
  ehPromocao: boolean;
  precoPromocional?: number | null;
}

export interface NovidadeRequest {
  ehNovidade: boolean;
}
