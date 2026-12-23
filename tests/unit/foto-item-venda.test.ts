import { describe, expect, it } from "bun:test";
import { fotoDoItemVenda } from "../../src/utils/foto-item-venda";

const FOTO = "https://midia.exemplo.com/products/p1/u1.jpg";

describe("Aquisições — fotoDoItemVenda (foto resolvida pelo backend na leitura)", () => {
  it("com foto (principal atual ou histórica): mostra a URL", () => {
    expect(fotoDoItemVenda({ foto: FOTO })).toEqual({ tipo: "foto", url: FOTO });
  });
  it("sem foto: placeholder", () => {
    expect(fotoDoItemVenda({ foto: null })).toEqual({ tipo: "sem_foto" });
  });
});
