import { describe, expect, it } from "bun:test";
import {
  criarPromocaoSchema,
  entradaSchema,
  movimentacaoSchema,
  produtoSchema,
  tamanhoSchema,
} from "../../src/schemas/produto.schema";

/**
 * Fase 8.2 — migração zod 3 → 4 (GHSA-mrhx-c7xc-m3w5). Fixa o comportamento visível dos schemas de produto: a coerção
 * de texto para número, a mensagem "Informe um valor." SÓ no erro de tipo (antigo `invalid_type_error`) e as mensagens
 * próprias de cada regra — iguais às do zod 3.
 */
function mensagens(resultado: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return Object.fromEntries(
    (resultado.error?.issues ?? []).map((i) => [i.path.join("."), i.message]),
  );
}

const produtoValido = {
  nome: "Vestido",
  categoria: "Vestidos",
  precoVenda: "100",
  ehNovidade: false,
  // Item 2 do backlog — o formulário sempre fornece os dois campos (link vazio = sem link).
  instagramUrl: "",
  instagramStatus: "NAO_PUBLICADO",
};

describe("produtoSchema (zod 4)", () => {
  it("coage texto numérico para number e aplica trim", () => {
    const r = produtoSchema.safeParse({ ...produtoValido, nome: "  Vestido  " });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ nome: "Vestido", precoVenda: 100 });
  });

  it("Aquisições: o cadastro não tem custo nem margem (o custo é do lote)", () => {
    const r = produtoSchema.safeParse({ ...produtoValido, precoCusto: "50" });
    expect(r.success).toBe(true);
    expect(r.data).not.toHaveProperty("precoCusto");
  });

  it("texto não numérico: 'Informe um valor.' (erro de tipo)", () => {
    expect(mensagens(produtoSchema.safeParse({ ...produtoValido, precoVenda: "abc" }))).toEqual({
      precoVenda: "Informe um valor.",
    });
  });

  it("zero ou vazio: mensagem da regra de positivo (não a de tipo)", () => {
    expect(mensagens(produtoSchema.safeParse({ ...produtoValido, precoVenda: 0 }))).toEqual({
      precoVenda: "Preço de venda deve ser maior que zero.",
    });
    expect(mensagens(produtoSchema.safeParse({ ...produtoValido, precoVenda: "" }))).toEqual({
      precoVenda: "Preço de venda deve ser maior que zero.",
    });
  });

  it("mais de 2 casas decimais: mensagem própria", () => {
    expect(
      mensagens(produtoSchema.safeParse({ ...produtoValido, precoVenda: "10.123" })),
    ).toMatchObject({
      precoVenda: "Informe um valor com até 2 casas decimais.",
    });
  });

  it("nome e categoria obrigatórios / limite de nome", () => {
    expect(
      mensagens(produtoSchema.safeParse({ ...produtoValido, nome: "  ", categoria: "" })),
    ).toEqual({
      nome: "Nome é obrigatório.",
      categoria: "Categoria é obrigatória.",
    });
    expect(mensagens(produtoSchema.safeParse({ ...produtoValido, nome: "x".repeat(121) }))).toEqual(
      { nome: "Máximo de 120 caracteres." },
    );
  });
});

