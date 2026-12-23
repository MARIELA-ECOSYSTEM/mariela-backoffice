/**
 * Fase 22.8.9.9.4 (M3) — testes de interface da galeria de FOTOS do produto (cadastro, edição e detalhe).
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/galeria.ui.mjs
 *
 * Sobe o Vite com `VITE_USE_MOCK_API=false` e `VITE_API_URL` num caminho FICTÍCIO da própria origem; toda a API é
 * atendida por um backend falso em memória (produtos, galeria, uploads) e o "R2" é outro caminho falso da própria
 * origem (`/__r2_ficticio__/`), que confere método, cabeçalhos EXATOS, ausência de `Authorization` e tamanho.
 * Qualquer requisição para fora de `localhost` é abortada. Nada de R2 real, nada de rede externa. Dados sintéticos.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT_GALERIA ?? 5318);
const BASE = `http://localhost:${PORTA}`;
const PREFIXO_API = "/__api_ficticia__";
const API = `${BASE}${PREFIXO_API}/api/v1`;
const PREFIXO_R2 = "/__r2_ficticio__/";
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const PREFIXO_CONFIRMACOES = "mariela.backoffice.confirmacoes-midia.v1.";

/** PNG 1×1 válido (pré-visualização real). */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const arquivo = (nome, mimeType = "image/jpeg", buffer = PNG) => ({ name: nome, mimeType, buffer });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarAte(condicao, descricao, timeout = 15_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

// ─── Backend falso ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Fase 7 — todo produto fictício nasce com a variante "Preto" (`var-<id>`), dona das imagens. */
function varianteBase(produtoId, extra = {}) {
  return {
    id: `var-${produtoId}`,
    codVariante: `PRD-${produtoId}-PRETO`,
    cor: "Preto",
    quantidadeVariante: 0,
    midiaPrincipalId: null,
    tamanhos: [],
    ...extra,
  };
}

function produtoBase(id, extra = {}) {
  return {
    id,
    codProduto: `PRD-${id}`,
    nome: `Vestido Fictício ${id}`,
    descricao: "",
    categoria: "Vestidos",
    colecaoId: null,
    campanhaId: null,
    fornecedorId: null,
    aquisicaoId: null,
    custo: { unitario: 50, classificacao: "real", definidoEm: "2026-01-01T12:00:00.000Z" },
    precoVenda: 100,
    ehNovidade: false,
    ehPromocao: false,
    precoPromocional: null,
    quantidadeTotal: 0,
    estoqueZeradoEm: null,
    variantes: [varianteBase(id)],
    criadoEm: "2026-11-19T10:00:00.000Z",
    atualizadoEm: "2026-11-19T10:00:00.000Z",
    ...extra,
  };
}

function midiaImagem(produtoId, id, ordem, varianteId = `var-${produtoId}`) {
  return {
    id,
    tipo: "image",
    chave: `products/${produtoId}/${id}.jpg`,
    url: `https://midia.ficticia.test/products/${produtoId}/${id}.jpg`,
    contentType: "image/jpeg",
    tamanho: 1024,
    nomeOriginal: `${id}.jpg`,
    varianteId,
    ordem,
    criadoEm: "2026-11-19T10:00:00.000Z",
    criadoPor: "usr-ficticio",
  };
}

/** Vídeo do produto (fictício): nunca tem variante. */
function midiaVideo(produtoId, id, ordem) {
  return {
    ...midiaImagem(produtoId, id, ordem),
    tipo: "video",
    chave: `products/${produtoId}/${id}.mp4`,
    url: `https://midia.ficticia.test/products/${produtoId}/${id}.mp4`,
    contentType: "video/mp4",
    nomeOriginal: `${id}.mp4`,
    varianteId: null,
  };
}

function criarBackend() {
  const produtos = new Map();
  const galerias = new Map();
  const uploads = new Map();
  const chamadas = []; // [método, rota curta, corpo]
  const puts = []; // PUTs recebidos pelo "R2"
  const comportamentos = {
    criar: [],
    solicitar: [],
    confirmar: [],
    ordem: [],
    principal: [],
    remover: [],
    put: [],
  };
  const travas = { put: null, confirmar: null, principal: null, solicitar: null };
  let seq = 0;

  /** `principais`: varianteId → id da imagem marcada como principal. */
  function galeria(pid) {
    if (!galerias.has(pid)) galerias.set(pid, { midias: [], principais: new Map() });
    return galerias.get(pid);
  }
  const variantesDe = (pid) => produtos.get(pid)?.variantes ?? [varianteBase(pid)];
  const imagensDe = (g, vid) =>
    g.midias
      .filter((m) => m.tipo === "image" && m.varianteId === vid)
      .sort((a, b) => a.ordem - b.ordem);
  function principalDe(g, vid) {
    const imgs = imagensDe(g, vid);
    return (imgs.find((m) => m.id === g.principais.get(vid)) ?? imgs[0])?.id ?? null;
  }
  function resposta(pid) {
    const g = galeria(pid);
    const variantes = variantesDe(pid);
    const midias = [
      ...variantes.flatMap((v) => imagensDe(g, v.id)),
      ...g.midias.filter((m) => m.tipo === "video"),
    ];
    return {
      midias,
      variantes: variantes.map((v) => ({
        varianteId: v.id,
        midiaPrincipalId: principalDe(g, v.id),
      })),
    };
  }
  /** Produto como a API devolve: `midias` e a principal gravada em cada variante. */
  function produtoComGaleria(pid) {
    const p = produtos.get(pid);
    const g = galeria(pid);
    return {
      ...p,
      midias: resposta(pid).midias,
      variantes: p.variantes.map((v) => ({
        ...v,
        midiaPrincipalId: g.principais.get(v.id) ?? null,
      })),
    };
  }
  function semear(pid, n, extra = {}, { video = false } = {}) {
    produtos.set(pid, produtoBase(pid, extra));
    const g = galeria(pid);
    const vid = produtos.get(pid).variantes[0]?.id;
    for (let i = 0; i < n; i += 1) g.midias.push(midiaImagem(pid, `${pid}-m${i + 1}`, i, vid));
    if (video) g.midias.push(midiaVideo(pid, `${pid}-v1`, 0));
  }

  const json = (route, status, corpo, headers = {}) =>
    route.fulfill({
      status,
      contentType: "application/json",
      headers,
      body: JSON.stringify(corpo),
    });
  const erro = (route, status, code, message, headers) =>
    json(route, status, { statusCode: status, code, message, errors: [] }, headers);

  async function aplicarComportamento(route, fila) {
    const c = fila.shift();
    if (!c) return false;
    if (c.tipo === "abortar") {
      await route.abort("failed");
      return true;
    }
    if (c.tipo === "erro") {
      await erro(
        route,
        c.status,
        c.code ?? "ERRO_FICTICIO",
        c.message ?? `Erro fictício ${c.status}.`,
        c.headers,
      );
      return true;
    }
    fila.unshift(c); // comportamentos que gravam e depois falham são tratados por quem chama
    return false;
  }

  async function atenderR2(route) {
    const req = route.request();
    const uploadId = decodeURIComponent(new URL(req.url()).pathname.slice(PREFIXO_R2.length));
    const h = req.headers();
    const corpo = req.postDataBuffer() ?? Buffer.alloc(0);
    puts.push({
      uploadId,
      metodo: req.method(),
      contentType: h["content-type"],
      cacheControl: h["cache-control"],
      authorization: h["authorization"] ?? null,
      tamanho: corpo.length,
    });
    if (travas.put) await travas.put;
    const c = comportamentos.put.shift();
    if (c?.tipo === "erro") return route.fulfill({ status: c.status, body: "<Error/>" });
    const u = uploads.get(uploadId);
    if (
      !u ||
      req.method() !== "PUT" ||
      h["content-type"] !== u.contentType ||
      h["cache-control"] !== CACHE_CONTROL ||
      h["authorization"] ||
      corpo.length !== u.size
    ) {
      return route.fulfill({
        status: 403,
        body: "<Error><Code>SignatureDoesNotMatch</Code></Error>",
      });
    }
    u.recebido = true;
    return route.fulfill({ status: 200, body: "" });
  }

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
    const corpo = req.postData() ? JSON.parse(req.postData()) : null;
    chamadas.push([metodo, caminho, corpo]);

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
    if (metodo === "POST" && caminho === "/auth/logout") return json(route, 200, { data: null });
    if (metodo === "GET" && caminho === "/configuracoes") {
      return json(route, 200, {
        data: {
          loja: {},
          categorias: ["Vestidos", "Blusas"],
          tamanhos: ["P", "M"],
          cores: ["Preto", "Vinho"],
          atualizadoEm: "2026-11-19T10:00:00.000Z",
        },
      });
    }
    if (metodo === "POST" && caminho === "/produtos") {
      if (await aplicarComportamento(route, comportamentos.criar)) return;
      const id = `prod-novo-${(seq += 1)}`;
      produtos.set(
        id,
        produtoBase(id, {
          nome: corpo.nome,
          categoria: corpo.categoria,
          custo: { unitario: null, classificacao: "desconhecido", definidoEm: null },
          precoVenda: corpo.precoVenda,
          variantes: [],
        }),
      );
      return json(route, 201, { data: produtoComGaleria(id) });
    }
    let m = caminho.match(/^\/produtos\/([^/]+)$/);
    if (m && metodo === "GET") {
      return produtos.has(m[1])
        ? json(route, 200, { data: produtoComGaleria(m[1]) })
        : erro(route, 404, "NOT_FOUND", "Produto não encontrado.");
    }
    if (m && metodo === "PUT") {
      const p = { ...produtos.get(m[1]), ...corpo, atualizadoEm: new Date().toISOString() };
      produtos.set(m[1], p);
      return json(route, 200, { data: produtoComGaleria(m[1]) });
    }
    m = caminho.match(/^\/produtos\/([^/]+)\/midias\/uploads$/);
    if (m && metodo === "POST") {
      if (travas.solicitar) await travas.solicitar;
      if (await aplicarComportamento(route, comportamentos.solicitar)) return;
      const pid = m[1];
      const g = galeria(pid);
      const kind = corpo.kind === "video" ? "video" : "image";
      const varianteId = kind === "image" ? (corpo.varianteId ?? null) : null;
      if (kind === "image" && !variantesDe(pid).some((v) => v.id === varianteId)) {
        return json(route, 400, {
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Variante não encontrada neste produto.",
          errors: [{ field: "varianteId", message: "Variante não encontrada neste produto." }],
        });
      }
      const limite = kind === "video" ? 1 : 10;
      const atuais =
        kind === "video"
          ? g.midias.filter((x) => x.tipo === "video").length
          : imagensDe(g, varianteId).length;
      const reservas = [...uploads.values()].filter(
        (u) =>
          u.produtoId === pid &&
          u.kind === kind &&
          u.varianteId === varianteId &&
          !u.confirmado &&
          !u.substitui,
      ).length;
      if (!corpo.substituiMidiaId && atuais + reservas >= limite) {
        return erro(
          route,
          409,
          "CONFLICT",
          kind === "video"
            ? "Limite de 1 vídeo por produto atingido."
            : "Limite de 10 imagens por variante atingido.",
        );
      }
      const uploadId = `upl-${(seq += 1)}`;
      uploads.set(uploadId, {
        produtoId: pid,
        kind,
        varianteId,
        contentType: corpo.contentType,
        size: corpo.size,
        substitui: corpo.substituiMidiaId ?? null,
        recebido: false,
        confirmado: false,
      });
      return json(route, 200, {
        data: {
          uploadId,
          uploadUrl: `${BASE}${PREFIXO_R2}${uploadId}?X-Amz-Signature=ficticia`,
          method: "PUT",
          headers: { "Content-Type": corpo.contentType, "Cache-Control": CACHE_CONTROL },
          expiresIn: 600,
        },
      });
    }
    m = caminho.match(/^\/produtos\/([^/]+)\/midias\/uploads\/([^/]+)\/confirmacao$/);
    if (m && metodo === "POST") {
      const [, pid, uploadId] = m;
      if (travas.confirmar) await travas.confirmar;
      const g = galeria(pid);
      if (g.midias.some((x) => x.id === uploadId))
        return json(route, 201, {
          data: { ...resposta(pid), midia: g.midias.find((x) => x.id === uploadId) },
        });
      if (await aplicarComportamento(route, comportamentos.confirmar)) return;
      const u = uploads.get(uploadId);
      if (!u) return erro(route, 404, "NOT_FOUND", "Upload não encontrado para este produto.");
      if (!u.recebido)
        return erro(
          route,
          400,
          "VALIDATION_ERROR",
          "O arquivo não foi encontrado no armazenamento.",
        );
      const doEscopo =
        u.kind === "video"
          ? g.midias.filter((x) => x.tipo === "video")
          : imagensDe(g, u.varianteId);
      let ordem = doEscopo.reduce((a, x) => Math.max(a, x.ordem + 1), 0);
      if (u.substitui) {
        const antiga = g.midias.find((x) => x.id === u.substitui);
        if (!antiga)
          return erro(
            route,
            409,
            "CONFLICT",
            "A mídia a ser substituída não está mais na galeria.",
          );
        ordem = antiga.ordem;
        if (u.varianteId && g.principais.get(u.varianteId) === antiga.id)
          g.principais.set(u.varianteId, uploadId);
        g.midias = g.midias.filter((x) => x.id !== antiga.id);
      }
      if (corpo?.principal && u.varianteId) g.principais.set(u.varianteId, uploadId);
      const nova =
        u.kind === "video"
          ? midiaVideo(pid, uploadId, ordem)
          : midiaImagem(pid, uploadId, ordem, u.varianteId);
      g.midias.push(nova);
      u.confirmado = true;
      const c = comportamentos.confirmar[0];
      if (c?.tipo === "gravar-e-503") {
        comportamentos.confirmar.shift();
        return route.fulfill({ status: 503, contentType: "text/html", body: "<html>503</html>" });
      }
      return json(route, 201, { data: { ...resposta(pid), midia: nova } });
    }
    m = caminho.match(/^\/produtos\/([^/]+)\/midias$/);
    if (m && metodo === "GET") return json(route, 200, { data: resposta(m[1]) });
    m = caminho.match(/^\/produtos\/([^/]+)\/midias\/principal$/);
    if (m && metodo === "PUT") {
      if (travas.principal) await travas.principal;
      if (await aplicarComportamento(route, comportamentos.principal)) return;
      const g = galeria(m[1]);
      const midia = g.midias.find((x) => x.id === corpo.midiaId);
      if (midia?.varianteId) g.principais.set(midia.varianteId, midia.id);
      return json(route, 200, { data: resposta(m[1]) });
    }
    m = caminho.match(/^\/produtos\/([^/]+)\/midias\/ordem$/);
    if (m && metodo === "PUT") {
      if (await aplicarComportamento(route, comportamentos.ordem)) return;
      const g = galeria(m[1]);
      g.midias = g.midias.map((x) =>
        x.varianteId === corpo.varianteId ? { ...x, ordem: corpo.midiaIds.indexOf(x.id) } : x,
      );
      return json(route, 200, { data: resposta(m[1]) });
    }
    m = caminho.match(/^\/produtos\/([^/]+)\/midias\/([^/]+)$/);
    if (m && metodo === "DELETE") {
      if (await aplicarComportamento(route, comportamentos.remover)) return;
      const g = galeria(m[1]);
      const midia = g.midias.find((x) => x.id === m[2]);
      g.midias = g.midias.filter((x) => x.id !== m[2]);
      if (midia?.varianteId && g.principais.get(midia.varianteId) === m[2])
        g.principais.delete(midia.varianteId);
      return json(route, 200, { data: { ...resposta(m[1]), arquivoPendente: false } });
    }
    return json(route, 200, { data: [] });
  }

  const contar = (metodo, padrao) =>
    chamadas.filter(([mt, c]) => mt === metodo && padrao.test(c)).length;
  return {
    produtos,
    galerias,
    uploads,
    chamadas,
    puts,
    comportamentos,
    travas,
    semear,
    resposta,
    atender,
    atenderR2,
    contar,
  };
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
  // Aquecimento (pré-otimização de dependências do Vite): a tela de edição renderiza em duas cargas seguidas.
  let seguidas = 0;
  const limite = Date.now() + 240_000;
  while (seguidas < 2) {
    if (Date.now() > limite) throw new Error(`O Vite não estabilizou.\n${saida}`);
    const s = await novaSessao();
    s.backend.semear("prod-aquecimento", 0);
    try {
      await s.abrirEdicao("prod-aquecimento");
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

async function novaSessao({ registrosConfirmacao = {} } = {}) {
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
  await contexto.route(
    (u) => u.host === `localhost:${PORTA}` && u.pathname.startsWith(PREFIXO_R2),
    (r) => backend.atenderR2(r),
  );
  // Fase 22.8.9.9.6 (M4) — os arquivos de teste não são vídeos reais: quando `window.__duracaoTeste` está definido, um
  // `<video>` com URL `blob:` "lê os metadados" com essa duração (simula o navegador; só neste teste).
  await contexto.addInitScript(() => {
    const dur = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "duration");
    Object.defineProperty(HTMLMediaElement.prototype, "duration", {
      configurable: true,
      get() {
        return typeof window.__duracaoTeste === "number" &&
          String(this.getAttribute("src") ?? this.currentSrc ?? "").startsWith("blob:")
          ? window.__duracaoTeste
          : dur.get.call(this);
      },
    });
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      configurable: true,
      get() {
        return src.get.call(this);
      },
      set(v) {
        src.set.call(this, v);
        if (typeof window.__duracaoTeste === "number" && String(v).startsWith("blob:")) {
          setTimeout(() => this.onloadedmetadata?.(), 0);
        }
      },
    });
  });
  // Fase 22.8.9.9.6 (M4) — registra os atributos de todo <video> com URL https que entra na página (o player troca o
  // <video> pela mensagem de erro assim que a rede externa — bloqueada no teste — falha).
  await contexto.addInitScript(() => {
    window.__videosVistos = [];
    const ver = (v) => {
      const src = v.getAttribute("src") ?? "";
      if (src.startsWith("https:")) {
        window.__videosVistos.push({
          src,
          controls: v.controls,
          preload: v.preload,
          autoplay: v.autoplay,
        });
      }
    };
    new MutationObserver((mudancas) => {
      for (const m of mudancas)
        for (const n of m.addedNodes) {
          if (n instanceof HTMLVideoElement) ver(n);
          else if (n instanceof Element) n.querySelectorAll("video").forEach(ver);
        }
    }).observe(document, { childList: true, subtree: true });
  });
  // Conta as liberações de URLs `blob:` (pré-visualizações).
  await contexto.addInitScript(() => {
    window.__revogadas = [];
    const original = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u) => {
      window.__revogadas.push(u);
      original(u);
    };
  });
  let pagina = await contexto.newPage();
  const errosDePagina = [];
  pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
  await pagina.goto(`${BASE}${PREFIXO_API}/preparar`);
  await pagina.evaluate((registros) => {
    localStorage.setItem("mariela.accessToken", "token-ficticio-de-teste");
    for (const [k, v] of Object.entries(registros)) localStorage.setItem(k, v);
  }, registrosConfirmacao);
  return {
    backend,
    contexto,
    /** A página atual; trocá-la ("fechar e reabrir") registra os erros da nova também. */
    get pagina() {
      return pagina;
    },
    set pagina(nova) {
      pagina = nova;
      pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
    },
    async abrirEdicao(id) {
      await pagina.goto(`${BASE}/produtos/${id}/editar`);
      await pagina.getByText("Fotos por cor", { exact: true }).first().waitFor({ timeout: 60_000 });
      await pagina.getByLabel("Galeria de fotos do produto").waitFor({ timeout: 60_000 });
    },
    async encerrar() {
      const api = externas.filter((u) => /\/api\/|\/auth\//.test(u));
      await contexto.close();
      assert.deepEqual(api, [], "requisição de API para fora do backend fictício");
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

const entrada = (p) => p.getByTestId("entrada-fotos");
const itens = (p) => p.getByLabel("Fila de envio").locator("li");
/** Fase 7 — cartões da galeria da cor "Preto" (a variante padrão do produto fictício). */
const cartoes = (p) =>
  // `includeHidden`: com o diálogo de confirmação aberto o resto da página fica aria-hidden, e a lista continua lá.
  p.getByRole("list", { name: "Fotos de Preto", exact: true, includeHidden: true }).locator("li");
const idsNaGaleria = (p) =>
  cartoes(p).evaluateAll((els) => els.map((e) => e.getAttribute("data-midia-id")));
const esperarTexto = (p, t, timeout = 15_000) => p.getByText(t).first().waitFor({ timeout });
async function esperarEstados(p, estados, timeout = 20_000) {
  await esperarAte(
    async () =>
      JSON.stringify(
        await itens(p).evaluateAll((els) => els.map((e) => e.getAttribute("data-estado"))),
      ) === JSON.stringify(estados),
    `estados ${estados}`,
    timeout,
  );
}
const enviar = (p, n) =>
  p.getByRole("button", { name: `Enviar ${n} ${n === 1 ? "foto" : "fotos"}` }).click();

// ─── Seleção e pré-visualização ─────────────────────────────────────────────────────────────────────────────────────

describe("seleção e pré-visualização", () => {
  test("1, 2, 6. várias fotos de uma vez e seleção incremental; pré-visualização blob:, nome, formato e tamanho", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg"), arquivo("b.png", "image/png")]);
    await esperarAte(async () => (await itens(s.pagina).count()) === 2, "2 itens");
    await entrada(s.pagina).setInputFiles([arquivo("c.webp", "image/webp")]);
    await esperarAte(async () => (await itens(s.pagina).count()) === 3, "3 itens");
    const srcs = await itens(s.pagina)
      .locator("img")
      .evaluateAll((els) => els.map((e) => [e.getAttribute("src"), e.naturalWidth]));
    assert.ok(
      srcs.every(([src]) => src.startsWith("blob:")),
      "pré-visualização deve ser blob:",
    );
    await esperarAte(
      async () =>
        await itens(s.pagina)
          .locator("img")
          .evaluateAll((els) => els.every((e) => e.naturalWidth === 1)),
      "imagens carregadas",
    );
    await esperarTexto(s.pagina, "PNG ·");
    await esperarTexto(s.pagina, "WEBP ·");
    assert.equal(
      s.backend.contar("POST", /midias\/uploads$/),
      0,
      "seleção não pode pedir autorização",
    );
    await esperarTexto(s.pagina, "3 de 10 fotos");
    await s.encerrar();
  });

  test("3, 4, 5. formato inválido, arquivo acima de 5 MiB e limite de 10 recusados ANTES de qualquer requisição", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 8);
    await s.abrirEdicao("prod-a");
    await esperarTexto(s.pagina, "8 de 10 fotos de Preto");
    const grande = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    await entrada(s.pagina).setInputFiles([
      arquivo("anim.gif", "image/gif"),
      arquivo("grande.jpg", "image/jpeg", grande),
      arquivo("ok1.jpg"),
      arquivo("ok2.jpg"),
      arquivo("excedente.jpg"),
    ]);
    await esperarTexto(s.pagina, "3 arquivos não foram aceitos");
    for (const nome of ["anim.gif", "grande.jpg", "excedente.jpg"])
      await esperarTexto(s.pagina, nome);
    await esperarTexto(s.pagina, "excede 5 MB");
    await esperarTexto(s.pagina, "Limite de 10 fotos");
    assert.equal(await itens(s.pagina).count(), 2);
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), 0);
    await s.encerrar();
  });

  test("7. URLs blob: liberadas ao remover da fila e ao sair da tela", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg"), arquivo("b.jpg")]);
    await esperarAte(async () => (await itens(s.pagina).count()) === 2, "2 itens");
    const [srcA, srcB] = await itens(s.pagina)
      .locator("img")
      .evaluateAll((els) => els.map((e) => e.getAttribute("src")));
    await itens(s.pagina).first().getByRole("button", { name: "Remover" }).click();
    await esperarAte(
      async () => (await s.pagina.evaluate(() => window.__revogadas)).includes(srcA),
      "liberação ao remover",
    );
    await s.pagina.getByRole("link", { name: "Produtos" }).first().click(); // sai da tela (desmonta)
    await esperarAte(
      async () => (await s.pagina.evaluate(() => window.__revogadas)).includes(srcB),
      "liberação ao desmontar",
    );
    await s.encerrar();
  });
});

