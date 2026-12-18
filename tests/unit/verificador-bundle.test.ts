/**
 * Fase 8.6 (lacuna da auditoria 8.5.1) — CONTROLE NEGATIVO do verificador de bundle (`scripts/ci/verificar-bundle-sem-mock.mjs`,
 * Fase 8.5, E-02): no CI ele só roda sobre o bundle de produção, onde deve passar; aqui se prova que ele REPROVA um
 * bundle com dado fictício (nome exclusivo do mock ou foto fictícia), pasta vazia ou inexistente — e aprova um limpo.
 * O verificador roda como no CI (processo separado, a partir da raiz do repositório); os "bundles" são pastas
 * temporárias sintéticas, apagadas no fim.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  FOTOS_FICTICIAS,
  exclusivosDoMock,
  nomesDosDados,
} from "../../scripts/ci/verificar-bundle-sem-mock.mjs";

const RAIZ = path.resolve(import.meta.dir, "../..");
const SCRIPT = path.join(RAIZ, "scripts/ci/verificar-bundle-sem-mock.mjs");
const temporarias: string[] = [];

function arquivos(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? arquivos(path.join(pasta, e.name)) : [path.join(pasta, e.name)],
  );
}
const fonte = (a: string) => /\.(ts|tsx)$/.test(a) && !/\.test\.tsx?$/.test(a);

/** Um marcador real: o primeiro nome exclusivo dos dados fictícios, calculado como o verificador calcula. */
function umNomeDoMock(): string {
  const mock = path.join(RAIZ, "src/services/mock");
  const doMock = arquivos(mock).filter(fonte);
  const fora = arquivos(path.join(RAIZ, "src"))
    .filter(fonte)
    .filter((a) => !a.startsWith(mock + path.sep));
  const nomes = exclusivosDoMock(
    nomesDosDados(doMock.map((a) => readFileSync(a, "utf8"))),
    fora.map((a) => readFileSync(a, "utf8")),
  ) as string[];
  expect(nomes.length).toBeGreaterThan(0);
  return nomes[0]!;
}

function bundle(arquivosDoBundle: Record<string, string>): string {
  const pasta = mkdtempSync(path.join(tmpdir(), "mariela-bundle-"));
  temporarias.push(pasta);
  for (const [nome, conteudo] of Object.entries(arquivosDoBundle)) {
    mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    writeFileSync(path.join(pasta, nome), conteudo);
  }
  return pasta;
}

function verificar(pasta: string) {
  const r = Bun.spawnSync([process.execPath, SCRIPT, pasta], { cwd: RAIZ });
  return { codigo: r.exitCode, saida: r.stdout.toString() + r.stderr.toString() };
}

afterAll(() => {
  for (const p of temporarias) rmSync(p, { recursive: true, force: true });
});

describe("verificador de bundle sem mock — controles", () => {
  const LIMPO = {
    "index.html": "<!doctype html><title>MARIELA</title>",
    "assets/app-1a2b3c.js": 'console.log("MARIELA Backoffice");',
  };

  test("bundle limpo: aprovado (controle positivo)", () => {
    const r = verificar(bundle(LIMPO));
    expect(r.codigo).toBe(0);
    expect(r.saida).toContain("Bundle sem mock");
  });

  test("bundle com um nome exclusivo dos dados fictícios: REPROVADO", () => {
    const nome = umNomeDoMock();
    const r = verificar(
      bundle({ ...LIMPO, "assets/mock-9z8y7x.js": `const p={nome:${JSON.stringify(nome)}};` }),
    );
    expect(r.codigo).toBe(1);
    expect(r.saida).toContain("::error::Dado fictício no bundle de produção");
  });

  test("bundle com uma foto fictícia (arquivo emitido pelo Vite): REPROVADO", () => {
    const foto = path.parse(readdirSync(path.join(RAIZ, FOTOS_FICTICIAS))[0]!).name;
    const r = verificar(bundle({ ...LIMPO, [`assets/${foto}-Ab12Cd.jpg`]: "jpeg" }));
    expect(r.codigo).toBe(1);
    expect(r.saida).toContain(`foto fictícia "${foto}"`);
  });

  test("pasta inexistente ou sem arquivos de texto: REPROVADO (nunca passa em branco)", () => {
    expect(verificar(path.join(tmpdir(), "mariela-bundle-que-nao-existe-8-6")).codigo).toBe(1);
    expect(verificar(bundle({ "assets/imagem.bin": "x" })).codigo).toBe(1);
  });
});
