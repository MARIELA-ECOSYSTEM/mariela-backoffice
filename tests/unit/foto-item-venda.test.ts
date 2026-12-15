import { describe, expect, it } from "bun:test";
import type { FotoSnapshotItem } from "../../src/types/venda";
import { fotoDoItemVenda } from "../../src/utils/foto-item-venda";

const ORIGINAL = "https://midia.exemplo.com/products/p1/original.jpg";
const COPIA = "https://midia.exemplo.com/sales-snapshots/v1/i1.webp";

function snapshot(extra: Partial<FotoSnapshotItem>): FotoSnapshotItem {
  return {
    estado: "gerada",
    origemMidiaId: "m1",
    url: COPIA,
    largura: 640,
    altura: 427,
    tamanho: 15_000,
    contentType: "image/webp",
    tentativas: 0,
    ultimoErro: null,
    geradaEm: "2026-12-10T14:00:05.000Z",
    atualizadoEm: "2026-12-10T14:00:05.000Z",
    ...extra,
  };
}

describe("Fase 7.1 — fotoDoItemVenda (qual imagem a tela da venda mostra)", () => {
  it("cópia gerada: usa a CÓPIA (nunca o original), com as dimensões dela", () => {
    expect(fotoDoItemVenda({ foto: ORIGINAL, fotoSnapshot: snapshot({}) })).toEqual({
      tipo: "snapshot",
      url: COPIA,
      largura: 640,
      altura: 427,
    });
  });

  it("cópia pendente ou falha: fallback (aguardando), sem cair para o original", () => {
    const pendente = snapshot({ estado: "pendente", url: null, largura: null, altura: null });
    const falhou = snapshot({ estado: "falhou", url: null, largura: null, altura: null });
    expect(fotoDoItemVenda({ foto: ORIGINAL, fotoSnapshot: pendente })).toEqual({
      tipo: "aguardando",
      estado: "pendente",
    });
    expect(fotoDoItemVenda({ foto: ORIGINAL, fotoSnapshot: falhou })).toEqual({
      tipo: "aguardando",
      estado: "falhou",
    });
    // Estado inconsistente (gerada sem url) nunca vira imagem.
    expect(fotoDoItemVenda({ foto: ORIGINAL, fotoSnapshot: snapshot({ url: null }) }).tipo).toBe(
      "aguardando",
    );
  });

  it("venda antiga sem fotoSnapshot (ausente ou null) com foto gravada: legado; sem foto: sem_foto", () => {
    expect(fotoDoItemVenda({ foto: ORIGINAL })).toEqual({ tipo: "legado", url: ORIGINAL });
    expect(fotoDoItemVenda({ foto: ORIGINAL, fotoSnapshot: null })).toEqual({
      tipo: "legado",
      url: ORIGINAL,
    });
    expect(fotoDoItemVenda({ foto: null, fotoSnapshot: null })).toEqual({ tipo: "sem_foto" });
    expect(fotoDoItemVenda({ foto: null })).toEqual({ tipo: "sem_foto" });
  });
});