// ─── Envio ─────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("envio", () => {
  test("8, 9, 10, 12. várias fotos: uma por vez, progresso individual, cabeçalhos exatos; concluída só após a confirmação", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([
      arquivo("a.jpg"),
      arquivo("b.jpg"),
      arquivo("c.png", "image/png"),
    ]);
    let soltarPut;
    s.backend.travas.put = new Promise((r) => (soltarPut = r));
    await enviar(s.pagina, 3);
    await esperarEstados(s.pagina, ["enviando", "aguardando", "aguardando"]);
    assert.equal(
      await itens(s.pagina).first().getByRole("progressbar").count(),
      1,
      "barra de progresso individual",
    );
    assert.equal(s.backend.puts.length, 1, "um envio de cada vez");
    // Confirmação travada: a foto NÃO aparece como concluída antes da resposta.
    let soltarConfirmacao;
    s.backend.travas.confirmar = new Promise((r) => (soltarConfirmacao = r));
    s.backend.travas.put = null;
    soltarPut();
    await esperarEstados(s.pagina, ["confirmando", "aguardando", "aguardando"]);
    assert.equal(await cartoes(s.pagina).count(), 0);
    s.backend.travas.confirmar = null;
    soltarConfirmacao();
    await esperarEstados(s.pagina, ["concluida", "concluida", "concluida"]);
    await esperarAte(async () => (await cartoes(s.pagina).count()) === 3, "3 fotos na galeria");
    assert.deepEqual(
      s.backend.puts.map((x) => [x.metodo, x.contentType, x.cacheControl, x.authorization]),
      [
        ["PUT", "image/jpeg", CACHE_CONTROL, null],
        ["PUT", "image/jpeg", CACHE_CONTROL, null],
        ["PUT", "image/png", CACHE_CONTROL, null],
      ],
    );
    await s.pagina.getByLabel("Foto 1 de 3 (principal)").waitFor({ timeout: 15_000 });
    await s.encerrar();
  });

  test("11. uma foto falha (503 no armazenamento) sem afetar as outras; 'Tentar de novo' a reenvia", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg"), arquivo("b.jpg"), arquivo("c.jpg")]);
    s.backend.comportamentos.put.push({ tipo: "ok" }, { tipo: "erro", status: 503 });
    await enviar(s.pagina, 3);
    await esperarEstados(s.pagina, ["concluida", "falhou", "concluida"]);
    await esperarAte(async () => (await cartoes(s.pagina).count()) === 2, "2 fotos");
    await itens(s.pagina).nth(1).getByRole("button", { name: "Tentar de novo" }).click();
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["concluida", "concluida", "concluida"]);
    await esperarAte(async () => (await cartoes(s.pagina).count()) === 3, "3 fotos");
    await s.encerrar();
  });
});

