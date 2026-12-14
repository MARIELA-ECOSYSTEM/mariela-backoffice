import type { MidiaProduto } from "@/types/media";
import type { Produto } from "@/types/produto";
import type { Variante } from "@/types/variante";

/**
 * Fase 7 — leitura da galeria POR VARIANTE, com as MESMAS regras do backend
 * (`mariela-backend/src/modules/produtos/utils/midias.util.ts`, usadas pelo PDV, Estoque e Vendas):
 * - imagens de uma variante pela ordem dela;
 * - principal da variante: `variante.midiaPrincipalId` se ainda for uma imagem dela; senão a primeira pela ordem;
 * - capa do produto: a principal da primeira variante (na ordem das variantes) que tem imagens.
 * Nada aqui altera dados.
 */

type ComMidias = Pick<Produto, "midias">;
type VarianteLeitura = Pick<Variante, "id" | "midiaPrincipalId">;

/** Imagens de UMA variante pela ordem (desempate estável pela posição no array). */
export function imagensDaVariante(produto: ComMidias, varianteId: string): MidiaProduto[] {
  return (produto.midias ?? [])
    .filter((m) => m.tipo === "image" && m.varianteId === varianteId)
    .sort((a, b) => a.ordem - b.ordem);
}

/** `id` da principal efetiva da variante, ou `null` (variante sem imagens). */
export function idPrincipalDaVariante(
  produto: ComMidias,
  variante: VarianteLeitura,
): string | null {
  const imagens = imagensDaVariante(produto, variante.id);
  return (imagens.find((m) => m.id === variante.midiaPrincipalId) ?? imagens[0])?.id ?? null;
}

/** URL da principal da variante, ou `null`. */
export function fotoDaVariante(produto: ComMidias, variante: VarianteLeitura): string | null {
  const id = idPrincipalDaVariante(produto, variante);
  return (produto.midias ?? []).find((m) => m.id === id)?.url ?? null;
}

/** Capa do produto: principal da primeira variante com imagens; `null` sem nenhuma imagem. */
export function capaDoProduto(produto: Pick<Produto, "midias" | "variantes">): string | null {
  for (const variante of produto.variantes) {
    const foto = fotoDaVariante(produto, variante);
    if (foto) return foto;
  }
  return null;
}

export interface ImagemEfetiva {
  id: string;
  url: string;
  varianteId: string;
  cor: string;
  /** Principal DA VARIANTE (cada variante tem a sua). */
  principal: boolean;
  /** É a capa do produto (principal da primeira variante com imagens). */
  capa: boolean;
}

export interface GaleriaEfetiva {
  /** Variante a variante (na ordem das variantes): principal primeiro, depois a ordem da galeria. */
  imagens: ImagemEfetiva[];
  video: MidiaProduto | null;
}

/** Tudo o que se exibe de um produto: imagens de todas as variantes (com a cor) e o vídeo. */
export function galeriaEfetiva(produto: Pick<Produto, "midias" | "variantes">): GaleriaEfetiva {
  // A capa é a principal da PRIMEIRA variante que tem imagens.
  const varianteDaCapa =
    produto.variantes.find((variante) => imagensDaVariante(produto, variante.id).length > 0)?.id ??
    null;
  const imagens = produto.variantes.flatMap((variante) => {
    const principal = idPrincipalDaVariante(produto, variante);
    const daVariante = imagensDaVariante(produto, variante.id);
    return [
      ...daVariante.filter((m) => m.id === principal),
      ...daVariante.filter((m) => m.id !== principal),
    ].map((m) => ({
      id: m.id,
      url: m.url,
      varianteId: variante.id,
      cor: variante.cor,
      principal: m.id === principal,
      capa: m.id === principal && variante.id === varianteDaCapa,
    }));
  });
  const video = (produto.midias ?? []).find((m) => m.tipo === "video") ?? null;
  return { imagens, video };
}

/** URLs de todas as imagens do produto, na ordem de `galeriaEfetiva` (capa primeiro). */
export function urlsDoProduto(produto: Pick<Produto, "midias" | "variantes">): string[] {
  return galeriaEfetiva(produto).imagens.map((imagem) => imagem.url);
}
