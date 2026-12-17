/**
 * Fase 8.5 (B-12) — configuração TEMPORÁRIA do Tauri para o build OFICIAL de release (`tauri build --config
 * src-tauri/tauri.csp-producao.json`): libera no `connect-src` SOMENTE a origem EXATA do bucket do R2
 * (`https://<bucket>.<id da conta>.r2.cloudflarestorage.com`), usada pelo upload direto da galeria (URL pré-assinada).
 *
 * Por que não fica no `tauri.conf.json`: o repositório é público e a origem do bucket identifica a conta do R2 — a
 * mesma decisão da Fase 7.6.2 para a homologação (`--r2-origem`, nunca versionada). A origem vem do secret de
 * repositório `BACKOFFICE_R2_ORIGEM_UPLOAD`, no ambiente DESTE passo do workflow; o valor nunca é exibido. O
 * `build.rs` (`verificar_csp`) recusa o build oficial de release sem exatamente UMA origem exata do bucket.
 *
 *   R2_ORIGEM_UPLOAD=<origem> node scripts/release/csp-producao.mjs
 *
 * Sai com código 1 (e `::error::`) em qualquer problema; nunca sobrescreve um arquivo existente.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { ORIGEM_R2_EXATA } from "../tauri-homologacao.mjs";

export const ARQUIVO_CSP_PRODUCAO = path.join("src-tauri", "tauri.csp-producao.json");

/** Fontes do `connect-src` (string separada por espaços ou lista, como no Tauri). */
function fontes(valor) {
  if (typeof valor === "string") return valor.split(/\s+/).filter(Boolean);
  if (Array.isArray(valor) && valor.every((v) => typeof v === "string")) return valor;
  return null;
}

/**
 * Função PURA (testada em `tests/unit/csp-producao.test.ts`): `{ problemas, conteudo }`. As mensagens nunca contêm a
 * origem informada.
 */
export function overlayCspProducao(tauriConfTexto, origemR2) {
  const origem = String(origemR2 ?? "").trim();
  if (!origem) {
    return {
      problemas: [
        "Origem do bucket do R2 ausente. Defina o secret de repositório BACKOFFICE_R2_ORIGEM_UPLOAD " +
          "(https://<bucket>.<id da conta>.r2.cloudflarestorage.com).",
      ],
      conteudo: null,
    };
  }
  if (!ORIGEM_R2_EXATA.test(origem)) {
    return {
      problemas: [
        "Origem do bucket do R2 inválida: use a origem EXATA (https://<bucket>.<id da conta, 32 hex>" +
          ".r2.cloudflarestorage.com), sem curinga, caminho, porta nem barra final (valor não exibido).",
      ],
      conteudo: null,
    };
  }
  const conf = JSON.parse(tauriConfTexto);
  const base = fontes(conf?.app?.security?.csp?.["connect-src"]);
  if (!base) {
    return {
      problemas: ["tauri.conf.json sem `app.security.csp.connect-src` (a CSP é obrigatória)."],
      conteudo: null,
    };
  }
  if (base.some((f) => f.includes("*") || f.includes("r2.cloudflarestorage.com"))) {
    return {
      problemas: ["O `connect-src` versionado não pode ter curinga nem origem do R2."],
      conteudo: null,
    };
  }
  const overlay = { app: { security: { csp: { "connect-src": [...base, origem].join(" ") } } } };
  return { problemas: [], conteudo: `${JSON.stringify(overlay, null, 2)}\n` };
}

function main() {
  const raiz = process.cwd();
  const destino = path.join(raiz, ARQUIVO_CSP_PRODUCAO);
  const { problemas, conteudo } = overlayCspProducao(
    readFileSync(path.join(raiz, "src-tauri", "tauri.conf.json"), "utf8"),
    process.env.R2_ORIGEM_UPLOAD,
  );
  if (problemas.length || !conteudo) {
    for (const p of problemas) console.log(`::error::${p}`);
    process.exit(1);
  }
  if (existsSync(destino)) {
    console.log(`::error::${ARQUIVO_CSP_PRODUCAO} já existe — não será sobrescrito.`);
    process.exit(1);
  }
  writeFileSync(destino, conteudo, "utf8");
  console.log(`${ARQUIVO_CSP_PRODUCAO} temporário criado (origem do R2 não exibida).`);
}

const executadoDiretamente =
  import.meta.main ??
  (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (executadoDiretamente) main();