// ─── Galeria: principal, ordem, substituição, remoção ──────────────────────────────────────────────────────────────

describe("gerenciamento da galeria", () => {
  test("13. foto principal muda SÓ depois da resposta do backend", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 3);
    await s.abrirEdicao("prod-a");
    await s.pagina.getByLabel("Foto 1 de 3 (principal)").waitFor({ timeout: 15_000 });
    let soltar;
    s.backend.travas.principal = new Promise((r) => (soltar = r));
    await s.pagina.getByRole("button", { name: "Tornar a foto 3 a principal" }).click();
    await dormir(500);
    assert.equal(
      await s.pagina.getByLabel("Foto 1 de 3 (principal)").count(),
      1,
      "mudou antes da resposta",
    );
    s.backend.travas.principal = null;
    soltar();
    await esperarTexto(s.pagina, "Foto principal de Preto atualizada.");
    assert.equal(await s.pagina.getByLabel("Foto 3 de 3 (principal)").count(), 1);
    await s.encerrar();
  });

  test("14, 15. reordenar persiste no backend; falha mantém a ordem salva, avisa e permite nova tentativa", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 3);
    await s.abrirEdicao("prod-a");
    await s.pagina.getByRole("button", { name: "Mover foto 1 para depois" }).click();
    await esperarAte(
      async () =>
        JSON.stringify(await idsNaGaleria(s.pagina)) ===
        JSON.stringify(["prod-a-m2", "prod-a-m1", "prod-a-m3"]),
      "nova ordem",
    );
    assert.deepEqual(
      s.backend.chamadas
        .filter(([m, c]) => m === "PUT" && c.endsWith("/ordem"))
        .map(([, , b]) => b),
      [{ varianteId: "var-prod-a", midiaIds: ["prod-a-m2", "prod-a-m1", "prod-a-m3"] }],
    );

    s.backend.comportamentos.ordem.push({
      tipo: "erro",
      status: 500,
      message: "Falha fictícia ao salvar a ordem.",
    });
    await s.pagina.getByRole("button", { name: "Mover foto 3 para antes" }).click();
    await esperarTexto(s.pagina, "A nova ordem não foi salva");
    assert.deepEqual(
      await idsNaGaleria(s.pagina),
      ["prod-a-m2", "prod-a-m1", "prod-a-m3"],
      "a ordem não salva foi mostrada como se estivesse salva",
    );
    await s.pagina.getByRole("button", { name: "Tentar salvar de novo" }).click();
    await esperarAte(
      async () =>
        JSON.stringify(await idsNaGaleria(s.pagina)) ===
        JSON.stringify(["prod-a-m2", "prod-a-m3", "prod-a-m1"]),
      "ordem salva na nova tentativa",
    );
    assert.equal(await s.pagina.getByText("A nova ordem não foi salva").count(), 0);
    await s.encerrar();
  });

  test("16, 17. substituição: não consome vaga, a antiga fica até a confirmação, herda posição e principal; falha preserva a antiga", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 10);
    await s.abrirEdicao("prod-a");
    await esperarTexto(s.pagina, "10 de 10 fotos de Preto");
    let soltar;
    s.backend.travas.confirmar = new Promise((r) => (soltar = r));
    await s.pagina.getByTestId("substituir-prod-a-m1").setInputFiles([arquivo("nova.jpg")]);
    await esperarEstados(s.pagina, ["confirmando"]);
    assert.ok(
      (await idsNaGaleria(s.pagina)).includes("prod-a-m1"),
      "a antiga sumiu antes da confirmação",
    );
    s.backend.travas.confirmar = null;
    soltar();
    await esperarEstados(s.pagina, ["concluida"]);
    await esperarAte(
      async () => !(await idsNaGaleria(s.pagina)).includes("prod-a-m1"),
      "antiga substituída",
    );
    const ids = await idsNaGaleria(s.pagina);
    assert.equal(ids.length, 10, "substituição não muda a quantidade");
    assert.match(ids[0], /^upl-/, "a nova herda a posição 1");
    await s.pagina.getByLabel("Foto 1 de 10 (principal)").waitFor({ timeout: 15_000 });

    s.backend.comportamentos.confirmar.push({
      tipo: "erro",
      status: 409,
      code: "CONFLICT",
      message: "A mídia a ser substituída não está mais na galeria.",
    });
    await s.pagina.getByTestId("substituir-prod-a-m2").setInputFiles([arquivo("outra.jpg")]);
    await esperarEstados(s.pagina, ["concluida", "falhou"]);
    await esperarTexto(s.pagina, "A mídia a ser substituída não está mais na galeria.");
    assert.ok(
      (await idsNaGaleria(s.pagina)).includes("prod-a-m2"),
      "falha da substituição removeu a antiga",
    );
    await s.encerrar();
  });

  test("18, 19. remoção pede confirmação, só some depois da resposta; falha mantém a foto", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 3);
    await s.abrirEdicao("prod-a");
    s.backend.comportamentos.remover.push({
      tipo: "erro",
      status: 500,
      message: "Falha fictícia ao remover.",
    });
    await s.pagina.getByRole("button", { name: "Remover a foto 2" }).click();
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
    await esperarTexto(s.pagina, "Falha fictícia ao remover.");
    assert.equal(await cartoes(s.pagina).count(), 3, "a foto sumiu apesar da falha");
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
    await esperarTexto(s.pagina, "Foto removida.");
    await esperarAte(async () => (await cartoes(s.pagina).count()) === 2, "2 fotos");
    assert.deepEqual(await idsNaGaleria(s.pagina), ["prod-a-m1", "prod-a-m3"]);
    await s.encerrar();
  });
});

