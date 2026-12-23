/**
 * Aquisições (spec v3, seção 13) — testes de INTERFACE da foto do item da venda, no app real (React, roteador, React
 * Query, cliente HTTP) rodando no Vite local e dirigido pelo Chrome do sistema via Playwright. Substitui a suíte da
 * Fase 7.1 (cópia reduzida por venda, `fotoSnapshot`, removida): o backend RESOLVE `foto` na leitura — a fotografia
 * principal ATUAL do produto ou, depois da exclusão física, a foto histórica preservada (`historico/…`).
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/foto-venda.ui.mjs
 *
 * Isolamento — NENHUMA chamada real: a API é um backend FALSO em memória num caminho fictício da própria origem, e as
 * imagens são servidas por outro caminho fictício (`/__midia_ficticia__/...`), o que permite verificar EXATAMENTE quais
 * arquivos o navegador pediu. Qualquer requisição para fora de `localhost` é abortada e reprova o teste.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT_FOTO_VENDA ?? 5323);
const BASE = `http://localhost:${PORTA}`;
const PREFIXO_API = "/__api_ficticia__";
const API = `${BASE}${PREFIXO_API}/api/v1`;
const PREFIXO_MIDIA = "/__midia_ficticia__";
const MIDIA = `${BASE}${PREFIXO_MIDIA}`;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarAte(condicao, descricao, timeout = 15_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

/** PNG 1×1 real (o navegador decodifica; o tipo do arquivo não importa para a tela). */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==",
  "base64",
);

// ─── Dados fictícios ───────────────────────────────────────────────────────────────────────────────────────────────

const VENDA = "65f1a2b3c4d5e6f7a8b90001";
const VENDA_ANTIGA = "65f1a2b3c4d5e6f7a8b90002";
/** Principal ATUAL da galeria de cada produto (o que o backend devolve enquanto o produto existe). */
const URL_CAPA_AZUL = `${MIDIA}/products/p1/capa-azul.png`;
const URL_CAPA_PRETA = `${MIDIA}/products/p2/capa-preta.png`;
/** Foto histórica de um produto excluído fisicamente (versão excluída, ajuste A-1). */
const URL_HISTORICA = `${MIDIA}/historico/p3-v7.webp`;
/** Arquivo que não existe mais no storage. */
const URL_QUEBRADA = `${MIDIA}/products/p4/quebrada.png`;

function item(id, nome, cor, foto) {
  return {
    id,
    produtoId: `prod-${id}`,
    codProduto: "PRD-0001",
    nome,
    categoria: "Vestidos",
    varianteId: `var-${id}`,
    codVariante: `PRD-0001-${id.toUpperCase()}`,
    cor,
    tamanho: "M",
    foto,
    quantidade: 1,
    precoOriginal: 100,
    precoPraticado: 100,
    emPromocao: false,
    descontoItem: 0,
    subtotal: 100,
    quantidadeDevolvida: 0,
  };
}

function venda(id, codigo, itens) {
  const agora = "2026-12-10T14:00:00.000Z";
  const total = itens.length * 100;
  return {
    id,
    codigo,
    numero: codigo.replace(/\D/g, ""),
    dataVenda: agora,
    clienteId: null,
    clienteNome: "Consumidor final",
    vendedorId: null,
    vendedorNome: "Vendedora Fictícia",
    caixaId: null,
    caixaCodigo: "CX-TESTE",
    totalItens: itens.length,
    valorBruto: total,
    descontoPromocional: 0,
    descontoVenda: 0,
    descontoTotal: 0,
    valorFinal: total,
    valorPago: total,
    valorPendente: 0,
    valorDevolvido: 0,
    temPromocao: false,
    temDesconto: false,
    formaPagamento: "PIX",
    status: "concluida",
    observacao: "",
    itens,
    pagamentos: [{ id: "pag-1", forma: "PIX", valor: total, dataPagamento: agora, parcelas: 1 }],
    parcelas: [],
    historico: [
      {
        dataHora: agora,
        tipo: "criacao",
        descricao: "Venda registrada (fictícia)",
        autor: "Teste",
      },
    ],
    cancelamentos: [],
    restauracaoEstoque: {
      status: "nao_aplicavel",
      totalItens: 0,
      concluidos: 0,
      pendentes: 0,
      requerIntervencao: 0,
      indeterminados: 0,
    },
  };
}

