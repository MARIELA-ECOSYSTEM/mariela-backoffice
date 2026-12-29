/**
 * Testes de INTERFACE do WhatsApp pelo link `wa.me` (Fases 1 a 3 da simplificação) no app real (React, roteador,
 * React Query, cliente HTTP) rodando no Vite local e dirigido pelo Chrome do sistema via Playwright.
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/whatsapp.ui.mjs
 *
 * Isolamento — NENHUMA chamada real: o Vite sobe com `VITE_USE_MOCK_API=false` e `VITE_API_URL` num caminho FICTÍCIO
 * da própria origem; a API é atendida por um backend FALSO em memória (clientes, configurações e mensagens padrão).
 * Qualquer requisição para fora de `localhost` é abortada e reprova o teste. `window.open` é trocado por um registro:
 * nenhuma conversa é aberta e nenhuma mensagem é enviada. Dados sintéticos.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT_WHATSAPP ?? 5320);
const BASE = `http://localhost:${PORTA}`;
const PREFIXO_API = "/__api_ficticia__";
const API = `${BASE}${PREFIXO_API}/api/v1`;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarAte(condicao, descricao, timeout = 15_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

// ─── Dados fictícios ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Mês e dia de HOJE no fuso da loja, como o app (`src/utils/data-brasilia.ts`, `FUSO_DA_LOJA`) — nunca no fuso do
 * processo: no GitHub Actions ele é UTC e, das 21h às 23h59 de Brasília, já seria o dia seguinte (CI #61: a aba "Hoje"
 * ficava vazia). `formatToParts` com o fuso explícito dá o mesmo resultado em qualquer fuso do processo.
 */
const partesDeHoje = Object.fromEntries(
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .map((parte) => [parte.type, parte.value]),
);
const mmdd = `${partesDeHoje.month}-${partesDeHoje.day}`;
const ANA = "65f1a2b3c4d5e6f7a8b9c0d1";
const BIA = "65f1a2b3c4d5e6f7a8b9c0d2";
const CRIS = "65f1a2b3c4d5e6f7a8b9c0d3";

/** Todas as clientes fazem aniversário hoje (aba "Hoje" dos aniversariantes). */
function cliente(id, nome, telefone, ano) {
  return {
    id,
    codigo: `CLI-${id.slice(-4)}`,
    nome,
    foto: null,
    telefone,
    dataNascimento: `${ano}-${mmdd}`,
    observacao: "",
    criadoEm: "2025-01-10T12:00:00.000Z",
    atualizadoEm: "2025-01-10T12:00:00.000Z",
    compras: 1,
    totalComprado: 100,
    ultimaCompra: null,
  };
}
const CLIENTES = [
  cliente(ANA, "Ana Fictícia", "83900000001", 1990),
  cliente(BIA, "Bia Fictícia", "83900000002", 1991),
  cliente(CRIS, "Cris Fictícia", "83900000003", 1992),
];

/** v0.1.7 — Fornecedores e Vendedores usam o mesmo botão e o mesmo diálogo (telefone do cadastro). */
const FORNECEDORES = [
  fornecedor("65f1a2b3c4d5e6f7a8b9d0d1", "Lia Fornecedora Fictícia", "(11) 98765-4321"),
  // Telefone é opcional no fornecedor: sem ele, o botão só avisa.
  fornecedor("65f1a2b3c4d5e6f7a8b9d0d2", "Malha Sem Telefone Fictícia", ""),
];
const VENDEDORES = [
  // Já com o DDI 55: o link não pode duplicá-lo.
  vendedor("65f1a2b3c4d5e6f7a8b9e0d1", "Nina Vendedora Fictícia", "5583988887777"),
  // Celular sem o nono dígito: recusado, nunca completado.
  vendedor("65f1a2b3c4d5e6f7a8b9e0d2", "Olga Vendedora Fictícia", "8388887777"),
];

function fornecedor(id, nome, telefone) {
  return {
    id,
    codigo: `FOR-${id.slice(-4)}`,
    nome,
    foto: null,
    contato: "",
    telefone,
    email: "",
    cnpj: "",
    instagram: "",
    observacao: "",
    endereco: null,
    criadoEm: "2025-01-10T12:00:00.000Z",
    atualizadoEm: "2025-01-10T12:00:00.000Z",
    produtosVinculados: 0,
    valorEmCusto: 0,
    ultimaEntrada: null,
  };
}