// ─── Compatibilidade, cadastro e edição ─────────────────────────────────────────────────────────────────────────────

describe("compatibilidade, cadastro e edição", () => {
  test("20. Fase 7 — duas cores: galerias independentes (envio com a variante certa, principal e contagem por cor); detalhe mostra a cor de cada foto", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-cores", 2, {
      variantes: [
        varianteBase("prod-cores"),
        varianteBase("prod-cores", { id: "var-vinho", cor: "Vinho", codVariante: "V-VINHO" }),
      ],
    });
    await s.abrirEdicao("prod-cores");
    const vinho = s.pagina.getByRole("region", { name: "Fotos da cor Vinho" });
    await vinho.getByText("Vinho ainda não tem fotos.").waitFor({ timeout: 15_000 });
    assert.equal(await cartoes(s.pagina).count(), 2);
    await vinho.getByTestId("entrada-fotos").setInputFiles([arquivo("vinho.jpg")]);
    await vinho.getByRole("button", { name: "Enviar 1 foto" }).click();
    await esperarAte(
      async () =>
        (await s.pagina
          .getByRole("list", { name: "Fotos de Vinho", exact: true })
          .locator("li")
          .count()) === 1,
      "1 foto na galeria do Vinho",
    );
    const solicitacao = s.backend.chamadas.find(
      ([m, c]) => m === "POST" && /midias\/uploads$/.test(c),
    );
    assert.equal(solicitacao[2].varianteId, "var-vinho", "a foto foi enviada para a cor errada");
    assert.equal(await cartoes(s.pagina).count(), 2, "a galeria do Preto mudou");
    await s.pagina.goto(`${BASE}/produtos/prod-cores`);
    await s.pagina.getByRole("button", { name: "Ver foto 3 (Vinho)" }).waitFor({ timeout: 30_000 });
    await esperarTexto(s.pagina, "Capa do produto");
    await s.encerrar();
  });

  test("21. Fase 7 — produto sem cores: a edição orienta a cadastrar variantes; nada de envio de foto", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-sem-cor", 0, { variantes: [] });
    await s.abrirEdicao("prod-sem-cor");
    await esperarTexto(s.pagina, "Cadastre uma variante para enviar fotos.");
    assert.equal(await entrada(s.pagina).count(), 0);
    await s.encerrar();
  });

  test("22. Fase 7 — cadastro: sem seleção de fotos (elas são por cor); o produto é criado UMA vez", async () => {
    const s = await novaSessao();
    await s.pagina.goto(`${BASE}/produtos/novo`);
    await s.pagina.locator("#nome").waitFor({ timeout: 60_000 });
    await esperarTexto(s.pagina, "Cada cor do produto tem a sua galeria de fotos.");
    assert.equal(await entrada(s.pagina).count(), 0, "o cadastro ainda oferece fotos");
    await s.pagina.locator("#nome").fill("Vestido Novo Fictício");
    await s.pagina.locator("#categoria").click();
    await s.pagina.getByRole("option", { name: "Vestidos" }).click();
    await s.pagina.locator("#precoVenda").fill("120");
    await s.pagina.getByRole("button", { name: "Criar produto" }).click();
    await esperarAte(async () => s.backend.contar("POST", /^\/produtos$/) === 1, "produto criado");
    await dormir(500);
    assert.equal(s.backend.contar("POST", /^\/produtos$/), 1, "produto criado mais de uma vez");
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), 0, "envio sem foto escolhida");
    await s.encerrar();
  });

  test("23. edição: salvar os dados do produto e a galeria são independentes", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 2);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg")]);
    s.backend.comportamentos.solicitar.push({
      tipo: "erro",
      status: 503,
      code: "STORAGE_UNAVAILABLE",
      message: "Armazenamento indisponível (fictício).",
    });
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["falhou"]);
    await s.pagina.locator("#nome").fill("Nome Alterado Fictício");
    await s.pagina.getByRole("button", { name: "Salvar alterações" }).click();
    await esperarTexto(s.pagina, "Produto atualizado com sucesso.");
    assert.equal(s.backend.produtos.get("prod-a").nome, "Nome Alterado Fictício");
    assert.equal(
      s.backend.resposta("prod-a").midias.length,
      2,
      "a galeria mudou ao salvar o produto",
    );
    await s.encerrar();
  });
});

// ─── Pendências duráveis ────────────────────────────────────────────────────────────────────────────────────────────