describe("produtoSchema — Item 2 (Instagram)", () => {
  it("aceita link vazio, http e https (aparado) e os dois status", () => {
    for (const extra of [
      { instagramUrl: "" },
      { instagramUrl: "   " },
      { instagramUrl: "https://www.instagram.com/p/C0d1g0/" },
      { instagramUrl: "  http://instagram.com/marielaloja_  " },
      { instagramStatus: "PUBLICADO" },
      { instagramStatus: "PUBLICADO", instagramUrl: "" },
    ]) {
      const r = produtoSchema.safeParse({ ...produtoValido, ...extra });
      expect({ extra, sucesso: r.success }).toEqual({ extra, sucesso: true });
    }
    expect(
      produtoSchema.safeParse({ ...produtoValido, instagramUrl: "  https://instagram.com/p/X/ " })
        .data?.instagramUrl,
    ).toBe("https://instagram.com/p/X/");
  });

  it("recusa protocolos perigosos/não http(s), texto solto e link sem domínio, com a mensagem do backend", () => {
    for (const instagramUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///C:/x",
      "ftp://instagram.com/p/x",
      "instagram.com/p/x",
      "//instagram.com/p/x",
      "https:instagram.com/p/x",
      "https://localhost/p/x",
      "https://insta gram.com/p",
      "não é link",
    ]) {
      expect({
        instagramUrl,
        erros: mensagens(produtoSchema.safeParse({ ...produtoValido, instagramUrl })),
      }).toEqual({
        instagramUrl,
        erros: { instagramUrl: "Informe um link válido começando com http:// ou https://." },
      });
    }
    expect(
      mensagens(
        produtoSchema.safeParse({
          ...produtoValido,
          instagramUrl: `https://instagram.com/${"a".repeat(500)}`,
        }),
      ),
    ).toMatchObject({ instagramUrl: "Máximo de 500 caracteres." });
  });

  it("status: só PUBLICADO ou NAO_PUBLICADO", () => {
    for (const instagramStatus of ["publicado", "AGENDADO", "", null, undefined]) {
      expect(mensagens(produtoSchema.safeParse({ ...produtoValido, instagramStatus }))).toEqual({
        instagramStatus: "Status de publicação inválido.",
      });
    }
  });
});

describe("tamanho / entrada / movimentação (zod 4)", () => {
  it("tamanho: inteiro >= 0, mensagens próprias", () => {
    expect(tamanhoSchema.safeParse({ tamanho: "M", quantidade: "3" }).data).toEqual({
      tamanho: "M",
      quantidade: 3,
    });
    expect(mensagens(tamanhoSchema.safeParse({ tamanho: "M", quantidade: "1.5" }))).toEqual({
      quantidade: "Use números inteiros.",
    });
    expect(mensagens(tamanhoSchema.safeParse({ tamanho: "M", quantidade: -1 }))).toEqual({
      quantidade: "Quantidade deve ser maior ou igual a zero.",
    });
    expect(mensagens(tamanhoSchema.safeParse({ tamanho: "", quantidade: "x" }))).toEqual({
      tamanho: "Tamanho é obrigatório.",
      quantidade: "Informe um valor.",
    });
  });

  it("entrada: positivo; movimentação herda e limita o motivo", () => {
    expect(mensagens(entradaSchema.safeParse({ tamanhoId: "t1", quantidade: 0 }))).toEqual({
      quantidade: "Quantidade deve ser maior que zero.",
    });
    expect(mensagens(entradaSchema.safeParse({ tamanhoId: "", quantidade: 2 }))).toEqual({
      tamanhoId: "Selecione o tamanho.",
    });
    expect(
      movimentacaoSchema.safeParse({ tamanhoId: "t1", quantidade: "2", motivo: " Avaria " }).data,
    ).toEqual({
      tamanhoId: "t1",
      quantidade: 2,
      motivo: "Avaria",
    });
    expect(
      mensagens(
        movimentacaoSchema.safeParse({ tamanhoId: "t1", quantidade: 1, motivo: "x".repeat(201) }),
      ),
    ).toEqual({
      motivo: "Máximo de 200 caracteres.",
    });
  });

  it("promoção: maior que zero e menor que o preço de venda", () => {
    const schema = criarPromocaoSchema(100);
    expect(schema.safeParse({ precoPromocional: "79.9" }).data).toEqual({ precoPromocional: 79.9 });
    expect(mensagens(schema.safeParse({ precoPromocional: 100 }))).toEqual({
      precoPromocional: "Preço promocional deve ser menor que o preço de venda.",
    });
    expect(mensagens(schema.safeParse({ precoPromocional: "abc" }))).toEqual({
      precoPromocional: "Informe um valor.",
    });
  });
});