function vendedor(id, nome, telefone) {
  return {
    id,
    codigo: `VEN-${id.slice(-4)}`,
    nome,
    foto: null,
    telefone,
    dataNascimento: null,
    observacao: "",
    ativo: true,
    criadoEm: "2025-01-10T12:00:00.000Z",
    atualizadoEm: "2025-01-10T12:00:00.000Z",
    vendas: 0,
    totalVendido: 0,
    ultimaVenda: null,
  };
}

/** Mensagens padrão iniciais do backend falso (Configurações → Mensagens de WhatsApp). */
const MENSAGENS_PADRAO = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    titulo: "Saudação",
    conteudo: "Olá! Aqui é da MARIELA. Como podemos ajudar você hoje?",
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    titulo: "Pedido pronto para retirada",
    conteudo: "Olá! Seu pedido já está pronto para retirada na MARIELA.",
  },
];

// ─── Backend FALSO (contrato do backend, em memória) ─────────────────────────────────────────────────────────────────

function criarBackend() {
  const chamadas = []; // [método, caminho, query, corpo]
  const mensagensPadrao = MENSAGENS_PADRAO.map((m) => ({ ...m }));
  const configuracao = () => ({
    loja: {
      nome: "Loja Fictícia",
      logo: "",
      telefone: "",
      whatsapp: "",
      email: "loja@ficticio.test",
      endereco: {
        cep: "",
        logradouro: "",
        numero: "",
        complemento: "",
        bairro: "",
        cidade: "",
        estado: "",
      },
    },
    categorias: [],
    tamanhos: [],
    cores: [],
    mensagensWhatsapp: mensagensPadrao.map((m) => ({
      ...m,
      atualizadoEm: new Date().toISOString(),
    })),
    atualizadoEm: new Date().toISOString(),
  });

  const json = (route, status, corpo) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });
  const erro = (route, status, code, message) =>
    json(route, status, { statusCode: status, code, message, errors: [] });

  async function atender(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === `${PREFIXO_API}/preparar`) {
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>preparar</title>ok",
      });
    }
    const caminho = url.pathname.slice(`${PREFIXO_API}/api/v1`.length);
    const metodo = req.method();
    const query = Object.fromEntries(url.searchParams.entries());
    const corpo = req.postData() ? JSON.parse(req.postData()) : null;
    chamadas.push([metodo, caminho, query, corpo]);

    if (metodo === "GET" && caminho === "/auth/me") {
      return json(route, 200, {
        data: {
          id: "usr-ficticio",
          codigo: "USR-9999",
          nome: "Admin Fictício",
          email: "admin@ficticio.test",
          tipo: "ADMIN",
          ativo: true,
        },
      });
    }
    if (metodo === "GET" && caminho === "/clientes") return json(route, 200, { data: CLIENTES });
    if (metodo === "GET" && caminho === "/fornecedores")
      return json(route, 200, { data: FORNECEDORES });
    if (metodo === "GET" && caminho === "/vendedores")
      return json(route, 200, { data: VENDEDORES });

    // Configuração (mensagens padrão), com as mesmas regras do backend.
    if (metodo === "GET" && caminho === "/configuracoes")
      return json(route, 200, { data: configuracao() });
    if (caminho.startsWith("/configuracoes/whatsapp/mensagens-padrao")) {
      const id = caminho.split("/")[4];
      const alvo = id ? mensagensPadrao.find((x) => x.id === id) : null;
      if (id && !alvo) return erro(route, 404, "NOT_FOUND", "Mensagem padrão não encontrada.");
      if (metodo === "DELETE") {
        mensagensPadrao.splice(mensagensPadrao.indexOf(alvo), 1);
        return json(route, 200, { data: configuracao() });
      }
      const titulo = String(corpo?.titulo ?? "").trim();
      const conteudo = String(corpo?.conteudo ?? "").trim();
      if (!titulo || !conteudo) return erro(route, 400, "VALIDATION_ERROR", "Dados inválidos.");
      if (
        mensagensPadrao.some((x) => x !== alvo && x.titulo.toLowerCase() === titulo.toLowerCase())
      ) {
        return erro(
          route,
          409,
          "CONFLICT",
          `Já existe uma mensagem padrão com o título "${titulo}".`,
        );
      }
      if (metodo === "POST") mensagensPadrao.push({ id: crypto.randomUUID(), titulo, conteudo });
      else Object.assign(alvo, { titulo, conteudo });
      return json(route, metodo === "POST" ? 201 : 200, { data: configuracao() });
    }
    return json(route, 200, { data: [] });
  }

  return { chamadas, mensagensPadrao, atender };
}

