/**
 * Fase 8.5 (B-12) — configuração de produção da CSP do release (`scripts/release/csp-producao.mjs`): só a origem
 * EXATA do bucket do R2 entra no `connect-src`; a CSP versionada não tem R2, curinga nem esquema genérico.
 * Origens FICTÍCIAS no formato exato (a real vem de secret e nunca é usada em teste).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dir, "..", "..");
const { ARQUIVO_CSP_PRODUCAO, overlayCspProducao } = await import(
  path.join(RAIZ, "scripts", "release", "csp-producao.mjs")
);

const TEXTO_CONF = readFileSync(path.join(RAIZ, "src-tauri", "tauri.conf.json"), "utf8");
const CSP = JSON.parse(TEXTO_CONF).app.security.csp as Record<string, string>;
const R2 = "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";

describe("CSP versionada do Backoffice (B-12)", () => {
  test("sem curinga, sem esquema genérico e sem nenhuma origem do R2", () => {
    for (const [diretiva, valor] of Object.entries(CSP)) {
      for (const fonte of valor.split(/\s+/)) {
        expect(fonte.includes("*"), `${diretiva}: ${fonte}`).toBe(false);
        expect(
          ["https:", "http:", "data:", "ws:", "wss:"].includes(fonte),
          `${diretiva}: ${fonte}`,
        ).toBe(false);
      }
    }
    expect(TEXTO_CONF).not.toContain("r2.cloudflarestorage.com");
  });

  test("img-src e media-src: só o próprio app, o domínio público de mídia e blob: (pré-visualização)", () => {
    expect(CSP["img-src"]).toBe("'self' https://media.mariela.app blob:");
    expect(CSP["media-src"]).toBe("'self' https://media.mariela.app blob:");
  });
});

describe("configuração de produção do release (B-12)", () => {
  test("acrescenta SOMENTE a origem exata do bucket ao connect-src versionado", () => {
    const { problemas, conteudo } = overlayCspProducao(TEXTO_CONF, R2);
    expect(problemas).toEqual([]);
    expect(JSON.parse(conteudo)).toEqual({
      app: { security: { csp: { "connect-src": `${CSP["connect-src"]} ${R2}` } } },
    });
    expect(ARQUIVO_CSP_PRODUCAO.replace(/\\/g, "/")).toBe("src-tauri/tauri.csp-producao.json");
  });

  test("recusa origem ausente, com curinga, sem bucket, com caminho, porta, barra final ou sem TLS", () => {
    for (const invalida of [
      undefined,
      "",
      "https://*.r2.cloudflarestorage.com",
      "https://*.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
      "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
      `${R2}/`,
      `${R2}/bucket`,
      `${R2}:443`,
      R2.replace("https://", "http://"),
      "https://mariela-midia.0123456789ABCDEF0123456789ABCDEF.r2.cloudflarestorage.com",
      "https://media.mariela.app",
    ]) {
      const r = overlayCspProducao(TEXTO_CONF, invalida);
      expect(r.conteudo, String(invalida)).toBeNull();
      expect(r.problemas.length, String(invalida)).toBeGreaterThan(0);
    }
  });

  test("recusa CSP versionada sem connect-src ou já com curinga/R2", () => {
    for (const connect of [
      undefined,
      "'self' https://*.r2.cloudflarestorage.com",
      `'self' ${R2}`,
    ]) {
      const conf = JSON.stringify({ app: { security: { csp: { "connect-src": connect } } } });
      expect(overlayCspProducao(conf, R2).conteudo).toBeNull();
    }
  });

  test("as mensagens de problema nunca contêm a origem informada", () => {
    const secreta =
      "https://bucket-secreto.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/x";
    const { problemas } = overlayCspProducao(TEXTO_CONF, secreta);
    expect(problemas.join(" ")).not.toContain("bucket-secreto");
  });
});
