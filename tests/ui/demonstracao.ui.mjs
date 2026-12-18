/**
 * Fase 8.6 (lacuna da auditoria 8.5.1) — o MODO DE DEMONSTRAÇÃO (Mock API) continua funcionando FORA de produção depois
 * da Fase 8.5 (E-02), que tirou o mock do bundle de produção: o app sobe no Vite local com `VITE_USE_MOCK_API=true`,
 * o login usa as credenciais de demonstração (fixadas aqui, fictícias) e as telas mostram os dados fictícios — sem
 * NENHUMA requisição para fora de `localhost`.
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/demonstracao.ui.mjs     (porta: DEMO_PORT, padrão 5326)
 *
 * Variáveis de processo têm precedência sobre `.env`/`.env.local` (não lidos nem alterados).
 * Nome sem `.test.` de propósito: `bun test tests/unit` não deve tentar rodar este arquivo.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.DEMO_PORT ?? 5326);
const BASE = `http://localhost:${PORTA}`;
const LOGIN = "demo-ficticio";
const SENHA = "senha-demo-ficticia";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarAte(condicao, descricao, timeout = 10_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

let servidor;
let navegador;
let saidaServidor = "";

before(async () => {
  servidor = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "dev", "--port", String(PORTA), "--strictPort", "--force"],
    {
      env: {
        ...process.env,
        VITE_USE_MOCK_API: "true",
        VITE_API_URL: "",
        VITE_MOCK_LOGIN: LOGIN,
        VITE_MOCK_SENHA: SENHA,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  servidor.stdout.on("data", (d) => (saidaServidor += d));
  servidor.stderr.on("data", (d) => (saidaServidor += d));
  await esperarAte(
    async () => {
      try {
        return (await fetch(`${BASE}/login`)).status < 500;
      } catch {
        return false;
      }
    },
    `Vite em ${BASE}\n${saidaServidor}`,
    120_000,
  );
  navegador = await chromium.launch({ channel: "chrome", headless: true });
});

after(async () => {
  await navegador?.close();
  servidor?.kill();
});

async function entrar(pagina) {
  // Cache frio do Vite: a primeira carga pode re-otimizar dependências e recarregar — tenta até estabilizar.
  const limite = Date.now() + 240_000;
  for (;;) {
    try {
      await pagina.goto(`${BASE}/login`);
      await pagina.locator("#usuario").fill(LOGIN, { timeout: 30_000 });
      await pagina.locator("#senha").fill(SENHA);
      await pagina.getByRole("button", { name: "Entrar" }).click();
      await pagina.waitForURL(/\/dashboard/, { timeout: 30_000 });
      return;
    } catch (erro) {
      if (Date.now() > limite) throw new Error(`${erro}\n${saidaServidor}`);
    }
  }
}

test("modo de demonstração: login fictício e telas com os dados do mock, sem requisição externa", async () => {
  const contexto = await navegador.newContext({ viewport: { width: 1366, height: 900 } });
  const externas = [];
  await contexto.route(
    (url) => url.host !== `localhost:${PORTA}`,
    (route) => {
      externas.push(route.request().url());
      return route.abort("blockedbyclient");
    },
  );
  const pagina = await contexto.newPage();
  const errosDePagina = [];
  pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
  try {
    await entrar(pagina);

    // Produtos do mock (nomes dos dados fictícios de `src/services/mock/seed.ts`).
    await pagina.goto(`${BASE}/produtos`);
    await pagina.getByText("Vestido Midi Amalfi").first().waitFor({ timeout: 60_000 });

    // Vendas do mock, no contrato paginado da Fase 8.6 (G-06).
    await pagina.goto(`${BASE}/vendas`);
    const contagem = pagina.getByText(/[1-9]\d* venda\(s\) encontrada\(s\)/);
    await contagem.waitFor({ timeout: 60_000 });
    const total = Number((await contagem.innerText()).match(/\d+/)[0]);
    assert.ok(total > 0, "o mock deve ter vendas de demonstração");

    // Credencial errada continua recusada (o mock imita o backend).
    const outra = await contexto.newPage();
    await outra.goto(`${BASE}/login`);
    await outra.evaluate(() => localStorage.clear());
    await outra.goto(`${BASE}/login`);
    await outra.locator("#usuario").fill(LOGIN);
    await outra.locator("#senha").fill("senha-errada-ficticia");
    await outra.getByRole("button", { name: "Entrar" }).click();
    await outra.getByText("Usuário ou senha inválidos.").first().waitFor({ timeout: 15_000 });

    assert.deepEqual(externas, [], "o modo de demonstração não pode sair de localhost");
    assert.deepEqual(errosDePagina, [], "erro não tratado na página");
  } finally {
    await contexto.close();
  }
});