// ─── Infra: Vite + navegador ───────────────────────────────────────────────────────────────────────────────────────

let servidor;
let navegador;
let saida = "";

before(async () => {
  servidor = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "dev", "--port", String(PORTA), "--strictPort", "--force"],
    {
      env: { ...process.env, VITE_USE_MOCK_API: "false", VITE_API_URL: API },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  servidor.stdout.on("data", (d) => (saida += d));
  servidor.stderr.on("data", (d) => (saida += d));
  await esperarAte(
    async () => {
      try {
        return (await fetch(`${BASE}/login`)).status < 500;
      } catch {
        return false;
      }
    },
    `Vite em ${BASE}\n${saida}`,
    120_000,
  );
  navegador = await chromium.launch({ channel: "chrome", headless: true });
  // Aquecimento (pré-otimização de dependências do Vite): as duas telas renderizam em duas cargas seguidas.
  let seguidas = 0;
  const limite = Date.now() + 240_000;
  while (seguidas < 2) {
    if (Date.now() > limite) throw new Error(`O Vite não estabilizou.\n${saida}`);
    const s = await novaSessao();
    try {
      await s.abrirClientes();
      await s.abrirConfiguracoes();
      seguidas += 1;
    } catch {
      seguidas = 0;
    } finally {
      await s.contexto.close();
    }
  }
});

after(async () => {
  await navegador?.close();
  servidor?.kill();
});