function criarBackend() {
  const vendas = new Map([
    [
      VENDA,
      venda(VENDA, "VND-2026-12-10-000101", [
        item("item-azul", "Vestido Azul Fictício", "Azul", URL_CAPA_AZUL),
        item("item-preta", "Vestido Preto Fictício", "Preto", URL_CAPA_PRETA),
        item("item-excluido", "Saia Excluída Fictícia", "Azul", URL_HISTORICA),
        item("item-sem-foto", "Blusa Sem Foto Fictícia", "Verde", null),
        item("item-quebrada", "Blusa Quebrada Fictícia", "Rosa", URL_QUEBRADA),
      ]),
    ],
    [
      VENDA_ANTIGA,
      venda(VENDA_ANTIGA, "VND-2025-05-01-000007", [
        item("item-antigo", "Blusa Antiga Fictícia", null, null),
      ]),
    ],
  ]);
  const json = (route, status, corpo) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });

  async function atender(route) {
    const url = new URL(route.request().url());
    if (url.pathname === `${PREFIXO_API}/preparar`) {
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>p</title>ok",
      });
    }
    const caminho = url.pathname.slice(`${PREFIXO_API}/api/v1`.length);
    const metodo = route.request().method();
    if (metodo === "GET" && caminho === "/auth/me") {
      return json(route, 200, {
        data: {
          id: "usr",
          codigo: "USR-9999",
          nome: "Admin Fictício",
          email: "a@ficticio.test",
          tipo: "ADMIN",
          ativo: true,
        },
      });
    }
    const m = caminho.match(/^\/vendas\/([^/]+)$/);
    if (metodo === "GET" && m) {
      const alvo = vendas.get(m[1]);
      return alvo
        ? json(route, 200, { data: alvo })
        : json(route, 404, {
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Venda não encontrada.",
          });
    }
    return json(route, 200, { data: [] });
  }
  return { atender };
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
  // Aquecimento (pré-otimização de dependências do Vite): a tela precisa renderizar em duas cargas seguidas.
  let seguidas = 0;
  const limite = Date.now() + 240_000;
  while (seguidas < 2) {
    if (Date.now() > limite) throw new Error(`O Vite não estabilizou.\n${saida}`);
    const s = await novaSessao();
    try {
      await s.abrirVenda(VENDA);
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

async function novaSessao(viewport = { width: 1366, height: 1000 }) {
  const backend = criarBackend();
  const contexto = await navegador.newContext({ viewport });
  const externas = [];
  /** Caminhos de mídia pedidos pelo navegador, na ordem. */
  const midias = [];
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
  await contexto.route(
    (u) => u.host === `localhost:${PORTA}` && u.pathname.startsWith(PREFIXO_MIDIA),
    (route) => {
      const caminho = new URL(route.request().url()).pathname;
      midias.push(caminho);
      // Arquivo que NÃO existe mais no storage.
      if (/quebrada\.png$/.test(caminho)) {
        return route.fulfill({ status: 404, contentType: "text/plain", body: "não existe" });
      }
      return route.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 });
    },
  );
  const pagina = await contexto.newPage();
  const errosDePagina = [];
  pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
  await pagina.goto(`${BASE}${PREFIXO_API}/preparar`);
  await pagina.evaluate(() =>
    localStorage.setItem("mariela.accessToken", "token-ficticio-de-teste"),
  );
  return {
    contexto,
    pagina,
    midias,
    async abrirVenda(id) {
      await pagina.goto(`${BASE}/vendas/${id}`);
      await pagina.getByText("Itens da venda").waitFor({ timeout: 60_000 });
    },
    linha(nome) {
      return pagina.locator("div.flex-wrap.rounded-xl.border.px-3", {
        has: pagina.getByText(nome, { exact: true }),
      });
    },
    async encerrar() {
      const api = externas.filter((u) => /\/api\/|\/auth\//.test(u));
      await contexto.close();
      assert.deepEqual(externas, [], `requisição para fora do localhost: ${api.join(", ")}`);
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

const caminho = (url) => new URL(url).pathname;

// ─── Testes ────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("Aquisições — foto do item da venda resolvida na leitura (Backoffice)", () => {
  test("miniatura da principal ATUAL de cada produto; nenhuma cópia por venda é pedida", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda(VENDA);
      const azul = s.linha("Vestido Azul Fictício").getByTestId("foto-item-venda-miniatura");
      const preta = s.linha("Vestido Preto Fictício").getByTestId("foto-item-venda-miniatura");
      await azul.waitFor();
      assert.equal(await azul.getAttribute("src"), URL_CAPA_AZUL);
      assert.equal(await preta.getAttribute("src"), URL_CAPA_PRETA);
      await esperarAte(
        () =>
          s.midias.includes(caminho(URL_CAPA_AZUL)) && s.midias.includes(caminho(URL_CAPA_PRETA)),
        "miniaturas carregadas",
      );
      assert.equal(await azul.evaluate((img) => img.complete && img.naturalWidth > 0), true);
      assert.equal(
        s.midias.some((p) => p.includes("/sales-snapshots/")),
        false,
        `cópia por venda pedida: ${s.midias.join(", ")}`,
      );
    } finally {
      await s.encerrar();
    }
  });

  test("produto excluído: miniatura da foto HISTÓRICA preservada, com ampliação", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda(VENDA);
      const historica = s.linha("Saia Excluída Fictícia").getByTestId("foto-item-venda-miniatura");
      await historica.waitFor();
      assert.equal(await historica.getAttribute("src"), URL_HISTORICA);
      await s.pagina
        .getByRole("button", { name: "Ampliar foto de Saia Excluída Fictícia — Azul" })
        .click();
      const dialogo = s.pagina.getByRole("dialog", { name: "Saia Excluída Fictícia" });
      const ampliada = dialogo.getByTestId("foto-item-venda-ampliada");
      await ampliada.waitFor();
      assert.equal(await ampliada.getAttribute("src"), URL_HISTORICA);
      await dialogo.getByText("fotografia principal do produto").waitFor();
      await s.pagina.keyboard.press("Escape");
      await dialogo.waitFor({ state: "hidden" });
    } finally {
      await s.encerrar();
    }
  });

  test("item sem foto (inclusive venda antiga): fallback, sem pedir imagem nem oferecer ampliação", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda(VENDA);
      await s.pagina
        .getByRole("img", { name: "Blusa Sem Foto Fictícia — Verde (sem foto)" })
        .waitFor();
      assert.equal(await s.linha("Blusa Sem Foto Fictícia").locator("img").count(), 0);
      assert.equal(
        await s
          .linha("Blusa Sem Foto Fictícia")
          .getByRole("button", { name: /Ampliar foto/ })
          .count(),
        0,
      );
      await s.abrirVenda(VENDA_ANTIGA);
      await s.pagina
        .getByRole("img", { name: "Blusa Antiga Fictícia — cor única (sem foto)" })
        .waitFor();
      assert.equal(await s.pagina.getByRole("button", { name: /Ampliar foto/ }).count(), 0);
    } finally {
      await s.encerrar();
    }
  });

  test("falha ao carregar a imagem (arquivo indisponível): fallback no lugar da miniatura, tela intacta", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda(VENDA);
      await s.pagina
        .getByRole("img", { name: "Blusa Quebrada Fictícia — Rosa (imagem indisponível)" })
        .waitFor();
      assert.equal(
        await s.linha("Blusa Quebrada Fictícia").getByTestId("foto-item-venda-miniatura").count(),
        0,
      );
      assert.ok(s.midias.includes(caminho(URL_QUEBRADA)));
      assert.equal(
        await s.linha("Vestido Azul Fictício").getByTestId("foto-item-venda-miniatura").count(),
        1,
      );
    } finally {
      await s.encerrar();
    }
  });

  test("responsividade: no celular (390 px) a miniatura e a ampliação cabem na tela, sem rolagem horizontal", async () => {
    const s = await novaSessao({ width: 390, height: 844 });
    try {
      await s.abrirVenda(VENDA);
      const miniatura = s.linha("Vestido Azul Fictício").getByTestId("foto-item-venda-miniatura");
      await miniatura.waitFor();
      const caixa = await miniatura.boundingBox();
      assert.ok(
        caixa && caixa.width >= 60 && caixa.width <= 70,
        `miniatura ${JSON.stringify(caixa)}`,
      );
      const larguraDocumento = await s.pagina.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(larguraDocumento <= 390, `rolagem horizontal: ${larguraDocumento}px`);
      await s.pagina
        .getByRole("button", { name: "Ampliar foto de Vestido Azul Fictício — Azul" })
        .click();
      const ampliada = s.pagina.getByRole("dialog").getByTestId("foto-item-venda-ampliada");
      await ampliada.waitFor();
      await esperarAte(
        async () => (await ampliada.evaluate((img) => img.complete)) === true,
        "ampliada carregada",
      );
      const area = await ampliada.boundingBox();
      assert.ok(
        area && area.x >= 0 && area.x + area.width <= 390,
        `ampliada fora da tela: ${JSON.stringify(area)}`,
      );
    } finally {
      await s.encerrar();
    }
  });
});
