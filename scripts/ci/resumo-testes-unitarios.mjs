/**
 * Etapa 5.9.2 — resumo dos testes unitários (`bun test tests/unit`) no Job Summary do GitHub Actions, no lugar do
 * "Vitest Test Report" que o PDV ganha de graça (o Bun não gera resumo nem relatório JSON; só JUnit XML).
 *
 *   node scripts/ci/resumo-testes-unitarios.mjs <relatorio.xml> [pasta-dos-testes]
 *
 * Entradas:
 *   - o JUnit XML gerado por `bun test --reporter=junit --reporter-outfile=<relatorio.xml>`;
 *   - a pasta dos testes (padrão `tests/unit`), para listar os arquivos ESPERADOS. O JUnit do Bun OMITE por completo um
 *     arquivo que quebra ao carregar (e mantém `failures="0"`): esses arquivos aparecem aqui como "sem resultado" e
 *     contam como falha — nunca como aprovados;
 *   - `RESULTADO_TESTES` (env): `steps.<id>.outcome` da etapa de testes (`success`/`failure`). Se a etapa falhou e o
 *     XML não explica a falha (ex.: erro não tratado entre testes), o resumo diz isso em vez de mostrar tudo verde.
 *
 * Saída: Markdown anexado a `$GITHUB_STEP_SUMMARY` (ou impresso, fora do Actions). Este script NÃO decide o resultado
 * do job — a etapa de testes já falha sozinha. Sai com código 1 apenas se a etapa de testes "passou" mas o relatório
 * aponta falha, arquivo sem resultado ou ausência do XML (inconsistência que não pode virar verde), ou em erro interno.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** Mesmos padrões de nome que o `bun test` reconhece como arquivo de teste. */
const ARQUIVO_DE_TESTE = /[._](test|spec)\.[cm]?[jt]sx?$/;

const ENTIDADES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** Decodifica as entidades XML de um valor de atributo/texto. */
export function decodificarXml(texto) {
  return String(texto ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (inteira, e) => {
    if (e[0] === "#") {
      const codigo =
        e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : inteira;
    }
    return ENTIDADES[e] ?? inteira;
  });
}

function atributos(abertura) {
  const saida = {};
  for (const m of abertura.matchAll(/([\w:-]+)="([^"]*)"/g)) saida[m[1]] = decodificarXml(m[2]);
  return saida;
}

/** Caminho com `/`, sem `./` inicial — o Bun grava `\` no Windows e `/` no Linux. */
export function normalizarCaminho(arquivo) {
  return String(arquivo ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
}

/**
 * Lê o JUnit XML do Bun. Devolve `{ duracao, testes }`, com um item por `<testcase>`:
 * `{ arquivo, grupo, nome, situacao: "passou"|"falhou"|"pulado"|"pendente", mensagem }`.
 * Lança erro se o conteúdo não tiver a raiz `<testsuites>` (XML truncado ou de outro formato).
 */
export function lerRelatorioJunit(xml) {
  const raiz = /<testsuites\b([^>]*)>/.exec(xml);
  if (!raiz)
    throw new Error(
      "o relatório não contém <testsuites> (XML ausente, truncado ou de outro formato)",
    );
  const duracao = Number.parseFloat(atributos(raiz[1]).time);
  const testes = [];
  const caso = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const m of xml.matchAll(caso)) {
    const a = atributos(m[1]);
    const corpo = m[3] ?? "";
    let situacao = "passou";
    let mensagem = "";
    const falha = /<(failure|error)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/.exec(corpo);
    const pulo = /<skipped\b([^>]*?)\/?>/.exec(corpo);
    if (falha) {
      situacao = "falhou";
      const af = atributos(falha[2]);
      mensagem = decodificarXml(falha[4] ?? "").trim() || af.message || af.type || "";
    } else if (pulo) {
      situacao = atributos(pulo[1]).message === "TODO" ? "pendente" : "pulado";
    }
    testes.push({
      arquivo: normalizarCaminho(a.file),
      grupo: a.classname ?? "",
      nome: a.name ?? "",
      situacao,
      mensagem,
    });
  }
  return { duracao: Number.isFinite(duracao) ? duracao : null, testes };
}

/** Arquivos de teste esperados sob `pasta` (recursivo), relativos a `raiz`, com `/`. */
export function listarArquivosDeTeste(pasta, raiz = process.cwd()) {
  const encontrados = [];
  const visitar = (dir) => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (item.name !== "node_modules") visitar(completo);
      } else if (ARQUIVO_DE_TESTE.test(item.name)) {
        encontrados.push(normalizarCaminho(path.relative(raiz, completo)));
      }
    }
  };
  visitar(path.resolve(raiz, pasta));
  return encontrados.sort();
}