async function novaSessao() {
  const backend = criarBackend();
  const contexto = await navegador.newContext({ viewport: { width: 1366, height: 1000 } });
  const externas = [];
  await contexto.route(
    (u) => u.host !== `localhost:${PORTA}`,
    (route) => {
      externas.push(route.request().url());
      return route.abort("blockedbyclient");
    },
  );
  await contexto.route(
    (u) => u.host === `localhost:${PORTA}` && u.pathname.startsWith(PREFIXO_API),
    (r) => backend.atender(r),
  );
  const pagina = await contexto.newPage();
  const errosDePagina = [];
  pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
  await pagina.goto(`${BASE}${PREFIXO_API}/preparar`);
  await pagina.evaluate(() =>
    localStorage.setItem("mariela.accessToken", "token-ficticio-de-teste"),
  );
  return {
    backend,
    contexto,
    pagina,
    async abrirClientes() {
      await pagina.goto(`${BASE}/clientes`);
      await pagina
        .getByRole("button", { name: "Abrir conversa no WhatsApp com Ana Fictícia" })
        .waitFor({ timeout: 60_000 });
    },
    async abrirConfiguracoes() {
      await pagina.goto(`${BASE}/configuracoes`);
      await pagina.getByRole("tab", { name: "Mensagens de WhatsApp" }).waitFor({ timeout: 60_000 });
    },
    async encerrar() {
      const api = externas.filter((u) => /\/api\/|\/auth\/|graph\.facebook|whatsapp/.test(u));
      await contexto.close();
      assert.deepEqual(api, [], "requisição para fora do backend fictício");
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

const dialogo = (p) => p.getByRole("dialog");
async function escolherOpcao(p, rotulo, opcao) {
  await p.getByRole("combobox", { name: rotulo }).click();
  await p.getByRole("option", { name: opcao }).click();
}

/** Troca `window.open` por um registro (nada sai do navegador) — vale para as próximas navegações do contexto. */
async function capturarAberturas(s) {
  await s.contexto.addInitScript(() => {
    window.__aberturasWhatsapp = [];
    window.open = (url) => {
      window.__aberturasWhatsapp.push(String(url));
      return null;
    };
  });
}
const aberturas = (s) => s.pagina.evaluate(() => window.__aberturasWhatsapp ?? []);
/** Qualquer chamada às rotas antigas de integração (catálogo, Evolution ou WhatsApp oficial) — qualquer método. */
const chamadasIntegracoes = (s, desde = 0) =>
  s.backend.chamadas.slice(desde).filter(([, c]) => c.startsWith("/integracoes"));
/** Qualquer escrita no backend, exceto as mensagens padrão das Configurações. */
const escritas = (s, desde = 0) =>
  s.backend.chamadas
    .slice(desde)
    .filter(([mt, c]) => mt !== "GET" && !c.startsWith("/configuracoes/whatsapp/mensagens-padrao"));

// ─── Fase 3 — interfaces antigas removidas ──────────────────────────────────────────────────────────────────────────

describe("interfaces antigas de WhatsApp removidas (Fase 3)", () => {
  test("menu sem Integrações nem WhatsApp oficial; Clientes e ficha só com o link wa.me; nenhuma chamada a /integracoes", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    const menu = s.pagina.getByRole("navigation", { name: "Menu principal" });
    await menu.getByRole("link", { name: "Clientes" }).waitFor();
    await menu.getByRole("link", { name: "Configurações" }).waitFor();
    assert.equal(await menu.getByRole("link", { name: /Integrações|WhatsApp/ }).count(), 0);
    assert.equal(await menu.getByText("Integrações", { exact: true }).count(), 0);

    assert.equal(await s.pagina.getByRole("button", { name: /oficial|Evolution/i }).count(), 0);
    assert.equal(
      await s.pagina.getByRole("button", { name: /^Abrir conversa no WhatsApp com / }).count(),
      3,
    );

    await s.pagina.getByRole("button", { name: "Ana Fictícia", exact: true }).click();
    const ficha = s.pagina.getByRole("dialog", { name: "Ana Fictícia" });
    await ficha.getByText("Ficha da cliente e histórico de compras.").waitFor();
    assert.equal(await ficha.getByRole("button", { name: /WhatsApp/ }).count(), 1);
    assert.equal(await ficha.getByRole("button", { name: /oficial|bloque/i }).count(), 0);

    await s.abrirConfiguracoes();
    assert.deepEqual(chamadasIntegracoes(s), [], "nem catálogo, nem Evolution, nem Meta");
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });

  test("as rotas /whatsapp e /integracoes não existem mais", async () => {
    const s = await novaSessao();
    for (const rota of ["/whatsapp", "/integracoes"]) {
      await s.pagina.goto(`${BASE}${rota}`);
      await s.pagina.getByText("Page not found").waitFor({ timeout: 60_000 });
    }
    assert.deepEqual(chamadasIntegracoes(s), []);
    await s.encerrar();
  });
});

// ─── Fase 1 — link de conversa, sem envio automático ───────────────────────────────────────────────────────────────

describe("WhatsApp via link wa.me (Fase 1)", () => {
  test("telefone válido: sugestão com o primeiro nome, edição usada no link exato; nenhum envio", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    await s.abrirClientes();
    const botao = s.pagina.getByRole("button", {
      name: "Abrir conversa no WhatsApp com Ana Fictícia",
    });
    assert.equal(await botao.getAttribute("title"), "Abrir conversa no WhatsApp com 83900000001");
    await botao.click();
    const d = dialogo(s.pagina);
    const texto = d.getByLabel("Mensagem", { exact: true });
    await texto.waitFor();
    assert.match(await texto.inputValue(), /^Olá, Ana! 💜/, "{{nome}} trocado pelo primeiro nome");

    const editada =
      "Oi, Ana! Chegou a coleção de verão ☀️ — venha ver: até 30% off & frete grátis?";
    await texto.fill(editada);
    await d.getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await s.pagina.getByText("Conversa aberta no WhatsApp.").waitFor();

    assert.deepEqual(await aberturas(s), [
      `https://wa.me/5583900000001?text=${encodeURIComponent(editada)}`,
    ]);
    const url = new URL((await aberturas(s))[0]);
    assert.equal(url.searchParams.get("text"), editada, "acentos, emoji e pontuação preservados");
    assert.deepEqual(chamadasIntegracoes(s), []);
    assert.deepEqual(escritas(s), [], "nenhuma mensagem enviada pelo backend");
    await s.encerrar();
  });

  test("mensagem padrão das Configurações com {nome}: nome trocado; 'Em branco' abre a conversa sem texto", async () => {
    const s = await novaSessao();
    s.backend.mensagensPadrao.push({
      id: "00000000-0000-4000-8000-000000000009",
      titulo: "Retorno com nome",
      conteudo: "Oi, {nome}! Sua peça chegou.",
    });
    await capturarAberturas(s);
    await s.abrirClientes();
    await s.pagina
      .getByRole("button", { name: "Abrir conversa no WhatsApp com Bia Fictícia" })
      .click();
    const d = dialogo(s.pagina);
    await escolherOpcao(s.pagina, "Mensagem padrão", "Retorno com nome");
    assert.equal(
      await d.getByLabel("Mensagem", { exact: true }).inputValue(),
      "Oi, Bia! Sua peça chegou.",
    );
    await escolherOpcao(s.pagina, "Mensagem padrão", "Em branco");
    assert.equal(await d.getByLabel("Mensagem", { exact: true }).inputValue(), "");
    await d.getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await esperarAte(async () => (await aberturas(s)).length === 1, "abertura do link");
    assert.deepEqual(await aberturas(s), ["https://wa.me/5583900000002"]);
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });

  test("telefone inválido: o botão avisa e nenhum link é aberto", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    // Uma cliente a mais, com telefone incompleto (só nesta sessão).
    await s.contexto.route(
      (u) => u.pathname === `${PREFIXO_API}/api/v1/clientes`,
      (r) =>
        r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: [
              ...CLIENTES,
              cliente("65f1a2b3c4d5e6f7a8b9c0d9", "Dani Fictícia", "8399991", 1993),
            ],
          }),
        }),
    );
    await s.abrirClientes();
    const botao = s.pagina.getByRole("button", {
      name: "Abrir conversa no WhatsApp com Dani Fictícia",
    });
    assert.match(await botao.getAttribute("title"), /^Telefone inválido para o WhatsApp: /);
    await botao.click();
    await s.pagina.getByText("Não é possível abrir o WhatsApp de Dani Fictícia").waitFor();
    assert.equal(await dialogo(s.pagina).count(), 0, "o diálogo não abre");
    assert.deepEqual(await aberturas(s), []);
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });

  test("ficha da cliente: o botão WhatsApp abre o mesmo diálogo; Cancelar fecha sem abrir conversa", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    await s.abrirClientes();
    await s.pagina.getByRole("button", { name: "Cris Fictícia", exact: true }).click();
    const ficha = s.pagina.getByRole("dialog", { name: "Cris Fictícia" });
    await ficha.getByRole("button", { name: "WhatsApp" }).click();
    const d = s.pagina.getByRole("dialog", { name: "Enviar mensagem" });
    await d.getByText("Cris Fictícia", { exact: true }).waitFor();
    assert.match(await d.getByLabel("Mensagem", { exact: true }).inputValue(), /^Olá, Cris!/);
    await d.getByRole("button", { name: "Cancelar" }).click();
    await esperarAte(async () => (await d.count()) === 0, "diálogo da mensagem fechado");
    assert.deepEqual(await aberturas(s), []);
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });
});

