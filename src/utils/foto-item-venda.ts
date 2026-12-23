import type { ItemVenda } from "@/types/venda";

/**
 * Aquisições — qual imagem a tela de venda mostra para um item. O backend resolve `foto` na leitura: a fotografia
 * principal ATUAL do produto ou, depois da exclusão física, a foto histórica preservada. Sem cópia por venda.
 */
export type FotoDoItemVenda = { tipo: "foto"; url: string } | { tipo: "sem_foto" };

export function fotoDoItemVenda(item: Pick<ItemVenda, "foto">): FotoDoItemVenda {
  return item.foto ? { tipo: "foto", url: item.foto } : { tipo: "sem_foto" };
}