function registroConfirmacao(produtoId, uploadId, confirmacao = {}) {
  return JSON.stringify({
    versao: 1,
    produtoId,
    uploadId,
    kind: "image",
    confirmacao,
    estado: "pendente",
    criadoEm: "2026-11-19T09:30:00.000Z",
  });
}

describe("confirmações pendentes", () => {
  test("24, 25. pendência de uma abertura anterior: aparece, nada é enviado sozinho; 'Verificar e confirmar' faz GET e depois POST com o MESMO uploadId e corpo", async () => {
    const s = await novaSessao({
      registrosConfirmacao: {
        [`${PREFIXO_CONFIRMACOES}upl-antigo`]: registroConfirmacao("prod-a", "upl-antigo", {
          principal: true,
        }),
      },
    });
    s.backend.semear("prod-a", 1);
    s.backend.uploads.set("upl-antigo", {
      produtoId: "prod-a",
      contentType: "image/jpeg",
      size: PNG.length,
      substitui: null,
      recebido: true,
      confirmado: false,
    });
    await s.abrirEdicao("prod-a");
    await esperarTexto(s.pagina, "Confirmações pendentes");
    await esperarTexto(s.pagina, "Confirmação sem resultado conclusivo");
    await dormir(1500);
    assert.equal(s.backend.contar("POST", /confirmacao$/), 0, "confirmação enviada sozinha");
    // Pendência bloqueia novo envio do produto até ser reconciliada.
    await entrada(s.pagina).setInputFiles([arquivo("x.jpg")]);
    await enviar(s.pagina, 1);
    await esperarTexto(s.pagina, "Há um envio deste produto aguardando confirmação");
    const antes = s.backend.chamadas.length;
    await s.pagina.getByRole("button", { name: "Verificar e confirmar" }).click();
    await esperarTexto(s.pagina, "Foto confirmada na galeria.");
    const depois = s.backend.chamadas.slice(antes).map(([m, c, b]) => [m, c, b]);
    const iGet = depois.findIndex(([m, c]) => m === "GET" && /\/midias$/.test(c));
    const iPost = depois.findIndex(([m, c]) => m === "POST" && /confirmacao$/.test(c));
    assert.ok(iGet >= 0 && iPost > iGet, "galeria não foi consultada antes");
    assert.equal(depois[iPost][1], "/produtos/prod-a/midias/uploads/upl-antigo/confirmacao");
    assert.deepEqual(depois[iPost][2], { principal: true });
    assert.equal(
      s.backend.contar("POST", /midias\/uploads$/),
      0,
      "nenhum upload novo na reconciliação",
    );
    await esperarAte(
      async () => (await s.pagina.getByText("Confirmações pendentes").count()) === 0,
      "pendência encerrada",
    );
    await esperarAte(
      async () => (await idsNaGaleria(s.pagina)).includes("upl-antigo"),
      "foto na galeria",
    );
    await s.encerrar();
  });

  test("24b. pendência cuja foto JÁ está na galeria é encerrada pela verificação de abertura (só GET)", async () => {
    const s = await novaSessao({
      registrosConfirmacao: {
        [`${PREFIXO_CONFIRMACOES}prod-a-m1`]: registroConfirmacao("prod-a", "prod-a-m1"),
      },
    });
    s.backend.semear("prod-a", 1);
    await s.abrirEdicao("prod-a");
    await esperarAte(
      async () =>
        (await s.pagina.evaluate(
          (k) => localStorage.getItem(k),
          `${PREFIXO_CONFIRMACOES}prod-a-m1`,
        )) === null,
      "registro removido",
    );
    assert.equal(s.backend.contar("POST", /confirmacao$/), 0);
    await s.encerrar();
  });

  test("26. falha ao gravar o registro: confirmação não enviada; 'Tentar confirmar de novo' usa o MESMO uploadId, sem novo envio", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await s.pagina.evaluate((prefixo) => {
      const original = Storage.prototype.setItem;
      window.__restaurar = () => (Storage.prototype.setItem = original);
      Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith(prefixo))
          throw new DOMException("cheio (teste)", "QuotaExceededError");
        return original.call(this, k, v);
      };
    }, PREFIXO_CONFIRMACOES);
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg")]);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["confirmacao_nao_enviada"]);
    await esperarTexto(s.pagina, "Por segurança, ela NÃO foi enviada");
    assert.equal(s.backend.contar("POST", /confirmacao$/), 0);
    await s.pagina.evaluate(() => window.__restaurar());
    await s.pagina.getByRole("button", { name: "Tentar confirmar de novo" }).click();
    await esperarEstados(s.pagina, ["concluida"]);
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), 1, "novo upload na retomada");
    assert.equal(s.backend.puts.length, 1, "arquivo reenviado na retomada");
    const confirmacoes = s.backend.chamadas
      .filter(([m, c]) => m === "POST" && /confirmacao$/.test(c))
      .map(([, c]) => c);
    assert.equal(confirmacoes.length, 1);
    assert.match(
      confirmacoes[0],
      new RegExp(`/uploads/${s.backend.puts[0].uploadId}/confirmacao$`),
    );
    await s.encerrar();
  });
});

// ─── Erros ─────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("erros", () => {
  test("27, 28, 29. 409, 429 (com Retry-After exibido) e falha de rede: falha clara por item, nada repetido sozinho", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg"), arquivo("b.jpg"), arquivo("c.jpg")]);
    s.backend.comportamentos.solicitar.push(
      { tipo: "erro", status: 409, code: "CONFLICT", message: "Limite fictício atingido." },
      {
        tipo: "erro",
        status: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Muitas solicitações (fictício).",
        headers: { "Retry-After": "37" },
      },
      { tipo: "abortar" },
    );
    await enviar(s.pagina, 3);
    await esperarEstados(s.pagina, ["falhou", "falhou", "falhou"]);
    await esperarTexto(s.pagina, "Limite fictício atingido.");
    await esperarTexto(s.pagina, "Muitas solicitações (fictício).");
    await esperarTexto(s.pagina, "Aguarde cerca de 37 s antes de tentar de novo.");
    await esperarTexto(s.pagina, "Não foi possível falar com o servidor.");
    const solicitacoes = s.backend.contar("POST", /midias\/uploads$/);
    await dormir(2000);
    assert.equal(
      s.backend.contar("POST", /midias\/uploads$/),
      solicitacoes,
      "repetição automática",
    );
    assert.equal(s.backend.puts.length, 0);
    await s.encerrar();
  });

  test("30. confirmação inconclusiva (gravou e respondeu 503): fica pendente; 'Verificar confirmação' encontra a foto pela galeria, sem novo POST", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    await s.abrirEdicao("prod-a");
    await entrada(s.pagina).setInputFiles([arquivo("a.jpg")]);
    s.backend.comportamentos.confirmar.push({ tipo: "gravar-e-503" });
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["confirmacao_pendente"]);
    await esperarTexto(s.pagina, "Não se sabe se a foto entrou na galeria.");
    await esperarTexto(s.pagina, "Confirmações pendentes");
    const confirmacoes = s.backend.contar("POST", /confirmacao$/);
    await itens(s.pagina).first().getByRole("button", { name: "Verificar confirmação" }).click();
    await esperarEstados(s.pagina, ["concluida"]);
    assert.equal(
      s.backend.contar("POST", /confirmacao$/),
      confirmacoes,
      "POST repetido apesar de a foto já estar na galeria",
    );
    await esperarAte(
      async () => (await s.pagina.getByText("Confirmações pendentes").count()) === 0,
      "pendência encerrada",
    );
    await s.encerrar();
  });
});

// ─── Fase 22.8.9.9.6 (M4) — vídeo do produto ──────────────────────────────────────────────────────────────────────

const MP4 = Buffer.from("conteudo-ficticio-de-video-mp4");
const videoMp4 = (nome = "video.mp4", buffer = MP4) => ({
  name: nome,
  mimeType: "video/mp4",
  buffer,
});
const entradaVideo = (p) => p.getByTestId("entrada-video");
const itensVideo = (p) => p.getByLabel("Envio de vídeo").locator("li");
const playerDoProduto = (p) =>
  p.getByLabel("Vídeo do produto").locator("video[aria-label^='Vídeo de']");
async function estadosVideo(p, estados, timeout = 20_000) {
  await esperarAte(
    async () =>
      JSON.stringify(
        await itensVideo(p).evaluateAll((els) => els.map((e) => e.getAttribute("data-estado"))),
      ) === JSON.stringify(estados),
    `estados do vídeo ${estados}`,
    timeout,
  );
}
const duracao = (p, s) => p.evaluate((v) => (window.__duracaoTeste = v), s);

