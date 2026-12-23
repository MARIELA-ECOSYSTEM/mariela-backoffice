/**
 * Fase 8.3.1 — fixtures da Mock API independentes da ORDEM dos arquivos de teste.
 *
 * O `bun test` roda todos os arquivos no MESMO processo: o banco da Mock API (`db`, de `@/services/mock/db`) é um só
 * para a suíte inteira. A ordem dos arquivos muda entre sistemas (no Windows o Bun os ordena pelo nome; no runner Linux
 * do GitHub Actions, não). Na execução #53, `integracao-fase-8-3.test.ts` rodou ANTES dos testes de mídia e deixou no
 * início de `db.produtos` produtos recém-cadastrados — sem variantes, como no backend real (`POST /produtos` cria o
 * produto com `variantes: []`). Os testes de mídia pegavam "o primeiro produto" (`db.produtos[0]`) e receberam um
 * produto sem variantes: 37 falhas `undefined is not an object (evaluating 'produto.variantes[0].id')`.
 *
 * Duas regras, as duas necessárias:
 * - `produtoDoSeed(id)`: a fixture é escolhida pela IDENTIDADE (id fixo do seed), nunca pela posição, e a estrutura
 *   exigida é conferida na hora — uma fixture inválida falha com a causa, não com um `TypeError` adiante;
 * - `isolarMockDb()`: o arquivo que altera o banco devolve-o, ao terminar, exatamente como o encontrou.
 */
import { afterAll, beforeAll } from "bun:test";
import { db, type MockDatabase } from "@/services/mock/db";
import { capturarAquisicoesMock, restaurarAquisicoesMock } from "@/services/mock/aquisicoes.mock";
import type { Produto } from "@/types/produto";

/** Copia profunda do estado atual do banco da Mock API. */
export function capturarMockDb(): MockDatabase {
  return structuredClone(db);
}

/** Devolve o banco da Mock API ao estado capturado (cada coleção volta a ser uma cópia da captura). */
export function restaurarMockDb(captura: MockDatabase): void {
  Object.assign(db, structuredClone(captura));
}

/**
 * Registra, no arquivo de teste que a chama (no nível superior), a captura do banco antes do primeiro teste e a
 * restauração depois do último: o que o arquivo cadastra, exclui ou movimenta não chega aos arquivos seguintes.
 */
export function isolarMockDb(): void {
  let captura: MockDatabase | null = null;
  // Aquisições — o estado das aquisições do mock vive no módulo (fora do `db`): capturado e restaurado junto.
  let capturaAquisicoes: ReturnType<typeof capturarAquisicoesMock> | null = null;
  beforeAll(() => {
    captura = capturarMockDb();
    capturaAquisicoes = capturarAquisicoesMock();
  });
  afterAll(() => {
    if (captura) restaurarMockDb(captura);
    if (capturaAquisicoes) restaurarAquisicoesMock(capturaAquisicoes);
  });
}

/**
 * Produto do seed da Mock API pelo id fixo (`prd_001`, `prd_002`…), com o mínimo de variantes que o teste usa. A
 * referência devolvida é a do próprio banco (os testes de mídia alteram a galeria dela e a reiniciam no `beforeEach`).
 */
export function produtoDoSeed(id: string, minimoDeVariantes = 1): Produto {
  const produto = db.produtos.find((p) => p.id === id);
  if (!produto) {
    throw new Error(`Fixture inválida: o produto "${id}" do seed da Mock API não está no banco.`);
  }
  if (!Array.isArray(produto.variantes) || produto.variantes.length < minimoDeVariantes) {
    throw new Error(
      `Fixture inválida: o produto "${id}" tem ${produto.variantes?.length ?? 0} variante(s); o teste exige ${minimoDeVariantes}.`,
    );
  }
  return produto;
}