// ─── v0.1.7 — os mesmos botões em Fornecedores e Vendedores ─────────────────────────────────────────────────────────

describe("WhatsApp em Fornecedores e Vendedores (v0.1.7)", () => {
  /** Abre a tela e espera o botão do primeiro cadastro (todos os cards já carregados). */
  async function abrirTela(s, rota, primeiro) {
    await s.pagina.goto(`${BASE}${rota}`);
    await s.pagina
      .getByRole("button", { name: `Abrir conversa no WhatsApp com ${primeiro}` })
      .waitFor({ timeout: 60_000 });
  }

  test("fornecedor: sugestão de fornecedor com o primeiro nome; telefone formatado vira o link exato; sem telefone só avisa", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    await abrirTela(s, "/fornecedores", "Lia Fornecedora Fictícia");

    await s.pagina
      .getByRole("button", { name: "Abrir conversa no WhatsApp com Lia Fornecedora Fictícia" })
      .click();
    const d = s.pagina.getByRole("dialog", { name: "Enviar mensagem" });
    await d.getByText("Fornecedor", { exact: true }).waitFor();
    const texto = await d.getByLabel("Mensagem", { exact: true }).inputValue();
    assert.match(texto, /^Olá, Lia! 💜\nAqui é a equipe da MARIELA Moda Feminina\./);
    await d.getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await s.pagina.getByText("Conversa aberta no WhatsApp.").waitFor();
    assert.deepEqual(await aberturas(s), [
      `https://wa.me/5511987654321?text=${encodeURIComponent(texto)}`,
    ]);

    const semTelefone = s.pagina.getByRole("button", {
      name: "Abrir conversa no WhatsApp com Malha Sem Telefone Fictícia",
    });
    assert.equal(
      await semTelefone.getAttribute("title"),
      "Telefone inválido para o WhatsApp: Sem telefone cadastrado.",
    );
    await semTelefone.click();
    await s.pagina
      .getByText("Não é possível abrir o WhatsApp de Malha Sem Telefone Fictícia")
      .waitFor();
    assert.equal(await dialogo(s.pagina).count(), 0, "o diálogo não abre");
    assert.equal((await aberturas(s)).length, 1, "nenhuma conversa a mais");
    assert.deepEqual(chamadasIntegracoes(s), []);
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });

  test("vendedor: número já com DDI 55 não duplica o 55; celular sem o nono dígito é recusado com o motivo", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    await abrirTela(s, "/vendedores", "Nina Vendedora Fictícia");

    await s.pagina
      .getByRole("button", { name: "Abrir conversa no WhatsApp com Nina Vendedora Fictícia" })
      .click();
    const d = s.pagina.getByRole("dialog", { name: "Enviar mensagem" });
    await d.getByText("Vendedor(a)", { exact: true }).waitFor();
    const texto = await d.getByLabel("Mensagem", { exact: true }).inputValue();
    assert.match(texto, /^Olá, Nina! 💜\nMensagem da administração da MARIELA\./);
    await d.getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await esperarAte(async () => (await aberturas(s)).length === 1, "abertura do link");
    assert.equal(new URL((await aberturas(s))[0]).pathname, "/5583988887777");

    await s.pagina
      .getByRole("button", { name: "Abrir conversa no WhatsApp com Olga Vendedora Fictícia" })
      .click();
    await s.pagina
      .getByText(
        "Não é possível abrir o WhatsApp de Olga Vendedora Fictícia: Parece um celular sem o nono dígito. Confira o número no cadastro.",
      )
      .waitFor();
    assert.equal(await dialogo(s.pagina).count(), 0, "o diálogo não abre");
    assert.equal((await aberturas(s)).length, 1, "nenhuma conversa a mais");
    assert.deepEqual(chamadasIntegracoes(s), []);
    assert.deepEqual(escritas(s), []);
    await s.encerrar();
  });
});