describe("vídeo do produto (M4)", () => {
  test("1, 8, 9. vídeo válido: duração exibida, progresso, concluído só após a confirmação; player com a URL da galeria, sem autoplay", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 2);
    await s.abrirEdicao("prod-v");
    await esperarTexto(s.pagina, "Este produto ainda não tem vídeo.");
    await duracao(s.pagina, 12);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("desfile.mp4")]);
    await estadosVideo(s.pagina, ["aguardando"]);
    await esperarTexto(s.pagina, "MP4 ·");
    await esperarTexto(s.pagina, "· 12 s");
    let soltarPut;
    s.backend.travas.put = new Promise((r) => (soltarPut = r));
    let soltarConfirmacao;
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["enviando"]);
    assert.equal(await itensVideo(s.pagina).first().getByRole("progressbar").count(), 1);
    s.backend.travas.confirmar = new Promise((r) => (soltarConfirmacao = r));
    s.backend.travas.put = null;
    soltarPut();
    await estadosVideo(s.pagina, ["confirmando"]);
    assert.equal(await playerDoProduto(s.pagina).count(), 0, "vídeo apareceu antes da confirmação");
    s.backend.travas.confirmar = null;
    soltarConfirmacao();
    await estadosVideo(s.pagina, ["concluida"]);
    await esperarAte(
      async () =>
        (await s.pagina
          .getByLabel("Vídeo do produto")
          .locator("[data-midia-id^='upl-']")
          .count()) === 1,
      "vídeo confirmado",
    );
    const put = s.backend.puts.at(-1);
    assert.deepEqual(
      [put.metodo, put.contentType, put.cacheControl, put.authorization],
      ["PUT", "video/mp4", CACHE_CONTROL, null],
    );
    // O player usa a URL PÚBLICA da galeria, controles nativos, preload=metadata e nada de autoplay. Como a rede
    // externa está bloqueada no teste, o erro de reprodução vira mensagem clara.
    const vistos = await s.pagina.evaluate(() => window.__videosVistos);
    const doProduto = vistos.filter((v) => /\/products\/prod-v\/upl-\d+\.mp4$/.test(v.src));
    assert.ok(
      doProduto.length >= 1,
      `player não montado com a URL da galeria: ${JSON.stringify(vistos)}`,
    );
    for (const v of doProduto) {
      assert.match(v.src, /^https:\/\/midia\.ficticia\.test\/products\/prod-v\/upl-\d+\.mp4$/);
      assert.deepEqual([v.controls, v.preload, v.autoplay], [true, "metadata", false]);
    }
    await esperarTexto(s.pagina, "Não foi possível reproduzir o vídeo.");
    assert.equal(await cartoes(s.pagina).count(), 2, "as fotos foram afetadas");
    await s.encerrar();
  });

  test("2, 3, 4. formato inválido, acima de 15 MiB e acima de 30 s recusados ANTES de qualquer requisição", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 0);
    await s.abrirEdicao("prod-v");
    await entradaVideo(s.pagina).setInputFiles([
      { name: "clip.webm", mimeType: "video/webm", buffer: MP4 },
    ]);
    await esperarTexto(s.pagina, "Tipo de arquivo não permitido. Use: video/mp4.");
    await entradaVideo(s.pagina).setInputFiles([
      videoMp4("grande.mp4", Buffer.alloc(15 * 1024 * 1024 + 1)),
    ]);
    await esperarTexto(s.pagina, "excede 15 MB");
    await duracao(s.pagina, 45);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("longo.mp4")]);
    await esperarTexto(s.pagina, "O vídeo tem 45 s; o máximo é 30 s.");
    assert.equal(await itensVideo(s.pagina).count(), 0);
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), 0);
    await s.encerrar();
  });

  test("5, 19. um vídeo por vez: segundo arquivo recusado; 409 do backend (limite) vira falha clara", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 0);
    await s.abrirEdicao("prod-v");
    await duracao(s.pagina, 10);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("a.mp4")]);
    await estadosVideo(s.pagina, ["aguardando"]);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("b.mp4")]);
    await esperarTexto(s.pagina, "Já há um vídeo selecionado ou em envio para este produto.");
    assert.equal(await itensVideo(s.pagina).count(), 1);
    s.backend.comportamentos.solicitar.push({
      tipo: "erro",
      status: 409,
      code: "CONFLICT",
      message: "Limite de 1 vídeo por produto atingido.",
    });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    await esperarTexto(s.pagina, "Limite de 1 vídeo por produto atingido.");
    await s.encerrar();
  });

  test("6, 7. substituição: o vídeo anterior fica até a confirmação; falha na substituição preserva o anterior", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 1, {}, { video: true });
    await s.abrirEdicao("prod-v");
    await s.pagina.getByRole("button", { name: "Substituir vídeo" }).waitFor();
    await duracao(s.pagina, 20);
    s.backend.comportamentos.confirmar.push({
      tipo: "erro",
      status: 409,
      code: "CONFLICT",
      message: "A mídia a ser substituída não está mais na galeria.",
    });
    await entradaVideo(s.pagina).setInputFiles([videoMp4("novo.mp4")]);
    await s.pagina.getByRole("button", { name: "Enviar e substituir" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    assert.equal(
      await s.pagina.locator("[data-midia-id='prod-v-v1']").count(),
      1,
      "o vídeo anterior sumiu apesar da falha",
    );
    await itensVideo(s.pagina).first().getByRole("button", { name: "Remover" }).click();

    let soltar;
    s.backend.travas.confirmar = new Promise((r) => (soltar = r));
    await entradaVideo(s.pagina).setInputFiles([videoMp4("novo2.mp4")]);
    await s.pagina.getByRole("button", { name: "Enviar e substituir" }).click();
    await estadosVideo(s.pagina, ["confirmando"]);
    assert.equal(
      await s.pagina.locator("[data-midia-id='prod-v-v1']").count(),
      1,
      "o anterior sumiu antes da confirmação",
    );
    s.backend.travas.confirmar = null;
    soltar();
    await estadosVideo(s.pagina, ["concluida"]);
    await esperarAte(
      async () => (await s.pagina.locator("[data-midia-id='prod-v-v1']").count()) === 0,
      "anterior substituído",
    );
    assert.equal(
      s.backend.resposta("prod-v").midias.filter((x) => x.tipo === "video").length,
      1,
      "mais de um vídeo",
    );
    assert.equal(await cartoes(s.pagina).count(), 1, "as fotos foram afetadas");
    await s.encerrar();
  });

  test("10, 11. falha na solicitação (503) e no PUT ao armazenamento: falhou, nada muda na galeria", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 0);
    await s.abrirEdicao("prod-v");
    await duracao(s.pagina, 5);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("a.mp4")]);
    s.backend.comportamentos.solicitar.push({
      tipo: "erro",
      status: 503,
      code: "STORAGE_UNAVAILABLE",
      message: "Armazenamento indisponível (fictício).",
    });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    await esperarTexto(s.pagina, "Armazenamento indisponível (fictício).");
    await itensVideo(s.pagina).first().getByRole("button", { name: "Tentar de novo" }).click();
    s.backend.comportamentos.put.push({ tipo: "erro", status: 503 });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    assert.equal(s.backend.contar("POST", /confirmacao$/), 0, "confirmou sem o arquivo");
    assert.equal(s.backend.resposta("prod-v").midias.length, 0);
    await s.encerrar();
  });

  test("12, 13, 14, 15, 16. confirmação inconclusiva: pendente; recarregar e reabrir mantêm; nada automático; verificação pela galeria, mesmo uploadId", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 0);
    await s.abrirEdicao("prod-v");
    await duracao(s.pagina, 8);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("a.mp4")]);
    s.backend.comportamentos.confirmar.push({
      tipo: "erro",
      status: 503,
      code: "STORAGE_UNAVAILABLE",
      message: "Indisponível (fictício).",
    });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["confirmacao_pendente"]);
    const uploadId = s.backend.puts.at(-1).uploadId;
    // 13. recarregar
    await s.pagina.reload();
    await s.pagina.getByLabel("Galeria de fotos do produto").waitFor({ timeout: 60_000 });
    await esperarTexto(s.pagina, "Confirmações pendentes");
    await esperarTexto(s.pagina, "Vídeo ·");
    // 14. fechar e reabrir (nova página no mesmo perfil; o registro durável continua)
    const nova = await s.contexto.newPage();
    await s.pagina.close();
    s.pagina = nova;
    await s.abrirEdicao("prod-v");
    await esperarTexto(s.pagina, "Confirmações pendentes");
    await dormir(1500);
    const confirmacoesAntes = s.backend.contar("POST", /confirmacao$/);
    assert.equal(confirmacoesAntes, 1, "15: confirmação reenviada automaticamente");
    // Pendência bloqueia novo vídeo do produto.
    await entradaVideo(s.pagina).setInputFiles([videoMp4("outro.mp4")]);
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await esperarTexto(s.pagina, "Há um envio deste produto aguardando confirmação");
    const antes = s.backend.chamadas.length;
    await s.pagina.getByRole("button", { name: "Verificar e confirmar" }).click();
    await esperarTexto(s.pagina, "Vídeo confirmado na galeria.");
    const depois = s.backend.chamadas.slice(antes);
    const iGet = depois.findIndex(([m, c]) => m === "GET" && /\/midias$/.test(c));
    const iPost = depois.findIndex(([m, c]) => m === "POST" && /confirmacao$/.test(c));
    assert.ok(iGet >= 0 && iPost > iGet, "a galeria não foi consultada antes");
    assert.equal(
      depois[iPost][1],
      `/produtos/prod-v/midias/uploads/${uploadId}/confirmacao`,
      "16: outro uploadId",
    );
    assert.deepEqual(depois[iPost][2], {}, "16: outro corpo");
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), 1, "novo upload na recuperação");
    await esperarAte(
      async () => (await s.pagina.locator(`[data-midia-id='${uploadId}']`).count()) === 1,
      "vídeo na galeria",
    );
    await s.encerrar();
  });

  test("17, 18. remoção pede confirmação; falha mantém o vídeo; sucesso remove só depois da resposta", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 1, {}, { video: true });
    await s.abrirEdicao("prod-v");
    s.backend.comportamentos.remover.push({
      tipo: "erro",
      status: 500,
      message: "Falha fictícia ao remover o vídeo.",
    });
    await s.pagina.getByRole("button", { name: "Remover o vídeo" }).click();
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
    await esperarTexto(s.pagina, "Falha fictícia ao remover o vídeo.");
    assert.equal(await s.pagina.locator("[data-midia-id='prod-v-v1']").count(), 1);
    await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
    await esperarTexto(s.pagina, "Vídeo removido do produto.");
    await esperarTexto(s.pagina, "Este produto ainda não tem vídeo.");
    assert.equal(await cartoes(s.pagina).count(), 1, "a foto foi removida junto");
    await s.encerrar();
  });

  test("20, 21. 429 com Retry-After e falha de rede: mensagem clara, sem repetição e SEM logout", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 0);
    await s.abrirEdicao("prod-v");
    await duracao(s.pagina, 5);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("a.mp4")]);
    s.backend.comportamentos.solicitar.push({
      tipo: "erro",
      status: 429,
      code: "TOO_MANY_REQUESTS",
      message: "Muitas solicitações (fictício).",
      headers: { "Retry-After": "41" },
    });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    await esperarTexto(s.pagina, "Aguarde cerca de 41 s antes de tentar de novo.");
    await itensVideo(s.pagina).first().getByRole("button", { name: "Tentar de novo" }).click();
    s.backend.comportamentos.solicitar.push({ tipo: "abortar" });
    await s.pagina.getByRole("button", { name: "Enviar vídeo" }).click();
    await estadosVideo(s.pagina, ["falhou"]);
    await esperarTexto(s.pagina, "Não foi possível falar com o servidor.");
    const n = s.backend.contar("POST", /midias\/uploads$/);
    await dormir(1500);
    assert.equal(s.backend.contar("POST", /midias\/uploads$/), n, "repetição automática");
    assert.ok(s.pagina.url().endsWith("/produtos/prod-v/editar"), "saiu da tela (logout?)");
    assert.equal(
      await s.pagina.evaluate(() => localStorage.getItem("mariela.accessToken")),
      "token-ficticio-de-teste",
      "sessão encerrada por falha temporária",
    );
    await s.encerrar();
  });

  test("detalhe: player do vídeo da galeria; cadastro envia o vídeo depois de criar o produto", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-v", 1, {}, { video: true });
    await s.pagina.goto(`${BASE}/produtos/prod-v`);
    await esperarTexto(s.pagina, "Vídeo do produto");
    const v = s.pagina.locator("video[aria-label^='Vídeo de']").first();
    await v.waitFor({ timeout: 30_000 }).catch(() => undefined);
    await esperarTexto(s.pagina, "Não foi possível reproduzir o vídeo."); // rede externa bloqueada no teste
    const noDetalhe = await s.pagina.evaluate(() => window.__videosVistos);
    assert.ok(
      noDetalhe.some(
        (v) =>
          v.src.endsWith("/products/prod-v/prod-v-v1.mp4") &&
          v.controls &&
          v.preload === "metadata" &&
          !v.autoplay,
      ),
      `player do detalhe: ${JSON.stringify(noDetalhe)}`,
    );

    await s.pagina.goto(`${BASE}/produtos/novo`);
    await s.pagina.locator("#nome").waitFor({ timeout: 60_000 });
    await s.pagina.locator("#nome").fill("Vestido Com Vídeo");
    await s.pagina.locator("#categoria").click();
    await s.pagina.getByRole("option", { name: "Vestidos" }).click();
    await s.pagina.locator("#precoVenda").fill("120");
    await duracao(s.pagina, 9);
    await entradaVideo(s.pagina).setInputFiles([videoMp4("v.mp4")]);
    await estadosVideo(s.pagina, ["aguardando"]);
    assert.equal(
      s.backend.contar("POST", /midias\/uploads$/),
      0,
      "envio antes de o produto existir",
    );
    await s.pagina.getByRole("button", { name: "Criar produto" }).click();
    await estadosVideo(s.pagina, ["concluida"], 30_000);
    assert.equal(s.backend.contar("POST", /^\/produtos$/), 1);
    const kinds = s.backend.chamadas
      .filter(([m, c]) => m === "POST" && /midias\/uploads$/.test(c))
      .map(([, c, b]) => [c.split("/")[2], b.kind]);
    assert.deepEqual(kinds, [["prod-novo-1", "video"]], "ordem/produto dos envios");
    await s.encerrar();
  });
});

