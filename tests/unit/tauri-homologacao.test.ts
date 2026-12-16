/**
 * Fase 7.6.1 — script do build de HOMOLOGAÇÃO desktop (`scripts/tauri-homologacao.mjs`) e configuração correspondente.
 * Executar com: `bun test tests/unit`
 *
 * Inclui execuções REAIS do script em diretórios temporários (todas terminam na recusa, antes de chamar o Tauri CLI).
 * Os arquivos `.env*` desses diretórios são criados VAZIOS pelo próprio teste; nenhum `.env` do projeto é lido.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dir, "..", "..");
const SCRIPT = path.join(RAIZ, "scripts", "tauri-homologacao.mjs");
const h = await import(SCRIPT);

const VERSIONADA = readFileSync(path.join(RAIZ, h.CONFIG_HOMOLOGACAO), "utf8");
const OFICIAL = JSON.parse(readFileSync(path.join(RAIZ, "src-tauri", "tauri.conf.json"), "utf8"));

describe("configuração versionada de homologação", () => {
  test("identidade própria, sem instalador, título identificável", () => {
    const c = JSON.parse(VERSIONADA);
    expect(c.identifier).toBe("com.mariela.backoffice.homologacao");
    expect(c.identifier).not.toBe(OFICIAL.identifier);
    expect(c.bundle).toEqual({ active: false });
    expect(c.app.windows[0].title.startsWith("[HOMOLOGAÇÃO]")).toBe(true);
    expect(c.app.windows[0].dataDirectory).toBeUndefined();
    expect(c.app.appDirectoriesOverride).toBeUndefined();
  });

  test("connect-src versionado: só o app, o IPC e o Backend local — sem R2 genérico, produção nem GitHub", () => {
    const fontes: string[] = JSON.parse(VERSIONADA).app.security.csp["connect-src"].split(/\s+/);
    expect(fontes).toEqual(["'self'", "ipc:", "http://ipc.localhost", "http://127.0.0.1:3076"]);
    expect(VERSIONADA).not.toContain(h.API_PRODUCAO);
    expect(VERSIONADA).not.toContain("api.github.com");
    expect(VERSIONADA).not.toContain("r2.cloudflarestorage.com");
  });

  test("a configuração oficial continua apontando só para a produção", () => {
    expect(OFICIAL.identifier).toBe("com.mariela.backoffice");
    expect(OFICIAL.app.security.csp["connect-src"]).toContain(h.API_PRODUCAO);
    expect(OFICIAL.app.security.csp["connect-src"]).not.toContain("127.0.0.1");
    expect(OFICIAL.bundle.active).toBe(true);
  });
});

describe("porta", () => {
  test("padrão 3076; aceita --porta=N e --porta N", () => {
    expect(h.lerPorta([])).toBe(3076);
    expect(h.lerPorta(["--porta=3080"])).toBe(3080);
    expect(h.lerPorta(["--porta", "40000"])).toBe(40000);
  });

  test("recusa portas inválidas, a 27017 e argumentos extras", () => {
    for (const args of [
      ["--porta=80"],
      ["--porta=27017"],
      ["--porta=65536"],
      ["--porta=30a0"],
      ["--porta="],
      ["--release"],
      ["--porta=3080", "--release"],
      ["--porta"],
    ]) {
      expect(() => h.lerPorta(args)).toThrow();
    }
  });

  test("a porta escolhida substitui a versionada no connect-src (uma só origem local)", () => {
    const c = h.configuracaoComPorta(VERSIONADA, 3080);
    const fontes: string[] = c.app.security.csp["connect-src"].split(" ");
    expect(fontes).toContain("http://127.0.0.1:3080");
    expect(fontes).not.toContain("http://127.0.0.1:3076");
    expect(fontes.filter((f) => f.startsWith("http://127.0.0.1:"))).toHaveLength(1);
    expect(c.identifier).toBe("com.mariela.backoffice.homologacao");
  });

  test("Fase 7.6.2 — --r2-origem: só a origem EXATA do bucket entra no connect-src (nunca curinga)", () => {
    const R2 = "https://mariela-midia.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
    expect(h.lerArgumentos([])).toEqual({ porta: 3076, origemR2: null });
    expect(h.lerArgumentos([`--r2-origem=${R2}`])).toEqual({ porta: 3076, origemR2: R2 });
    expect(h.lerArgumentos(["--porta", "3080", "--r2-origem", R2])).toEqual({
      porta: 3080,
      origemR2: R2,
    });
    const fontes: string[] = h
      .configuracaoComPorta(VERSIONADA, 3076, R2)
      .app.security.csp["connect-src"].split(" ");
    expect(fontes).toEqual(["'self'", "ipc:", "http://ipc.localhost", "http://127.0.0.1:3076", R2]);
    expect(h.configuracaoComPorta(VERSIONADA, 3076).app.security.csp["connect-src"]).not.toContain(
      "r2.",
    );
    for (const invalida of [
      "https://*.r2.cloudflarestorage.com",
      "https://*.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
      "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
      `${R2}/`,
      `${R2}/bucket`,
      `${R2}:443`,
      R2.replace("https", "http"),
      R2.replace("mariela-midia", "Mariela"),
      R2.replace("0123456789abcdef0123456789abcdef", "0123456789abcdef"),
      "https://mariela-backend.onrender.com",
    ]) {
      expect(() => h.lerArgumentos([`--r2-origem=${invalida}`])).toThrow();
    }
    expect(() => h.lerArgumentos([`--r2-origem=${R2}`, `--r2-origem=${R2}`])).toThrow();
    expect(() => h.lerArgumentos(["--r2-origem"])).toThrow();
    expect(() => h.lerArgumentos(["--release"])).toThrow();
  });

  test("configuração versionada com R2 embutido é recusada (a origem só entra pelo argumento)", () => {
    const c = JSON.parse(VERSIONADA);
    c.app.security.csp["connect-src"] += " https://*.r2.cloudflarestorage.com";
    expect(() => h.configuracaoComPorta(JSON.stringify(c), 3076)).toThrow();
  });

  test("configuração sem a origem versionada é recusada", () => {
    const c = JSON.parse(VERSIONADA);
    c.app.security.csp["connect-src"] = "'self' ipc:";
    expect(() => h.configuracaoComPorta(JSON.stringify(c), 3076)).toThrow();
  });
});

describe("ambiente do processo de build", () => {
  test("descarta VITE_* e TAURI_CONFIG herdados; API real local e faixa de homologação", () => {
    const env = h.ambienteDoProcesso(
      {
        PATH: "x",
        VITE_API_URL: `https://${h.API_PRODUCAO}/api/v1`,
        vite_use_mock_api: "true",
        VITE_MOCK_SENHA: "y",
        TAURI_CONFIG: "{}",
      },
      3076,
    );
    expect(env).toEqual({
      PATH: "x",
      VITE_USE_MOCK_API: "false",
      VITE_API_URL: "http://127.0.0.1:3076/api/v1",
      VITE_AMBIENTE_HOMOLOGACAO: "Backend local 127.0.0.1:3076",
    });
  });

  test("argumentos: build release sem instalador, com a configuração e a feature de homologação", () => {
    const args = h.argumentosTauri("C:/tmp/x.json");
    expect(args).toEqual([
      "run",
      "tauri",
      "build",
      "--no-bundle",
      "--config",
      "C:/tmp/x.json",
      "--features",
      "ambiente-homologacao",
    ]);
    expect(args).not.toContain("dev");
    expect(args).not.toContain("--debug");
  });

  test("conferência do frontend: exige a URL local e recusa qualquer menção à produção", () => {
    expect(h.conferirFrontend(['x="http://127.0.0.1:3076/api/v1"'], 3076)).toEqual([]);
    expect(h.conferirFrontend(["nada"], 3076)).toHaveLength(1);
    expect(
      h.conferirFrontend(
        ['a="http://127.0.0.1:3076/api/v1"', `b="https://${h.API_PRODUCAO}"`],
        3076,
      ),
    ).toHaveLength(1);
  });
});

describe("execução real do script (só caminhos de recusa)", () => {
  function executar(cwd: string, args: string[] = []) {
    return spawnSync(process.execPath, ["--no-env-file", SCRIPT, ...args], {
      cwd,
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "" },
    });
  }

  test("recusa diretório com .env (sem ler o conteúdo) e diretório que não é o projeto", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "homologacao-teste-"));
    try {
      const semProjeto = executar(dir);
      expect(semProjeto.status).toBe(1);
      expect(semProjeto.stderr).toContain("RECUSADO");

      writeFileSync(path.join(dir, "package.json"), "{}");
      mkdirSync(path.join(dir, "src-tauri"));
      writeFileSync(path.join(dir, h.CONFIG_HOMOLOGACAO), VERSIONADA);
      writeFileSync(path.join(dir, ".env.local"), "");
      const comEnv = executar(dir);
      expect(comEnv.status).toBe(1);
      expect(comEnv.stderr).toContain(".env.local");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("recusa argumentos inválidos antes de qualquer outra coisa", () => {
    const r = executar(RAIZ, ["--release"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("RECUSADO");
  });
});