// ─── Fase 2 — aniversariantes pelo link wa.me ───────────────────────────────────────────────────────────────────────

describe("aniversariantes via link wa.me (Fase 2)", () => {
  /** Abre "Aniversariantes" e devolve o diálogo da lista + quantas chamadas ao backend havia antes de abrir. */
  async function abrirAniversariantes(s) {
    await s.abrirClientes();
    const antes = s.backend.chamadas.length;
    await s.pagina.getByRole("button", { name: "Aniversariantes", exact: true }).click();
    const lista = s.pagina.getByRole("dialog", { name: "Mensagens de Aniversário" });
    await lista.getByRole("list", { name: "Aniversariantes" }).waitFor();
    return { lista, antes };
  }
  const mensagemAniversario = (s) =>
    s.pagina.getByRole("dialog", { name: "Mensagem de aniversário" });

  test("lista mantida; um botão por cliente abre o diálogo da cliente certa com a mensagem de aniversário e o nome; edição usada no link; uma conversa por clique; nada enviado", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    const { lista, antes } = await abrirAniversariantes(s);

    await lista.getByRole("tab", { name: /Hoje \(3\)/ }).waitFor();
    for (const nome of ["Ana Fictícia", "Bia Fictícia", "Cris Fictícia"]) {
      await lista.getByText(nome, { exact: true }).waitFor();
    }
    // Sem seleção múltipla nem envio em lote.
    assert.equal(await lista.getByRole("checkbox").count(), 0);
    assert.equal(await lista.getByRole("button", { name: /Enviar/ }).count(), 0);
    assert.equal(await lista.getByRole("button", { name: /^Abrir WhatsApp de / }).count(), 3);

    await lista.getByRole("button", { name: "Abrir WhatsApp de Bia Fictícia" }).click();
    const d = mensagemAniversario(s);
    await d.getByText("Bia Fictícia", { exact: true }).waitFor();
    const texto = d.getByLabel("Mensagem", { exact: true });
    const sugerida = await texto.inputValue();
    assert.match(sugerida, /^Olá, Bia! 💜/, "nome preenchido");
    assert.match(sugerida, /feliz aniversário/, "mensagem de aniversário");
    assert.deepEqual(await aberturas(s), [], "abrir o diálogo não abre conversa");

    const editada = `${sugerida}\nPassa aqui para pegar seu mimo 🎁`;
    await texto.fill(editada);
    await d.getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await s.pagina.getByText("Conversa aberta no WhatsApp.").waitFor();
    assert.deepEqual(await aberturas(s), [
      `https://wa.me/5583900000002?text=${encodeURIComponent(editada)}`,
    ]);

    // O diálogo da mensagem fecha e a lista continua aberta para a próxima aniversariante.
    await lista.getByRole("button", { name: "Abrir WhatsApp de Cris Fictícia" }).click();
    await mensagemAniversario(s).getByText("Cris Fictícia", { exact: true }).waitFor();
    await mensagemAniversario(s).getByRole("button", { name: "Abrir no WhatsApp" }).click();
    await esperarAte(async () => (await aberturas(s)).length === 2, "segunda abertura");
    const segunda = new URL((await aberturas(s))[1]);
    assert.equal(segunda.pathname, "/5583900000003");
    assert.match(segunda.searchParams.get("text"), /^Olá, Cris! 💜/);

    assert.deepEqual(chamadasIntegracoes(s, antes), [], "nem Evolution nem Meta");
    assert.deepEqual(
      s.backend.chamadas.slice(antes).filter(([mt]) => mt !== "GET"),
      [],
      "nenhuma escrita no backend",
    );
    await s.encerrar();
  });

  test("usa a mensagem padrão de aniversário das Configurações com {nome}; Cancelar e Esc voltam à lista; Fechar fecha tudo", async () => {
    const s = await novaSessao();
    s.backend.mensagensPadrao.push({
      id: "00000000-0000-4000-8000-00000000000a",
      titulo: "Feliz aniversário",
      conteudo: "Parabéns, {nome}! 🎂 Hoje tem 10% para você.",
    });
    await capturarAberturas(s);
    const { lista, antes } = await abrirAniversariantes(s);

    await lista.getByRole("button", { name: "Abrir WhatsApp de Ana Fictícia" }).click();
    const d = mensagemAniversario(s);
    const texto = d.getByLabel("Mensagem", { exact: true });
    await esperarAte(
      async () => (await texto.inputValue()) === "Parabéns, Ana! 🎂 Hoje tem 10% para você.",
      "mensagem padrão de aniversário preenchida",
    );
    assert.match(
      await d.getByRole("combobox", { name: "Mensagem padrão" }).innerText(),
      /Feliz aniversário/,
    );

    await d.getByRole("button", { name: "Cancelar" }).click();
    await esperarAte(async () => (await d.count()) === 0, "diálogo da mensagem fechado");
    await lista.getByRole("button", { name: "Abrir WhatsApp de Ana Fictícia" }).waitFor();

    await lista.getByRole("button", { name: "Abrir WhatsApp de Bia Fictícia" }).click();
    await d.getByLabel("Mensagem", { exact: true }).waitFor();
    await s.pagina.keyboard.press("Escape");
    await esperarAte(async () => (await d.count()) === 0, "Esc fecha só a mensagem");
    await lista.getByRole("button", { name: "Abrir WhatsApp de Bia Fictícia" }).waitFor();

    await lista.getByRole("button", { name: "Fechar" }).click();
    await esperarAte(async () => (await dialogo(s.pagina).count()) === 0, "tudo fechado");
    assert.deepEqual(await aberturas(s), [], "cancelar e fechar não abrem conversa");
    assert.deepEqual(chamadasIntegracoes(s, antes), []);
    await s.encerrar();
  });

  test("telefone inválido mostra o motivo e não abre diálogo nem conversa", async () => {
    const s = await novaSessao();
    await capturarAberturas(s);
    await s.contexto.route(
      (u) => u.pathname === `${PREFIXO_API}/api/v1/clientes`,
      (r) =>
        r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: [
              ...CLIENTES,
              cliente("65f1a2b3c4d5e6f7a8b9c0d9", "Dani Fictícia", "(83) 9999-1234", 1993),
            ],
          }),
        }),
    );
    const { lista, antes } = await abrirAniversariantes(s);
    const linha = lista.locator('[data-cliente-id="65f1a2b3c4d5e6f7a8b9c0d9"]');
    await linha.getByText(/^Sem WhatsApp válido: Parece um celular sem o nono dígito/).waitFor();
    const botao = linha.getByRole("button", { name: "Abrir WhatsApp de Dani Fictícia" });
    assert.match(await botao.getAttribute("title"), /^Telefone inválido para o WhatsApp: /);
    await botao.click();
    await s.pagina.getByText("Não é possível abrir o WhatsApp de Dani Fictícia").waitFor();
    assert.equal(await mensagemAniversario(s).count(), 0, "o diálogo da mensagem não abre");
    assert.deepEqual(await aberturas(s), []);
    assert.deepEqual(chamadasIntegracoes(s, antes), []);
    await s.encerrar();
  });
});