// ─── Fase 22.8.9.9.9 (M4.1) — fila isolada por produto; arquivo local ilegível ───────────────────────────────────────

/**
 * Troca de produto NA MESMA ROTA (`/produtos/A/editar` → `/produtos/B/editar`), sem passar pela lista e sem recarregar —
 * exatamente o cenário que revelou o achado na Fase 22.8.9.9.8 (o roteador reaproveita a tela).
 */
async function irPara(p, id) {
  await p.evaluate((rota) => {
    window.history.pushState(window.history.state, "", rota);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, `/produtos/${id}/editar`);
  await p
    .getByRole("heading", { name: `Editar Vestido Fictício ${id}`, exact: true })
    .waitFor({ timeout: 30_000 });
  await p.getByLabel("Galeria de fotos do produto").waitFor({ timeout: 30_000 });
  await dormir(500);
}

/**
 * O achado só aparece quando o produto de DESTINO já está em cache (visitado antes): aí a rota mostra B na hora, sem o
 * esqueleto de carregamento — e, sem a correção, reaproveita a tela de A. Abre B primeiro (fica em cache) e vai para A.
 */
async function abrirAComBEmCache(s) {
  await s.abrirEdicao("prod-b");
  await irPara(s.pagina, "prod-a");
}
const naoGet = (s, desde) => s.backend.chamadas.slice(desde).filter(([m]) => m !== "GET");
const botoesDeEnvio = (p) =>
  p.getByRole("button", { name: /^(Enviar \d+ fotos?|Enviar vídeo|Enviar e substituir)$/ }).count();
const registrosLocais = (p) =>
  p.evaluate(
    (pre) =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith(pre))
        .map((k) => JSON.parse(localStorage.getItem(k))),
    PREFIXO_CONFIRMACOES,
  );
const confirmacoesPara = (s) =>
  s.backend.chamadas
    .filter(([m, c]) => m === "POST" && /confirmacao$/.test(c))
    .map(([, c]) => c.split("/")[2]);