/**
 * Consolida relatório + arquivos esperados + resultado da etapa.
 * `relatorio`: saída de `lerRelatorioJunit`, ou `null` se o XML não existe/não pôde ser lido (`erroDoRelatorio`).
 */
export function consolidar({ relatorio, erroDoRelatorio = null, esperados, resultadoDaEtapa }) {
  const testes = relatorio?.testes ?? [];
  const conta = (s) => testes.filter((t) => t.situacao === s).length;
  const porArquivo = new Map();
  for (const t of testes) {
    const lista = porArquivo.get(t.arquivo) ?? [];
    lista.push(t);
    porArquivo.set(t.arquivo, lista);
  }
  const arquivos = { passaram: 0, falharam: 0, semTestesExecutados: 0 };
  for (const lista of porArquivo.values()) {
    if (lista.some((t) => t.situacao === "falhou")) arquivos.falharam += 1;
    else if (lista.some((t) => t.situacao === "passou")) arquivos.passaram += 1;
    else arquivos.semTestesExecutados += 1;
  }
  const semResultado = relatorio ? esperados.filter((a) => !porArquivo.has(a)) : [...esperados];
  const falhas = testes.filter((t) => t.situacao === "falhou");
  const etapaFalhou = resultadoDaEtapa !== "success";
  const relatorioLimpo = relatorio !== null && falhas.length === 0 && semResultado.length === 0;
  return {
    resultadoDaEtapa: resultadoDaEtapa ?? "desconhecido",
    relatorioDisponivel: relatorio !== null,
    erroDoRelatorio,
    duracao: relatorio?.duracao ?? null,
    testes: {
      total: testes.length,
      passaram: conta("passou"),
      falharam: conta("falhou"),
      pulados: conta("pulado"),
      pendentes: conta("pendente"),
    },
    arquivos: {
      ...arquivos,
      semResultado: semResultado.length,
      total: porArquivo.size + semResultado.length,
    },
    falhas,
    semResultado,
    // Etapa com erro sem nada no XML que o explique: erro fora de um teste (ex.: "Unhandled error between tests").
    falhaSemRegistro: etapaFalhou && relatorioLimpo,
    aprovado: !etapaFalhou && relatorioLimpo,
    // A etapa "passou" mas o relatório discorda — não pode virar verde.
    inconsistente: !etapaFalhou && !relatorioLimpo,
  };
}

function escaparMd(texto) {
  return String(texto).replace(/([\\`*_[\]<>|])/g, "\\$1");
}

/** Dentro de `<summary>` (HTML) o Markdown não é interpretado: escapa como HTML. */
function escaparHtml(texto) {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function blocoDeCodigo(texto) {
  const maiorSequencia = Math.max(2, ...(String(texto).match(/`+/g) ?? []).map((s) => s.length));
  const cerca = "`".repeat(maiorSequencia + 1);
  return `${cerca}text\n${texto}\n${cerca}`;
}

const LIMITE_DE_FALHAS = 50;
const LIMITE_DA_MENSAGEM = 4000;

