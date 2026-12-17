import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "../../src/lib/zod";

/**
 * Fase 8.2 — o zod 4 sonda `Function("")` (JIT) ao criar schemas de objeto; sob a CSP do app desktop (sem
 * `unsafe-eval`) isso vira violação de CSP. `src/lib/zod.ts` liga `jitless` e TODO schema precisa importar `z` de lá.
 * O teste de interface `tests/ui/csp.ui.mjs` verifica o efeito no bundle real; este garante a regra no código.
 */
const RAIZ_SRC = path.resolve(import.meta.dir, "../../src");

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = path.join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.(ts|tsx)$/.test(nome) ? [caminho] : [];
  });
}

describe("zod sem eval (CSP do app desktop)", () => {
  it('nenhum módulo de src importa "zod" diretamente — só src/lib/zod.ts', () => {
    const diretos = arquivos(RAIZ_SRC)
      .filter((arquivo) => !arquivo.endsWith(path.join("lib", "zod.ts")))
      .filter((arquivo) => /from\s+["']zod(\/[^"']*)?["']/.test(readFileSync(arquivo, "utf8")))
      .map((arquivo) => path.relative(RAIZ_SRC, arquivo));
    expect(diretos).toEqual([]);
  });

  it("com o z do app, criar e validar schemas de objeto não chama Function (nenhuma sonda de eval)", () => {
    const original = globalThis.Function;
    let chamadas = 0;
    const bloqueio = new Proxy(original, {
      apply() {
        chamadas += 1;
        throw new EvalError("bloqueado pelo teste (equivale à CSP sem unsafe-eval)");
      },
      construct() {
        chamadas += 1;
        throw new EvalError("bloqueado pelo teste (equivale à CSP sem unsafe-eval)");
      },
    });
    globalThis.Function = bloqueio;
    try {
      const schema = z.object({
        nome: z.string().min(1, "Obrigatório."),
        itens: z.array(z.object({ q: z.coerce.number() })),
      });
      expect(schema.safeParse({ nome: "x", itens: [{ q: "2" }] }).data).toEqual({
        nome: "x",
        itens: [{ q: 2 }],
      });
      expect(schema.safeParse({ nome: "", itens: [] }).error?.issues[0]?.message).toBe(
        "Obrigatório.",
      );
    } finally {
      globalThis.Function = original;
    }
    expect(chamadas).toBe(0);
  });
});