describe("M4.1 — a fila pertence a UM produto", () => {
  test("A → B na mesma rota: seleção de A (foto e vídeo) some de B, nada é enviado, B usa só a própria seleção; ao voltar, A está limpo", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    s.backend.semear("prod-b", 1);
    await abrirAComBEmCache(s);
    await entrada(s.pagina).setInputFiles([arquivo("de-a.jpg")]);
    await s.pagina.evaluate(() => (window.__duracaoTeste = 5));
    await entradaVideo(s.pagina).setInputFiles([arquivo("de-a.mp4", "video/mp4")]);
    await esperarAte(async () => (await itens(s.pagina).count()) === 1, "foto de A na fila");
    await esperarAte(async () => (await itensVideo(s.pagina).count()) === 1, "vídeo de A na fila");
    const previewsDeA = [
      await itens(s.pagina).locator("img").getAttribute("src"),
      await itensVideo(s.pagina).locator("video").getAttribute("src"),
    ];
    assert.equal(await botoesDeEnvio(s.pagina), 2, "A tem os dois botões de envio");
    const desde = s.backend.chamadas.length;

    await irPara(s.pagina, "prod-b");
    assert.equal(await itens(s.pagina).count(), 0, "a foto de A apareceu na tela de B");
    assert.equal(await itensVideo(s.pagina).count(), 0, "o vídeo de A apareceu na tela de B");
    assert.equal(await botoesDeEnvio(s.pagina), 0, "botão capaz de enviar a mídia de A para B");
    assert.equal(await s.pagina.getByText("de-a.jpg").count(), 0);
    assert.equal(await s.pagina.getByText("de-a.mp4").count(), 0);
    const revogadas = await s.pagina.evaluate(() => window.__revogadas);
    assert.ok(
      previewsDeA.every((u) => revogadas.includes(u)),
      "URLs blob: de A não liberadas",
    );
    assert.deepEqual(naoGet(s, desde), [], "POST/PUT durante a troca de rota");
    assert.deepEqual(s.backend.puts, [], "PUT ao armazenamento durante a troca de rota");

    // B aceita a PRÓPRIA seleção — e o envio vai para B, com o arquivo de B.
    await entrada(s.pagina).setInputFiles([arquivo("de-b.jpg")]);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["concluida"]);
    const solicitacoes = s.backend.chamadas.filter(
      ([m, c]) => m === "POST" && /\/midias\/uploads$/.test(c),
    );
    assert.deepEqual(
      solicitacoes.map(([, c, b]) => [c, b.fileName]),
      [["/produtos/prod-b/midias/uploads", "de-b.jpg"]],
      "a mídia de A foi enviada (ou B enviou para outro produto)",
    );

    // Volta para A: a seleção local de A foi descartada (nada enviado); a galeria de A é a do servidor.
    const antesDeVoltar = s.backend.chamadas.length;
    await irPara(s.pagina, "prod-a");
    assert.equal(await itens(s.pagina).count(), 0);
    assert.equal(await itensVideo(s.pagina).count(), 0);
    assert.equal(await cartoes(s.pagina).count(), 1);
    assert.deepEqual(naoGet(s, antesDeVoltar), []);
    assert.equal(s.backend.resposta("prod-a").midias.length, 1, "algo foi enviado para A");
    await s.encerrar();
  });

  test("A → B: o formulário mostra os dados de B (salvar nunca grava dados de A em B)", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 0);
    s.backend.semear("prod-b", 0);
    await abrirAComBEmCache(s);
    await s.pagina.locator("#nome").fill("Nome digitado em A (não salvo)");
    await irPara(s.pagina, "prod-b");
    assert.equal(await s.pagina.locator("#nome").inputValue(), "Vestido Fictício prod-b");
    await s.encerrar();
  });

  test("troca de produto com envio EM ANDAMENTO: o envio termina no produto de origem; a resposta tardia não altera a tela de B", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    s.backend.semear("prod-b", 1);
    await abrirAComBEmCache(s);
    let soltar;
    s.backend.travas.confirmar = new Promise((r) => (soltar = r));
    await entrada(s.pagina).setInputFiles([arquivo("de-a.jpg")]);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["confirmando"]);

    await irPara(s.pagina, "prod-b");
    const telaDeB = async () => ({
      fila: await itens(s.pagina).count(),
      galeria: await cartoes(s.pagina).count(),
      pendencias: await s.pagina.getByText("Confirmações pendentes").count(),
      envio: await botoesDeEnvio(s.pagina),
    });
    const antes = await telaDeB();
    s.backend.travas.confirmar = null;
    soltar(); // a resposta de A chega com a tela de B aberta
    await esperarAte(
      async () => s.backend.resposta("prod-a").midias.length === 2,
      "upload de A confirmado no servidor",
    );
    await dormir(1500);
    assert.deepEqual(await telaDeB(), antes, "a resposta tardia de A alterou a tela de B");
    assert.deepEqual(antes, { fila: 0, galeria: 1, pendencias: 0, envio: 0 });
    assert.equal(s.backend.resposta("prod-b").midias.length, 1, "B recebeu mídia de A");
    // A confirmação foi enviada UMA vez (nada é recriado), e para A.
    assert.deepEqual(confirmacoesPara(s), ["prod-a"]);
    // A operação confirmada é preservada: voltando para A, a foto nova está na galeria.
    await irPara(s.pagina, "prod-a");
    await esperarAte(async () => (await cartoes(s.pagina).count()) === 2, "2 fotos em A");
    await s.encerrar();
  });

  test("resposta tardia INCERTA (503) de A com B aberto: pendência durável fica vinculada a A, aparece só em A, nada é reenviado", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    s.backend.semear("prod-b", 1);
    await abrirAComBEmCache(s);
    let soltar;
    s.backend.travas.confirmar = new Promise((r) => (soltar = r));
    s.backend.comportamentos.confirmar.push({
      tipo: "erro",
      status: 503,
      code: "SERVICE_UNAVAILABLE",
    });
    await entrada(s.pagina).setInputFiles([arquivo("de-a.jpg")]);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["confirmando"]);
    const [registroAntes] = await registrosLocais(s.pagina);
    assert.equal(registroAntes?.produtoId, "prod-a");

    await irPara(s.pagina, "prod-b");
    s.backend.travas.confirmar = null;
    soltar();
    await esperarAte(
      async () => (await registrosLocais(s.pagina))[0]?.estado === "pendente",
      "registro durável pendente",
    );
    await dormir(1500);
    const registros = await registrosLocais(s.pagina);
    assert.equal(registros.length, 1);
    assert.equal(registros[0].produtoId, "prod-a", "a pendência mudou de produto");
    assert.equal(registros[0].uploadId, registroAntes.uploadId);
    assert.equal(
      await s.pagina.getByText("Confirmações pendentes").count(),
      0,
      "pendência de A na tela de B",
    );
    assert.equal(await itens(s.pagina).count(), 0);

    await irPara(s.pagina, "prod-a");
    await esperarTexto(s.pagina, "Confirmações pendentes");
    await s.pagina.getByLabel(`Pendência ${registroAntes.uploadId}`).waitFor({ timeout: 15_000 });
    assert.deepEqual(confirmacoesPara(s), ["prod-a"], "a confirmação foi reenviada sozinha");
    await s.encerrar();
  });

  test("falha de A que chega com B aberto é avisada (sem alterar a fila de B) — nunca descartada em silêncio", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    s.backend.semear("prod-b", 1);
    await abrirAComBEmCache(s);
    let soltar;
    s.backend.travas.confirmar = new Promise((r) => (soltar = r));
    s.backend.comportamentos.confirmar.push({
      tipo: "erro",
      status: 409,
      code: "CONFLICT",
      message: "Upload encerrado (fictício).",
    });
    await entrada(s.pagina).setInputFiles([arquivo("de-a.jpg")]);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["confirmando"]);
    await irPara(s.pagina, "prod-b");
    s.backend.travas.confirmar = null;
    soltar();
    await esperarTexto(
      s.pagina,
      'O envio de "de-a.jpg", iniciado em outro produto, não foi concluído',
    );
    assert.equal(await itens(s.pagina).count(), 0, "a falha de A entrou na fila de B");
    assert.deepEqual(await registrosLocais(s.pagina), []);
    await s.encerrar();
  });
});

describe("M4.1 — arquivo local ilegível ≠ falha de rede", () => {
  /** Arquivo REAL em disco (o Chrome recebe o CAMINHO): apagá-lo depois da seleção torna a leitura impossível. */
  function arquivoEmDisco(nome) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mariela-m41-"));
    const caminho = path.join(dir, nome);
    fs.writeFileSync(caminho, PNG);
    return { caminho, apagar: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  test("arquivo apagado ANTES do envio: 'Não foi possível ler o arquivo selecionado', nenhuma requisição, nenhum registro, sem logout", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    await s.abrirEdicao("prod-a");
    const f = arquivoEmDisco("sumiu.jpg");
    await entrada(s.pagina).setInputFiles(f.caminho);
    await esperarEstados(s.pagina, ["aguardando"]);
    f.apagar();
    const desde = s.backend.chamadas.length;
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["falhou"]);
    const texto = await itens(s.pagina).first().innerText();
    assert.match(texto, /Não foi possível ler o arquivo selecionado/);
    assert.doesNotMatch(texto, /falar com o servidor/);
    assert.equal(
      await itens(s.pagina).first().getByRole("button", { name: "Tentar de novo" }).count(),
      0,
    );
    assert.deepEqual(naoGet(s, desde), [], "requisição com arquivo ilegível");
    assert.deepEqual(await registrosLocais(s.pagina), []);
    assert.match(new URL(s.pagina.url()).pathname, /\/produtos\/prod-a\/editar$/, "logout");
    await s.encerrar();
  });

  test("arquivo apagado DURANTE o envio (depois da autorização): erro de leitura (não rede nem recusa do armazenamento); nada é gravado; sem confirmação", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    await s.abrirEdicao("prod-a");
    const f = arquivoEmDisco("sumiu-no-meio.jpg");
    await entrada(s.pagina).setInputFiles(f.caminho);
    let soltar;
    s.backend.travas.solicitar = new Promise((r) => (soltar = r));
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["solicitando"]);
    f.apagar(); // o arquivo some entre a autorização e o PUT
    s.backend.travas.solicitar = null;
    soltar();
    await esperarEstados(s.pagina, ["falhou"]);
    const texto = await itens(s.pagina).first().innerText();
    assert.match(texto, /Não foi possível ler o arquivo selecionado/);
    assert.doesNotMatch(texto, /armazenamento recusou|falar com o servidor/);
    // No Chrome, o PUT de um arquivo que sumiu sai com o corpo INCOMPLETO (ou nem sai): o armazenamento recusa e nada
    // é gravado — o upload nunca é marcado como recebido.
    const [upload] = [...s.backend.uploads.values()];
    assert.equal(upload?.recebido, false, "o armazenamento aceitou um arquivo ilegível");
    assert.ok(
      s.backend.puts.every((x) => x.tamanho < upload.size),
      `PUT completo de um arquivo apagado: ${JSON.stringify(s.backend.puts)}`,
    );
    assert.deepEqual(confirmacoesPara(s), []);
    assert.deepEqual(await registrosLocais(s.pagina), []);
    await s.encerrar();
  });

  test("falha de REDE real no PUT (conexão interrompida, arquivo legível) continua com a mensagem de conexão", async () => {
    const s = await novaSessao();
    s.backend.semear("prod-a", 1);
    await s.abrirEdicao("prod-a");
    const f = arquivoEmDisco("legivel.jpg");
    await s.contexto.route(
      (u) => u.pathname.startsWith(PREFIXO_R2),
      (r) => r.abort("connectionreset"),
    );
    await entrada(s.pagina).setInputFiles(f.caminho);
    await enviar(s.pagina, 1);
    await esperarEstados(s.pagina, ["falhou"]);
    const texto = await itens(s.pagina).first().innerText();
    assert.match(texto, /Não foi possível falar com o servidor/);
    assert.doesNotMatch(texto, /ler o arquivo/);
    assert.equal(
      await itens(s.pagina).first().getByRole("button", { name: "Tentar de novo" }).count(),
      1,
    );
    f.apagar();
    await s.encerrar();
  });
});
