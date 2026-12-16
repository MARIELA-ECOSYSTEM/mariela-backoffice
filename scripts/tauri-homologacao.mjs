/**
 * Fase 7.6.1 — compila o Backoffice desktop de HOMOLOGAÇÃO: perfil release, identidade própria
 * (`com.mariela.backoffice.homologacao`), API REAL num Backend LOCAL (`http://127.0.0.1:<porta>`), sem instalador.
 *
 *   bun run tauri:homologacao                 (porta 3076)
 *   bun run tauri:homologacao -- --porta=3080
 *
 * Execute a partir da raiz de um clone LIMPO, sem arquivos .env*.
 *
 * O que garante:
 *   1. Recusa iniciar se houver qualquer arquivo `.env*` na raiz (exceto `.env.example`). Só os NOMES são verificados.
 *   2. Nenhuma `VITE_*` nem `TAURI_CONFIG` herdada chega ao build; define `VITE_USE_MOCK_API=false`,
 *      `VITE_API_URL=http://127.0.0.1:<porta>/api/v1` e `VITE_AMBIENTE_HOMOLOGACAO` (faixa de homologação na tela e
 *      verificação de atualização desligada).
 *   3. `tauri build --no-bundle` com a configuração de homologação (`--config`, CSP com a MESMA porta) e a feature
 *      `ambiente-homologacao`. As travas do `build.rs` conferem identidade, ausência de instalador e `connect-src`.
 *   4. Depois do build, confere o frontend embutido (`dist/client`): a URL local presente e nenhuma referência à API
 *      de produção.
 */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { arquivosEnvProibidos } from "./tauri-isolado.mjs";

export const CONFIG_HOMOLOGACAO = "src-tauri/tauri.homologacao.conf.json";
export const FEATURE_HOMOLOGACAO = "ambiente-homologacao";
export const PORTA_PADRAO = 3076;
export const API_PRODUCAO = "mariela-backend.onrender.com";
/** Origem do Backend local gravada no arquivo versionado (substituída pela porta escolhida). */
const ORIGEM_VERSIONADA = `http://127.0.0.1:${PORTA_PADRAO}`;

export { arquivosEnvProibidos };

/** `[]`, `["--porta=3080"]` ou `["--porta", "3080"]` → porta; qualquer outra coisa → erro. */
export function lerPorta(argumentos) {
  let texto = null;
  if (argumentos.length === 0) return PORTA_PADRAO;
  if (argumentos.length === 1 && argumentos[0].startsWith("--porta=")) {
    texto = argumentos[0].slice("--porta=".length);
  } else if (argumentos.length === 2 && argumentos[0] === "--porta") {
    texto = argumentos[1];
  } else {
    throw new Error("argumentos aceitos: nenhum, ou --porta=<1024–65535>.");
  }
  if (!/^\d{4,5}$/.test(texto)) throw new Error(`porta inválida: "${texto}".`);
  const porta = Number(texto);
  if (porta < 1024 || porta > 65535 || porta === 27017) {
    throw new Error(`porta inválida: ${porta} (1024–65535, nunca a 27017 do MongoDB).`);
  }
  return porta;
}

export const urlDaApi = (porta) => `http://127.0.0.1:${porta}/api/v1`;

/** Configuração de homologação com a porta escolhida no `connect-src` (exatamente uma ocorrência). */
export function configuracaoComPorta(textoVersionado, porta) {
  const config = JSON.parse(textoVersionado);
  const fontes = String(config?.app?.security?.csp?.["connect-src"] ?? "").split(/\s+/);
  if (fontes.filter((f) => f === ORIGEM_VERSIONADA).length !== 1) {
    throw new Error(
      `${CONFIG_HOMOLOGACAO}: connect-src precisa conter exatamente ${ORIGEM_VERSIONADA}.`,
    );
  }
  config.app.security.csp["connect-src"] = fontes
    .map((f) => (f === ORIGEM_VERSIONADA ? `http://127.0.0.1:${porta}` : f))
    .join(" ");
  return config;
}

/** Ambiente do build: sem `VITE_*`/`TAURI_CONFIG` herdados; API real local; faixa de homologação. */
export function ambienteDoProcesso(base, porta) {
  const env = {};
  for (const [chave, valor] of Object.entries(base)) {
    const k = chave.toUpperCase();
    if (k.startsWith("VITE_") || k === "TAURI_CONFIG") continue;
    env[chave] = valor;
  }
  env.VITE_USE_MOCK_API = "false";
  env.VITE_API_URL = urlDaApi(porta);
  env.VITE_AMBIENTE_HOMOLOGACAO = `Backend local 127.0.0.1:${porta}`;
  return env;
}

