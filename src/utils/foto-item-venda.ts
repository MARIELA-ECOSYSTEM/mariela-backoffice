import type { ItemVenda } from "@/types/venda";

/**
 * Fase 7.1 — qual imagem a tela de venda mostra para um item. Única fonte desta decisão.
 *
 * - `snapshot`: a cópia preservada com a venda (`fotoSnapshot.estado === "gerada"`). É a ÚNICA que pode ser ampliada —
 *   a ampliação nunca pede o original da galeria.
 * - `aguardando`: a venda tem foto, mas a cópia ainda não existe (`pendente`) ou não pôde ser feita (`falhou`) —
 *   fallback, sem buscar o original.
 * - `legado`: venda ANTERIOR à Fase 7.1 (sem `fotoSnapshot`) com a URL da galeria gravada no item — mesma miniatura de
 *   antes, com fallback se o arquivo não existir mais; sem ampliação. Nenhuma cópia é inventada para essas vendas.
 * - `sem_foto`: o item foi vendido sem foto.
 */
export type FotoDoItemVenda =
  | { tipo: "snapshot"; url: string; largura: number | null; altura: number | null }
  | { tipo: "aguardando"; estado: "pendente" | "falhou" }
  | { tipo: "legado"; url: string }
  | { tipo: "sem_foto" };

export function fotoDoItemVenda(item: Pick<ItemVenda, "foto" | "fotoSnapshot">): FotoDoItemVenda {
  const snapshot = item.fotoSnapshot ?? null;
  if (snapshot) {
    if (snapshot.estado === "gerada" && snapshot.url) {
      return {
        tipo: "snapshot",
        url: snapshot.url,
        largura: snapshot.largura,
        altura: snapshot.altura,
      };
    }
    return { tipo: "aguardando", estado: snapshot.estado === "falhou" ? "falhou" : "pendente" };
  }
  if (item.foto) return { tipo: "legado", url: item.foto };
  return { tipo: "sem_foto" };
}
