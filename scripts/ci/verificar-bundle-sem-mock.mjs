/**
 * Fase 8.5 (E-02) — o bundle de PRODUÇÃO desktop (o que o Tauri empacota: `dist/client`) não pode conter a Mock API
 * (transporte, banco em memória, seeds) nem as fotos fictícias de demonstração.
 *
 *   node scripts/ci/verificar-bundle-sem-mock.mjs [pasta-do-bundle]     (padrão: dist/client)
 *
 * Marcadores:
 *   - DERIVADOS dos dados fictícios (`src/services/mock/`): todo `nome: "…"` com duas palavras ou mais e 10+
 *     caracteres que seja EXCLUSIVO do mock (não aparece em nenhum outro arquivo de `src`) — a lista acompanha os dados
 *     sem manutenção manual e nunca acusa um texto legítimo da interface;
 *   - os NOMES das fotos fictícias (`src/assets/produtos/*`): nenhum arquivo do bundle pode ter esse nome-base (o
 *     Vite os emite como `<nome>-<hash>.<ext>`) nem ser referenciado.
 * Falha (código 1) se algum marcador aparecer, se a pasta não existir ou se houver marcadores de menos (a verificação
 * nunca passa "em branco"). Só imprime os marcadores e os arquivos.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const FONTES_DE_DADOS_FICTICIOS = ["src/services/mock"];
export const FOTOS_FICTICIAS = "src/assets/produtos";
export const MINIMO_DE_MARCADORES = 10;
const EXTENSOES_DE_TEXTO = new Set([
  ".js",
  ".mjs",
  ".css",
  ".html",
  ".json",
  ".map",
  ".txt",
  ".svg",
]);

function arquivos(pasta) {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = path.join(pasta, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

const ehFonteTs = (a) => /\.(ts|tsx)$/.test(a) && !/\.test\.tsx?$/.test(a);

/** `nome: "…"` com 2+ palavras e 10+ caracteres, sem duplicatas. */
export function nomesDosDados(textos) {
  const nomes = new Set();
  for (const texto of textos) {
    for (const [, nome] of texto.matchAll(/\bnome:\s*"([^"\\]{10,})"/g)) {
      if (/\S\s+\S/.test(nome)) nomes.add(nome);
    }
  }
  return [...nomes];
}

/** Só os nomes que NÃO aparecem no código que não é mock (um texto legítimo nunca vira marcador). */
export function exclusivosDoMock(nomes, textosForaDoMock) {
  return nomes.filter((n) => !textosForaDoMock.some((t) => t.includes(n)));
}

function main() {
  const raiz = process.cwd();
  const pasta = path.resolve(raiz, process.argv[2] ?? path.join("dist", "client"));
  if (!existsSync(pasta)) {
    console.log(`::error::Pasta do bundle inexistente: ${path.relative(raiz, pasta)}`);
    process.exit(1);
  }
  const fontesMock = FONTES_DE_DADOS_FICTICIOS.map((f) => path.join(raiz, f));
  const doMock = fontesMock.flatMap((f) => arquivos(f)).filter(ehFonteTs);
  const foraDoMock = arquivos(path.join(raiz, "src"))
    .filter(ehFonteTs)
    .filter((a) => !fontesMock.some((f) => a.startsWith(f + path.sep)));
  const nomes = exclusivosDoMock(
    nomesDosDados(doMock.map((a) => readFileSync(a, "utf8"))),
    foraDoMock.map((a) => readFileSync(a, "utf8")),
  );
  const fotos = existsSync(path.join(raiz, FOTOS_FICTICIAS))
    ? readdirSync(path.join(raiz, FOTOS_FICTICIAS)).map((n) => path.parse(n).name)
    : [];
  const total = nomes.length + fotos.length;
  if (total < MINIMO_DE_MARCADORES) {
    console.log(
      `::error::Só ${total} marcadores de dados fictícios (mínimo ${MINIMO_DE_MARCADORES}): a verificação não seria confiável.`,
    );
    process.exit(1);
  }

  const doBundle = arquivos(pasta);
  const textos = doBundle
    .filter((a) => EXTENSOES_DE_TEXTO.has(path.extname(a).toLowerCase()))
    .map((a) => ({ nome: path.relative(raiz, a), conteudo: readFileSync(a, "utf8") }));
  if (textos.length === 0) {
    console.log(`::error::Nenhum arquivo de texto em ${path.relative(raiz, pasta)}.`);
    process.exit(1);
  }
  const achados = [];
  for (const nome of nomes) {
    const onde = textos.filter((t) => t.conteudo.includes(nome)).map((t) => t.nome);
    if (onde.length) achados.push(`"${nome}" em ${onde.join(", ")}`);
  }
  for (const foto of fotos) {
    const comNome = doBundle
      .filter((a) => path.basename(a).startsWith(`${foto}-`) || path.parse(a).name === foto)
      .map((a) => path.relative(raiz, a));
    const referencias = textos
      .filter((t) =>
        new RegExp(`[/"'\`]${foto}(-[A-Za-z0-9_-]+)?\\.(jpe?g|png|webp)`).test(t.conteudo),
      )
      .map((t) => t.nome);
    if (comNome.length || referencias.length)
      achados.push(`foto fictícia "${foto}" em ${[...comNome, ...referencias].join(", ")}`);
  }
  if (achados.length > 0) {
    for (const a of achados) console.log(`::error::Dado fictício no bundle de produção: ${a}`);
    process.exit(1);
  }
  console.log(
    `Bundle sem mock: ${doBundle.length} arquivos (${textos.length} de texto), ${total} marcadores (${nomes.length} nomes exclusivos dos dados fictícios + ${fotos.length} fotos fictícias), nenhum encontrado.`,
  );
}

const executadoDiretamente =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (executadoDiretamente) main();
