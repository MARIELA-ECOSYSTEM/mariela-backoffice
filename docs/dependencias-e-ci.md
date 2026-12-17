# Dependências e CI — Fase 8.2

## Política

- `bun audit` roda no CI (job `validacao`) **sem exceções**: qualquer advisory, de qualquer gravidade, reprova.
- Atualizações dirigidas: só os pacotes vulneráveis e os que os travam, na menor versão segura e compatível.
  - Transitivos: `bun audit fix` sem `--latest` (dentro das faixas declaradas pelos dependentes).
  - Sem overrides novos (o `rolldown: 1.2.1` veio do template e foi mantido).

## O que mudou na Fase 8.2

| Pacote                                          | Antes               | Depois                                                                                                                                                       | Motivo                                                                                                      |
| ----------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `@tanstack/react-start` (e `start-server-core`) | 1.168.32 (1.169.17) | 1.170.1 (1.169.46)                                                                                                                                           | GHSA-qx66-fv34-fjm8 (crítica)                                                                               |
| `@tanstack/react-router` / `router-plugin`      | 1.170.18 / 1.168.23 | 1.171.0 / 1.170.1                                                                                                                                            | versões exigidas pelo `react-start` 1.170.1                                                                 |
| `vite`                                          | 8.1.5               | 8.2.6                                                                                                                                                        | GHSA-p4f5-76q4-ffq7 (crítica) e outras ≤ 8.1.5; a série 8.2 pede `rolldown ~1.2`, compatível com o override |
| `zod`                                           | ^3.24.2             | ^4.6.7                                                                                                                                                       | GHSA-mrhx-c7xc-m3w5 (alta; afeta toda a linha 3)                                                            |
| `typescript-eslint`                             | 8.65.0              | 8.76.0 (faixa `^8.76.0`)                                                                                                                                     | passa a usar `minimatch ^11` (GHSA-c859-jr93-m5j4 e GHSA-g3hv-75wg-m249)                                    |
| Transitivos (`bun audit fix`)                   | —                   | `cross-spawn` 7.1.1, `shell-quote` 1.11.0, `brace-expansion` 1.1.21/5.0.12, `launch-editor` 2.14.2, `semver` 6.3.2/7.8.6, `source-map-js` 1.2.2, `ws` 8.23.0 | advisories críticos, altos e moderados                                                                      |

Ajustes de código decorrentes:

- `__root.tsx`: o TanStack Router 1.171 tipa `error` como `unknown`.
- `invalid_type_error` (removido no zod 4) virou `error` restrito ao `invalid_type`, com as mesmas mensagens.
- `z.coerce.number<number>()` mantém a tipagem dos formulários.

O teste `tests/unit/produto-schema-zod4.test.ts` fixa as mensagens. Ele passa igual com o schema e o zod 3 anteriores.

## zod 4 sob a CSP do app desktop

O zod 4 sonda `Function("")` (JIT) ao criar schemas de objeto. A CSP do app **não** permite `unsafe-eval`, então a sonda vira uma violação de CSP em toda tela com formulário. Isso foi detectado pelo `tests/ui/csp.ui.mjs`.

A correção é a opção oficial do zod, `z.config({ jitless: true })`, em `src/lib/zod.ts`. Regras:

- **todo schema importa `z` de `@/lib/zod`**, nunca de `"zod"` (`tests/unit/zod-sem-eval.test.ts` garante);
- `package.json` → `"sideEffects": ["./src/lib/zod.ts"]`. Com `false` (padrão do template), o bundler descartava a chamada `z.config(...)`.

## Jobs do CI

- **`validacao` (ubuntu-24.04):** install congelado, TypeScript, lint, unitários, build de produção e **audit**.
- **`interface` (ubuntu-24.04):** cancelamento, galeria, WhatsApp, endereço, foto da venda, **operações** (`operacoes.ui.mjs`, porta 5324) e CSP.
- **`rust` (windows-2025):** Rust 1.100.0 (a mesma do `release.yml`).
  - Roda `cargo fmt --check` e `cargo clippy --locked --all-targets -- -D warnings` no build oficial e nos ambientes isolado e de homologação. Os dois últimos usam a própria configuração em `TAURI_CONFIG`; sem ela, o `build.rs` recusa a feature, de propósito.
  - Roda também `cargo test --locked`.
  - Roda em Windows porque o app só é distribuído para Windows, e o código `cfg(windows)` (Credential Manager, mutex, manifesto dos testes de ACL) só compila lá.
  - O perfil de depuração usa a `devUrl` e não exige o `dist` do frontend.

## Avisos de build conhecidos (sem correção local segura)

- **`inlineDynamicImports option is ignored because the codeSplitting option is specified`:**
  - Origem: o bundle do **servidor SSR (nitro)** do build web. O preset `lovableFetchBundlePreset` de `@lovable.dev/vite-tanstack-config` e presets do `nitro` definem `inlineDynamicImports: true`, que o rolldown ignora quando há `codeSplitting`.
  - Situação nas versões mais novas (16/12/2026): continua na `@lovable.dev/vite-tanstack-config` 2.31.2 (a mais recente) e no `nitro` 3.0.261211-rc.
  - Impacto: nenhum no app desktop. O `build:desktop` não usa o nitro e não emite o aviso.
  - Por que não corrigir aqui: mudar o preset alteraria o empacotamento do servidor web.
  - Acompanhamento: revisar a cada atualização desses dois pacotes.
- **`The plugin "vite-tsconfig-paths" is detected…`** (Vite 8.2): o plugin é adicionado pela config da Lovable, não pelo projeto. É só informativo.