/** Markdown do resumo. */
export function gerarMarkdown(r) {
  const linhas = ["## Testes unitários (`bun test tests/unit`)", ""];
  linhas.push(
    r.aprovado
      ? "✅ **Aprovado** — todos os arquivos de teste esperados foram executados e nenhum teste falhou."
      : "❌ **Reprovado**",
  );
  linhas.push("");
  if (!r.relatorioDisponivel) {
    linhas.push(
      `⚠️ **Relatório JUnit não gerado ou ilegível** (${escaparMd(r.erroDoRelatorio ?? "motivo desconhecido")}). ` +
        "Nenhum número de teste é publicado; consulte o log da etapa de testes.",
      "",
    );
  } else {
    const partes = (pares) =>
      pares
        .filter(([n, , sempre]) => sempre || n > 0)
        .map(([n, rotulo]) => `${n} ${rotulo}`)
        .join(" · ");
    linhas.push("| | Resultado |", "| --- | --- |");
    linhas.push(
      `| **Arquivos de teste** | ${partes([
        [r.arquivos.passaram, "passaram", true],
        [r.arquivos.falharam, "falharam"],
        [r.arquivos.semResultado, "sem resultado"],
        [r.arquivos.semTestesExecutados, "só com testes pulados/pendentes"],
      ])} (${r.arquivos.total}) |`,
    );
    linhas.push(
      `| **Testes** | ${partes([
        [r.testes.passaram, "passaram", true],
        [r.testes.falharam, "falharam"],
        [r.testes.pulados, "pulados"],
        [r.testes.pendentes, "pendentes (todo)"],
      ])} (${r.testes.total}) |`,
    );
    if (r.duracao !== null) {
      linhas.push(
        `| **Duração** | ${r.duracao.toFixed(2)} s (tempo de execução registrado pelo Bun no relatório) |`,
      );
    }
    linhas.push(`| **Etapa de testes** | \`${escaparMd(r.resultadoDaEtapa)}\` |`, "");
  }
  if (r.semResultado.length > 0 && r.relatorioDisponivel) {
    linhas.push(
      `### ⚠️ Arquivos sem resultado no relatório (${r.semResultado.length})`,
      "",
      "Arquivos de teste presentes no repositório que não aparecem no relatório — em geral, erro ao carregar o arquivo " +
        "(o Bun os omite do JUnit). **Contam como falha**; os testes deles não entram nos números acima.",
      "",
      ...r.semResultado.map((a) => `- \`${a}\``),
      "",
    );
  }
  if (r.falhas.length > 0) {
    linhas.push(`### ❌ Testes que falharam (${r.falhas.length})`, "");
    for (const f of r.falhas.slice(0, LIMITE_DE_FALHAS)) {
      const titulo = [f.grupo, f.nome].filter(Boolean).map(escaparHtml).join(" › ");
      const mensagem =
        f.mensagem.length > LIMITE_DA_MENSAGEM
          ? `${f.mensagem.slice(0, LIMITE_DA_MENSAGEM)}\n…`
          : f.mensagem;
      linhas.push(
        "<details>",
        `<summary><code>${escaparHtml(f.arquivo)}</code> — ${titulo}</summary>`,
        "",
        blocoDeCodigo(mensagem || "(sem mensagem no relatório)"),
        "",
        "</details>",
        "",
      );
    }
    if (r.falhas.length > LIMITE_DE_FALHAS) {
      linhas.push(
        `… e mais ${r.falhas.length - LIMITE_DE_FALHAS} falha(s): consulte o log da etapa de testes.`,
        "",
      );
    }
  }
  if (r.falhaSemRegistro) {
    linhas.push(
      "### ⚠️ Falha fora dos testes",
      "",
      "A etapa de testes terminou com erro, mas o relatório JUnit não registra nenhuma falha nem arquivo ausente — " +
        'provável erro não tratado entre testes ("Unhandled error between tests") ou falha de um hook. ' +
        "Consulte o log da etapa de testes.",
      "",
    );
  }
  if (r.inconsistente) {
    linhas.push(
      "### ⚠️ Inconsistência",
      "",
      "A etapa de testes terminou sem erro, mas o relatório aponta falha, arquivo sem resultado ou não foi gerado. " +
        "O resumo não é considerado aprovado.",
      "",
    );
  }
  return `${linhas.join("\n")}\n`;
}

function main() {
  const [xmlArg, pasta = "tests/unit"] = process.argv.slice(2);
  if (!xmlArg) {
    console.log(
      "::error::Uso: node scripts/ci/resumo-testes-unitarios.mjs <relatorio.xml> [pasta-dos-testes]",
    );
    process.exit(1);
  }
  let relatorio = null;
  let erroDoRelatorio = null;
  if (!existsSync(xmlArg)) {
    erroDoRelatorio = "arquivo não encontrado";
  } else {
    try {
      relatorio = lerRelatorioJunit(readFileSync(xmlArg, "utf8"));
    } catch (erro) {
      erroDoRelatorio = erro instanceof Error ? erro.message : String(erro);
    }
  }
  const resultado = consolidar({
    relatorio,
    erroDoRelatorio,
    esperados: listarArquivosDeTeste(pasta),
    resultadoDaEtapa: process.env.RESULTADO_TESTES,
  });
  const markdown = gerarMarkdown(resultado);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  for (const a of resultado.semResultado) {
    if (resultado.relatorioDisponivel)
      console.log(`::error file=${a}::Arquivo de teste sem resultado no relatório.`);
  }
  if (resultado.inconsistente) {
    console.log(
      "::error::A etapa de testes passou, mas o relatório não confirma o resultado (ver o resumo).",
    );
    process.exit(1);
  }
}

const executadoDiretamente =
  import.meta.main ??
  (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (executadoDiretamente) main();