/** Argumentos do CLI: sempre `build` release, sem instalador, configuração e feature de homologação. */
export function argumentosTauri(caminhoConfig) {
  return [
    "run",
    "tauri",
    "build",
    "--no-bundle",
    "--config",
    caminhoConfig,
    "--features",
    FEATURE_HOMOLOGACAO,
  ];
}

/** Arquivos de texto do frontend gerado (para a conferência pós-build). */
function arquivosDeTexto(dir) {
  const saida = [];
  for (const nome of readdirSync(dir)) {
    const completo = path.join(dir, nome);
    if (statSync(completo).isDirectory()) saida.push(...arquivosDeTexto(completo));
    else if (/\.(js|mjs|html|css|json|txt)$/i.test(nome)) saida.push(completo);
  }
  return saida;
}

/** Conferência do frontend embutido: URL local presente, nenhuma menção à API de produção. */
export function conferirFrontend(textos, porta) {
  const problemas = [];
  if (!textos.some((t) => t.includes(urlDaApi(porta)))) {
    problemas.push(`URL local ${urlDaApi(porta)} não encontrada no frontend gerado.`);
  }
  if (textos.some((t) => t.includes(API_PRODUCAO))) {
    problemas.push(`o frontend gerado menciona a API de produção (${API_PRODUCAO}).`);
  }
  return problemas;
}

function recusar(motivo) {
  console.error(`\n[tauri:homologacao] RECUSADO: ${motivo}\n`);
  process.exit(1);
}

function main() {
  let porta;
  try {
    porta = lerPorta(process.argv.slice(2));
  } catch (erro) {
    recusar(erro instanceof Error ? erro.message : String(erro));
  }
  const raiz = process.cwd();
  const arquivoConfig = path.join(raiz, CONFIG_HOMOLOGACAO);
  if (!existsSync(path.join(raiz, "package.json")) || !existsSync(arquivoConfig)) {
    recusar(
      `execute a partir da raiz do mariela-backoffice (não encontrei ${CONFIG_HOMOLOGACAO}).`,
    );
  }
  const proibidos = arquivosEnvProibidos(readdirSync(raiz));
  if (proibidos.length > 0) {
    recusar(
      `arquivo(s) de ambiente na raiz: ${proibidos.join(", ")}. A homologação compila só a partir de um clone ` +
        "limpo, sem .env (eles nunca são lidos nem copiados).",
    );
  }
  let config;
  try {
    config = configuracaoComPorta(readFileSync(arquivoConfig, "utf8"), porta);
  } catch (erro) {
    recusar(erro instanceof Error ? erro.message : String(erro));
  }
  // Fora de `src-tauri` (nenhum nome de arquivo mesclado automaticamente pelo Tauri fica no projeto).
  const caminhoConfig = path.join(
    mkdtempSync(path.join(tmpdir(), "mariela-homologacao-")),
    "tauri.homologacao.efetiva.json",
  );
  writeFileSync(caminhoConfig, `${JSON.stringify(config, null, 2)}\n`);
  console.log(
    `[tauri:homologacao] HOMOLOGAÇÃO: identidade com.mariela.backoffice.homologacao, API ${urlDaApi(porta)}, ` +
      "perfil release, sem instalador.",
  );
  const filho = spawn("bun", argumentosTauri(caminhoConfig), {
    cwd: raiz,
    env: ambienteDoProcesso(process.env, porta),
    stdio: "inherit",
  });
  filho.on("error", () => recusar("não foi possível iniciar o Tauri CLI (`bun run tauri`)."));
  filho.on("exit", (codigo) => {
    if (codigo !== 0) process.exit(codigo ?? 1);
    const dist = path.join(raiz, "dist", "client");
    const textos = existsSync(dist)
      ? arquivosDeTexto(dist).map((a) => readFileSync(a, "utf8"))
      : [];
    const problemas = conferirFrontend(textos, porta);
    if (problemas.length > 0) {
      for (const p of problemas) console.error(`[tauri:homologacao] ERRO: ${p}`);
      process.exit(1);
    }
    console.log(
      `[tauri:homologacao] OK — frontend com ${urlDaApi(porta)} e sem a API de produção. Executável: ` +
        path.join("src-tauri", "target", "release", "mariela-backoffice.exe"),
    );
  });
}

const executadoDiretamente =
  import.meta.main ??
  (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (executadoDiretamente) main();