// ─── Mensagens padrão (Configurações) — base do diálogo wa.me ───────────────────────────────────────────────────────

describe("mensagens padrão das Configurações", () => {
  test("criar (prévia; duplo clique = 1 POST), validar, editar, título repetido (409), excluir com confirmação; o diálogo wa.me passa a oferecer a nova", async () => {
    const s = await novaSessao();
    await s.abrirConfiguracoes();
    await s.pagina.getByRole("tab", { name: "Mensagens de WhatsApp" }).click();
    const lista = s.pagina.getByRole("list", { name: "Mensagens padrão de WhatsApp" });
    await lista.getByText("Saudação").waitFor();
    const chamadasConfig = (metodo) =>
      s.backend.chamadas.filter(
        ([mt, c]) => mt === metodo && c.startsWith("/configuracoes/whatsapp/mensagens-padrao"),
      );

    // Validação local: nada vai ao backend.
    await s.pagina.getByRole("button", { name: "Nova mensagem" }).click();
    let ed = dialogo(s.pagina);
    await ed.getByRole("button", { name: "Salvar mensagem" }).click();
    await ed.getByText("Informe um título.").waitFor();
    await ed.getByText("Informe o texto da mensagem.").waitFor();
    assert.equal(chamadasConfig("POST").length, 0);

    await ed.getByLabel("Título").fill("Troca disponível");
    await ed.getByLabel("Mensagem").fill("Olá, {nome}! Sua troca já está disponível.");
    assert.equal(
      await ed.getByTestId("previa-mensagem-padrao").innerText(),
      "Olá, {nome}! Sua troca já está disponível.",
    );
    await ed.getByRole("button", { name: "Salvar mensagem" }).dblclick();
    await ed.waitFor({ state: "detached" });
    await lista.getByText("Troca disponível").waitFor();
    assert.equal(chamadasConfig("POST").length, 1, "duplo clique = um único POST");
    assert.deepEqual(chamadasConfig("POST")[0][3], {
      titulo: "Troca disponível",
      conteudo: "Olá, {nome}! Sua troca já está disponível.",
    });

    // Título repetido (o backend responde 409): erro exibido, editor continua aberto.
    await s.pagina.getByRole("button", { name: "Nova mensagem" }).click();
    ed = dialogo(s.pagina);
    await ed.getByLabel("Título").fill("SAUDAÇÃO");
    await ed.getByLabel("Mensagem").fill("Outro texto");
    await ed.getByRole("button", { name: "Salvar mensagem" }).click();
    await ed.getByText(/Já existe uma mensagem padrão/).waitFor();
    await ed.getByRole("button", { name: "Cancelar" }).click();
    await ed.waitFor({ state: "detached" });

    // Editar.
    await s.pagina.getByRole("button", { name: "Editar Troca disponível" }).click();
    ed = dialogo(s.pagina);
    assert.equal(await ed.getByLabel("Título").inputValue(), "Troca disponível");
    await ed.getByLabel("Mensagem").fill("Olá, {nome}! Sua troca foi liberada.");
    await ed.getByRole("button", { name: "Salvar mensagem" }).click();
    await ed.waitFor({ state: "detached" });
    const put = chamadasConfig("PUT");
    assert.equal(put.length, 1);
    assert.deepEqual(put[0][3], {
      titulo: "Troca disponível",
      conteudo: "Olá, {nome}! Sua troca foi liberada.",
    });
    await lista.getByText("Olá, {nome}! Sua troca foi liberada.").waitFor();

    // Excluir exige confirmação: cancelar não exclui.
    await s.pagina.getByRole("button", { name: "Excluir Saudação" }).click();
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
    assert.equal(chamadasConfig("DELETE").length, 0);
    await s.pagina.getByRole("button", { name: "Excluir Saudação" }).click();
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click();
    await lista.getByText("Saudação", { exact: true }).waitFor({ state: "detached" });
    assert.equal(chamadasConfig("DELETE").length, 1);

    // O diálogo do link wa.me usa o que está salvo (com o nome trocado).
    await s.abrirClientes();
    await s.pagina
      .getByRole("button", { name: "Abrir conversa no WhatsApp com Ana Fictícia" })
      .click();
    await s.pagina.getByRole("combobox", { name: "Mensagem padrão" }).click();
    await s.pagina.getByRole("option", { name: "Troca disponível" }).waitFor();
    assert.equal(await s.pagina.getByRole("option", { name: "Saudação" }).count(), 0);
    await s.pagina.getByRole("option", { name: "Troca disponível" }).click();
    assert.equal(
      await dialogo(s.pagina).getByLabel("Mensagem", { exact: true }).inputValue(),
      "Olá, Ana! Sua troca foi liberada.",
    );
    assert.deepEqual(chamadasIntegracoes(s), []);
    await s.encerrar();
  });
});
