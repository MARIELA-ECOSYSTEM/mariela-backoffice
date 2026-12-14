/**
 * Etapa 5.9.2 — resumo dos testes unitários no Job Summary (`scripts/ci/resumo-testes-unitarios.mjs`).
 * XML sintético no formato do JUnit do Bun 1.4.2 (caminhos com `\` como no Windows e `/` como no Linux).
 * Executar com: `bun test tests/unit`
 */
import { describe, expect, test } from "bun:test";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dir, "..", "..");
const resumo = await import(path.join(RAIZ, "scripts", "ci", "resumo-testes-unitarios.mjs"));

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="5" assertions="5" failures="1" skipped="2" time="1.5">
  <testsuite name="tests\\unit\\a.test.ts" file="tests\\unit\\a.test.ts" tests="1" failures="0" skipped="0" time="0.1">
    <testcase name="ok" classname="grupo a" time="0.001" file="tests\\unit\\a.test.ts" line="3" assertions="1" />
  </testsuite>
  <testsuite name="tests/unit/b.test.ts" file="tests/unit/b.test.ts" tests="4" failures="1" skipped="2" time="0.2">
    <testsuite name="grupo b" file="tests/unit/b.test.ts" line="2" tests="4" failures="1" skipped="2" time="0">
      <testcase name="passa" classname="grupo b" time="0.001" file="tests/unit/b.test.ts" line="3" assertions="1" />
      <testcase name="falha &lt;x&gt; &amp; &quot;y&quot;" classname="grupo b" time="0.001" file="tests/unit/b.test.ts" line="4" assertions="1">
        <failure type="AssertionError" message="resumo">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1</failure>
      </testcase>
      <testcase name="pulado" classname="grupo b" time="0" file="tests/unit/b.test.ts" line="5" assertions="0">
        <skipped />
      </testcase>
      <testcase name="a fazer" classname="grupo b" time="0" file="tests/unit/b.test.ts" line="6" assertions="0">
        <skipped message="TODO" />
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>
`;

const ESPERADOS = ["tests/unit/a.test.ts", "tests/unit/b.test.ts"];

describe("lerRelatorioJunit", () => {
  test("lê cada testcase com arquivo normalizado, situação e mensagem decodificada", () => {
    const r = resumo.lerRelatorioJunit(XML);
    expect(r.duracao).toBe(1.5);
    expect(r.testes.map((t: { situacao: string }) => t.situacao)).toEqual([
      "passou",
      "passou",
      "falhou",
      "pulado",
      "pendente",
    ]);
    expect(r.testes[0].arquivo).toBe("tests/unit/a.test.ts");
    expect(r.testes[2].nome).toBe('falha <x> & "y"');
    expect(r.testes[2].mensagem).toBe(
      "AssertionError: expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1",
    );
  });

  test("XML sem <testsuites> (truncado/vazio) é erro, não relatório vazio", () => {
    expect(() => resumo.lerRelatorioJunit("")).toThrow();
    expect(() => resumo.lerRelatorioJunit('<?xml version="1.0"?>')).toThrow();
  });
});

describe("consolidar", () => {
  test("tudo verde: aprovado, com arquivos e testes contados", () => {
    const xml = XML.replace(
      /<testsuite name="tests\/unit\/b[\s\S]*?<\/testsuite>\s*<\/testsuite>/,
      "",
    );
    const r = resumo.consolidar({
      relatorio: resumo.lerRelatorioJunit(xml),
      esperados: ["tests/unit/a.test.ts"],
      resultadoDaEtapa: "success",
    });
    expect(r.aprovado).toBe(true);
    expect(r.inconsistente).toBe(false);
    expect(r.arquivos).toEqual({
      passaram: 1,
      falharam: 0,
      semTestesExecutados: 0,
      semResultado: 0,
      total: 1,
    });
    expect(r.testes).toEqual({ total: 1, passaram: 1, falharam: 0, pulados: 0, pendentes: 0 });
  });

  test("falha de teste: arquivo e teste contados como falha", () => {
    const r = resumo.consolidar({
      relatorio: resumo.lerRelatorioJunit(XML),
      esperados: ESPERADOS,
      resultadoDaEtapa: "failure",
    });
    expect(r.aprovado).toBe(false);
    expect(r.falhaSemRegistro).toBe(false);
    expect(r.arquivos).toEqual({
      passaram: 1,
      falharam: 1,
      semTestesExecutados: 0,
      semResultado: 0,
      total: 2,
    });
    expect(r.testes).toEqual({ total: 5, passaram: 2, falharam: 1, pulados: 1, pendentes: 1 });
    expect(r.falhas).toHaveLength(1);
  });

  test("arquivo que não carregou (ausente do XML) é 'sem resultado', nunca aprovado", () => {
    const r = resumo.consolidar({
      relatorio: resumo.lerRelatorioJunit(XML),
      esperados: [...ESPERADOS, "tests/unit/quebra.test.ts"],
      resultadoDaEtapa: "failure",
    });
    expect(r.semResultado).toEqual(["tests/unit/quebra.test.ts"]);
    expect(r.arquivos.total).toBe(3);
    expect(r.arquivos.passaram).toBe(1);
    expect(r.aprovado).toBe(false);
  });

  test("etapa falhou sem nada no XML que explique: falha fora dos testes, não aprovado", () => {
    const xml = XML.replace(
      /<testsuite name="tests\/unit\/b[\s\S]*?<\/testsuite>\s*<\/testsuite>/,
      "",
    );
    const r = resumo.consolidar({
      relatorio: resumo.lerRelatorioJunit(xml),
      esperados: ["tests/unit/a.test.ts"],
      resultadoDaEtapa: "failure",
    });
    expect(r.falhaSemRegistro).toBe(true);
    expect(r.aprovado).toBe(false);
    expect(resumo.gerarMarkdown(r)).toContain("Falha fora dos testes");
  });

  test("etapa 'passou' mas o relatório discorda: inconsistente, não aprovado", () => {
    const r = resumo.consolidar({
      relatorio: resumo.lerRelatorioJunit(XML),
      esperados: ESPERADOS,
      resultadoDaEtapa: "success",
    });
    expect(r.inconsistente).toBe(true);
    expect(r.aprovado).toBe(false);
  });

  test("sem relatório: nenhum número publicado e todos os arquivos sem resultado", () => {
    const r = resumo.consolidar({
      relatorio: null,
      erroDoRelatorio: "arquivo não encontrado",
      esperados: ESPERADOS,
      resultadoDaEtapa: "failure",
    });
    expect(r.aprovado).toBe(false);
    const md = resumo.gerarMarkdown(r);
    expect(md).toContain("Relatório JUnit não gerado ou ilegível");
    expect(md).not.toContain("| **Testes** |");
  });
});

describe("gerarMarkdown", () => {
  test("mostra contagens, duração, falhas e arquivos sem resultado", () => {
    const md = resumo.gerarMarkdown(
      resumo.consolidar({
        relatorio: resumo.lerRelatorioJunit(XML),
        esperados: [...ESPERADOS, "tests/unit/quebra.test.ts"],
        resultadoDaEtapa: "failure",
      }),
    );
    expect(md).toContain("❌ **Reprovado**");
    expect(md).toContain(
      "| **Arquivos de teste** | 1 passaram · 1 falharam · 1 sem resultado (3) |",
    );
    expect(md).toContain(
      "| **Testes** | 2 passaram · 1 falharam · 1 pulados · 1 pendentes (todo) (5) |",
    );
    expect(md).toContain("| **Duração** | 1.50 s");
    expect(md).toContain("- `tests/unit/quebra.test.ts`");
    expect(md).toContain("grupo b › falha &lt;x&gt; &amp; &quot;y&quot;");
    expect(md).toContain("Expected: 2");
  });

  test("mensagem com crases não quebra o bloco de código", () => {
    const xml = XML.replace("Expected: 2", "Expected: ````x````");
    const md = resumo.gerarMarkdown(
      resumo.consolidar({
        relatorio: resumo.lerRelatorioJunit(xml),
        esperados: ESPERADOS,
        resultadoDaEtapa: "failure",
      }),
    );
    expect(md).toContain("`````text\n");
  });
});

describe("listarArquivosDeTeste", () => {
  test("encontra os arquivos de tests/unit (inclusive este) e ignora os de apoio", () => {
    const arquivos = resumo.listarArquivosDeTeste("tests/unit", RAIZ);
    expect(arquivos).toContain("tests/unit/resumo-testes-unitarios.test.ts");
    expect(arquivos).toContain("tests/unit/sessao-autenticacao.test.ts");
    expect(arquivos.some((a: string) => a.includes("/apoio/"))).toBe(false);
  });
});
