/**
 * Fase 8.3.1 — regressão das 37 falhas da execução #53 do CI e isolamento de rede da suíte unitária.
 * Executar com: `bun test tests/unit`
 *
 * - A execução #53 rodou `integracao-fase-8-3.test.ts` ANTES dos testes de mídia (a ordem dos arquivos no runner Linux
 *   não é a do Windows). Os produtos cadastrados por ele (sem variantes, como no backend) ficaram no início do banco
 *   da Mock API, e os testes de mídia, que pegavam `db.produtos[0]`, receberam um produto sem variantes. Aqui o mesmo
 *   cenário é reproduzido dentro de um arquivo só, independente da ordem: as fixtures de mídia continuam corretas e o
 *   banco volta ao estado capturado.
 * - O cliente HTTP da suíte usa a API FICTÍCIA (`.invalid`), qualquer que seja o `VITE_API_URL` do processo, e toda
 *   tentativa de rede é recusada e registrada.
 * Dados sintéticos; nenhuma rede.
 */
import { describe, expect, test } from "bun:test";
import { BASE_API_TESTE, fetchBloqueado, tentativasDeRede } from "./apoio/ambiente";
import { capturarMockDb, produtoDoSeed, restaurarMockDb } from "./apoio/mock-db";
import { db } from "@/services/mock/db";
import { handleMockRequest } from "@/services/mock/mock-transport";
import { API_URL, USE_MOCK_API } from "@/services/api/client";
import type { Produto } from "@/types/produto";

const pedir = <T>(method: "GET" | "POST", path: string, body?: unknown) =>
  handleMockRequest<T>({ method, path, params: {}, body, token: "t" });

const cadastro = (nome: string) => ({
  nome,
  categoria: "Vestidos",
  precoCusto: 50,
  precoVenda: 130,
  ehNovidade: false,
});

describe("fixtures da Mock API independentes da ordem dos arquivos", () => {
  test("produtos cadastrados antes (sem variantes) não mudam o produto usado pelos testes de mídia", async () => {
    const captura = capturarMockDb();
    const idsAntes = db.produtos.map((p) => p.id);
    try {
      // O que `integracao-fase-8-3.test.ts` faz: cadastros novos entram no INÍCIO da lista, sem variantes.
      await pedir<Produto>("POST", "/produtos", cadastro("Regressão 8.3.1 A"));
      await pedir<Produto>("POST", "/produtos", {
        ...cadastro("Regressão 8.3.1 B"),
        idempotencyKey: crypto.randomUUID(),
      });
      // O contrato real continua: produto recém-cadastrado não tem variantes (era o que quebrava `variantes[0].id`).
      expect(db.produtos[0]!.nome).toBe("Regressão 8.3.1 B");
      expect(db.produtos[0]!.variantes).toEqual([]);

      // A fixture é a mesma de sempre, achada pela identidade.
      const galeria = produtoDoSeed("prd_001", 2);
      expect(galeria.id).toBe("prd_001");
      expect(galeria.variantes[0]!.id).toBe("var_1_1");
      expect(galeria.variantes[1]!.id).toBe("var_1_2");
      expect(produtoDoSeed("prd_002").variantes[0]!.id).toBe("var_2_1");
    } finally {
      restaurarMockDb(captura);
    }
    expect(db.produtos.map((p) => p.id)).toEqual(idsAntes);
    expect(db.produtos.some((p) => p.nome.startsWith("Regressão 8.3.1"))).toBe(false);
  });

  test("fixture inválida falha com a causa (produto inexistente ou sem as variantes exigidas)", () => {
    expect(() => produtoDoSeed("prd_inexistente")).toThrow(
      'Fixture inválida: o produto "prd_inexistente" do seed da Mock API não está no banco.',
    );
    const semVariantes = db.produtos.find((p) => p.variantes.length === 0);
    expect(semVariantes).toBeDefined();
    expect(() => produtoDoSeed(semVariantes!.id)).toThrow(
      `Fixture inválida: o produto "${semVariantes!.id}" tem 0 variante(s); o teste exige 1.`,
    );
    expect(() => produtoDoSeed("prd_002", 3)).toThrow("tem 2 variante(s); o teste exige 3");
  });

  test("a restauração desfaz também movimentações de estoque e não compartilha objetos com a captura", async () => {
    const captura = capturarMockDb();
    const produto = produtoDoSeed("prd_001");
    const tamanho = produto.variantes[0]!.tamanhos[0]!;
    const saldo = tamanho.quantidade;
    await pedir("POST", "/estoque/entrada", {
      produtoId: produto.id,
      varianteId: produto.variantes[0]!.id,
      tamanhoId: tamanho.id,
      quantidade: 3,
    });
    expect(produtoDoSeed("prd_001").variantes[0]!.tamanhos[0]!.quantidade).toBe(saldo + 3);
    restaurarMockDb(captura);
    expect(produtoDoSeed("prd_001").variantes[0]!.tamanhos[0]!.quantidade).toBe(saldo);
    // Alterar o banco restaurado não altera a captura (uma segunda restauração continua valendo).
    db.produtos.splice(0, 1);
    restaurarMockDb(captura);
    expect(db.produtos[0]!.id).toBe("prd_001");
  });
});

describe("isolamento de rede da suíte unitária", () => {
  test("o cliente HTTP usa a API fictícia (.invalid), nunca a URL do backend de produção", () => {
    expect(API_URL).toBe(BASE_API_TESTE);
    expect(new URL(API_URL).hostname.endsWith(".invalid")).toBe(true);
    expect(API_URL).not.toContain("onrender.com");
    expect(USE_MOCK_API).toBe(false);
  });

  test("fetch e WebSocket são recusados e cada tentativa é registrada (sem a query string)", async () => {
    expect(globalThis.fetch).toBe(fetchBloqueado);
    const erro = await fetch(
      "https://mariela-backend.onrender.com/api/v1/produtos?X-Amz-Signature=ficticia",
    ).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(erro?.message).toContain("Teste unitário tentou acessar a rede");
    expect(() => new WebSocket("wss://exemplo.invalid/socket")).toThrow(
      "Teste unitário tentou abrir um WebSocket",
    );
    // Consome o registro: sem isso, o hook global do preload reprovaria ESTE teste (é o comportamento desejado
    // para qualquer outro teste que tente acessar a rede).
    const registradas = tentativasDeRede.splice(0);
    expect(registradas).toEqual([
      "fetch https://mariela-backend.onrender.com/api/v1/produtos",
      "websocket wss://exemplo.invalid/socket",
    ]);
    expect(registradas.join(" ")).not.toContain("X-Amz-Signature");
  });
});
