/**
 * Etapa 6.1 — testes de INTERFACE do endereço do cliente no app real (React, roteador, React Query, cliente HTTP)
 * rodando no Vite local e dirigido pelo Chrome do sistema via Playwright.
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/endereco-cliente.ui.mjs
 *
 * Isolamento — NENHUMA chamada real: o Vite sobe com `VITE_USE_MOCK_API=false` e `VITE_API_URL` num caminho FICTÍCIO
 * da própria origem; a API é atendida por um backend FALSO em memória que aplica as mesmas regras de endereço da API
 * (`EnderecoClienteDto`): cidade e UF obrigatórias quando há endereço, UF válida, CEP de 8 dígitos, PUT completo
 * (endereço ausente/null remove). Qualquer requisição para fora de `localhost` é abortada e reprova o teste.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT_ENDERECO ?? 5321);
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

const ANA = "65f1a2b3c4d5e6f7a8b9c0a1";
const BIA = "65f1a2b3c4d5e6f7a8b9c0a2";
const ENDERECO_ANA = {
  cidade: "João Pessoa",
  estado: "PB",
  bairro: "Tambaú",
  logradouro: "Av. Almirante Tamandaré",
  numero: "100",
  cep: "58039-010",
  complemento: "Apto 201",
};

function cliente(id, nome, telefone, endereco) {
  return {
    id,
    codigo: `CLI-${id.slice(-4)}`,
    nome,
    foto: null,
    telefone,
    dataNascimento: null,
    observacao: "",
    endereco,
    criadoEm: "2025-01-10T12:00:00.000Z",
    atualizadoEm: "2025-01-10T12:00:00.000Z",
    compras: 0,
    totalComprado: 0,
    ultimaCompra: null,
  };
}

// ─── Backend FALSO (mesmas regras de endereço da API) ──────────────────────────────────────────────────────────────

const UFS = new Set(
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" "),
);

function validarEndereco(valor) {
  if (valor === undefined || valor === null) return { erros: [], endereco: null };
  const t = (c) => (typeof valor[c] === "string" ? valor[c].trim() : "");
  const erros = [];
  const cidade = t("cidade");
  const estado = t("estado").toUpperCase();
  const cep = t("cep");
  if (!cidade)
    erros.push({
      field: "endereco.cidade",
      message: "Cidade é obrigatória quando o endereço é informado.",
    });
  if (!estado)
    erros.push({
      field: "endereco.estado",
      message: "Estado é obrigatório quando o endereço é informado.",
    });
  else if (!UFS.has(estado))
    erros.push({ field: "endereco.estado", message: "Estado deve ser uma UF válida (ex.: PB)." });
  if (cep && !/^\d{5}-?\d{3}$/.test(cep))
    erros.push({ field: "endereco.cep", message: "CEP inválido. Use 8 dígitos (ex.: 58000-000)." });
  const opc = (c) => t(c) || null;
  const digitos = cep.replace(/\D/g, "");
  return {
    erros,
    endereco: {
      cidade,
      estado,
      bairro: opc("bairro"),
      logradouro: opc("logradouro"),
      numero: opc("numero"),
      cep: cep ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : null,
      complemento: opc("complemento"),
    },
  };
}

function criarBackend() {
  const chamadas = []; // [método, caminho, corpo]
  const clientes = [
    cliente(ANA, "Ana Fictícia", "83900000011", { ...ENDERECO_ANA }),
    cliente(BIA, "Bia Fictícia", "83900000012", null),
  ];
  /** Respostas forçadas (simulam a API recusando algo que o formulário aceitou). */
  const falhas = { proxima: null };

  const json = (route, status, corpo) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });

  async function atender(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === `${PREFIXO_API}/preparar`) {
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>p</title>ok",
      });
    }
    const caminho = url.pathname.slice(`${PREFIXO_API}/api/v1`.length);
    const metodo = req.method();
    const corpo = req.postData() ? JSON.parse(req.postData()) : null;
    chamadas.push([metodo, caminho, corpo]);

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
    if (metodo === "GET" && caminho === "/clientes") return json(route, 200, { data: clientes });

    if (
      (metodo === "POST" && caminho === "/clientes") ||
      (metodo === "PUT" && caminho.startsWith("/clientes/"))
    ) {
      if (falhas.proxima) {
        const { status, corpo: resposta } = falhas.proxima;
        falhas.proxima = null;
        return json(route, status, resposta);
      }
      const { erros, endereco } = validarEndereco(corpo?.endereco);
      if (erros.length) {
        return json(route, 400, {
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Dados inválidos.",
          errors: erros,
        });
      }
      if (metodo === "POST") {
        const novo = cliente(
          `65f1a2b3c4d5e6f7a8b9c${String(clientes.length).padStart(3, "0")}`,
          corpo.nome,
          corpo.telefone,
          endereco,
        );
        clientes.push(novo);
        return json(route, 201, { data: novo });
      }
      const alvo = clientes.find((c) => c.id === caminho.split("/")[2]);
      Object.assign(alvo, { nome: corpo.nome, telefone: corpo.telefone, endereco });
      return json(route, 200, { data: alvo });
    }
    return json(route, 200, { data: [] });
  }

  return { chamadas, clientes, falhas, atender };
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
      await s.abrirClientes();
      await s.abrirEdicao("Ana Fictícia");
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
  const dialogo = pagina.getByRole("dialog");
  return {
    backend,
    contexto,
    pagina,
    dialogo,
    async abrirClientes() {
      await pagina.goto(`${BASE}/clientes`);
      await pagina
        .getByRole("button", { name: "Ana Fictícia", exact: true })
        .waitFor({ timeout: 60_000 });
    },
    async abrirFicha(nome) {
      await pagina.getByRole("button", { name: nome, exact: true }).click();
      const ficha = pagina.getByRole("dialog", { name: nome });
      await ficha.getByText("Ficha da cliente e histórico de compras.").waitFor();
      return ficha;
    },
    async abrirEdicao(nome) {
      await pagina.getByRole("button", { name: `Ações de ${nome}` }).click();
      await pagina.getByRole("menuitem", { name: "Editar" }).click();
      await dialogo.getByText("Editar cliente").waitFor({ timeout: 30_000 });
      // Pronto para digitar = estado observável, não uma pausa: o menu de ações terminou de sair (ele não pode mais
      // mexer no foco) e o formulário já recebeu os dados da cliente (`form.reset` roda num efeito depois do render).
      await pagina.getByRole("menu").waitFor({ state: "detached" });
      await pagina.waitForFunction(
        (esperado) => document.getElementById("nome")?.value === esperado,
        nome,
      );
    },
    async abrirNovo() {
      await pagina.getByRole("button", { name: "Nova cliente" }).first().click();
      await dialogo.locator("#nome").waitFor();
    },
    async salvar() {
      await dialogo.getByRole("button", { name: "Salvar" }).click();
    },
    escritas(desde = 0) {
      return backend.chamadas.slice(desde).filter(([m]) => m !== "GET");
    },
    async encerrar() {
      const api = externas.filter((u) => /\/api\/|\/auth\//.test(u));
      await contexto.close();
      assert.deepEqual(api, [], "requisição para fora do backend fictício");
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

async function preencher(s, valores) {
  for (const [id, valor] of Object.entries(valores)) {
    const campo = s.dialogo.locator(`#${id}`);
    await campo.fill("");
    if (valor) await campo.pressSequentially(valor);
  }
}

const textoDoErro = (s, id) => s.dialogo.locator(`#${id}-erro`).textContent();

// ─── Exibição ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe("ficha do cliente (Etapa 6.1)", () => {
  test("com endereço: mostra logradouro/número/complemento, bairro · cidade/UF e CEP", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    const ficha = await s.abrirFicha("Ana Fictícia");
    const endereco = ficha.getByTestId("cliente-endereco");
    await endereco.waitFor();
    assert.deepEqual(await endereco.locator("p").allTextContents(), [
      "Av. Almirante Tamandaré, 100 — Apto 201",
      "Tambaú · João Pessoa/PB",
      "CEP 58039-010",
    ]);
    assert.equal(await ficha.getByTestId("cliente-sem-endereco").count(), 0);
    await s.encerrar();
  });

  test("sem endereço: mostra 'Nenhum endereço cadastrado.' e o restante da ficha normalmente", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    const ficha = await s.abrirFicha("Bia Fictícia");
    await ficha
      .getByTestId("cliente-sem-endereco")
      .getByText("Nenhum endereço cadastrado.")
      .waitFor();
    assert.equal(await ficha.getByTestId("cliente-endereco").count(), 0);
    await ficha.getByText("Telefone", { exact: true }).waitFor();
    await s.encerrar();
  });
});

// ─── Inclusão, edição e remoção ────────────────────────────────────────────────────────────────────────────────────

describe("inclusão, edição e remoção do endereço (Etapa 6.1)", () => {
  test("nova cliente com endereço: UF em maiúsculas, CEP com máscara e payload normalizado", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirNovo();
    await preencher(s, {
      nome: "Cris Fictícia",
      telefone: "83900000013",
      "endereco-cidade": "Recife",
      "endereco-estado": "pe",
      "endereco-cep": "50030230",
    });
    assert.equal(
      await s.dialogo.locator("#endereco-cep").inputValue(),
      "50030-230",
      "máscara do CEP",
    );
    await s.salvar();
    await s.pagina.getByText("Cliente cadastrada.").waitFor();
    const [[metodo, caminho, corpo]] = s.escritas();
    assert.equal(`${metodo} ${caminho}`, "POST /clientes");
    assert.deepEqual(corpo.endereco, {
      cidade: "Recife",
      estado: "PE",
      bairro: null,
      logradouro: null,
      numero: null,
      cep: "50030-230",
      complemento: null,
    });
    const ficha = await s.abrirFicha("Cris Fictícia");
    assert.deepEqual(await ficha.getByTestId("cliente-endereco").locator("p").allTextContents(), [
      "Recife/PE",
      "CEP 50030-230",
    ]);
    await s.encerrar();
  });

  test("nova cliente sem endereço: payload com endereco null (regressão do cadastro)", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirNovo();
    await preencher(s, { nome: "Dani Fictícia", telefone: "83900000014" });
    await s.salvar();
    await s.pagina.getByText("Cliente cadastrada.").waitFor();
    const [[, , corpo]] = s.escritas();
    assert.equal(corpo.nome, "Dani Fictícia");
    assert.equal(corpo.endereco, null);
    await s.encerrar();
  });

  test("edição: o formulário abre com o endereço gravado e o PUT leva o endereço alterado completo", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirEdicao("Ana Fictícia");
    assert.equal(await s.dialogo.locator("#endereco-cidade").inputValue(), "João Pessoa");
    assert.equal(await s.dialogo.locator("#endereco-cep").inputValue(), "58039-010");
    await preencher(s, { "endereco-bairro": "Cabo Branco", "endereco-numero": "250" });
    await s.salvar();
    await s.pagina.getByText("Cliente atualizada.").waitFor();
    const [[metodo, caminho, corpo]] = s.escritas();
    assert.equal(`${metodo} ${caminho}`, `PUT /clientes/${ANA}`);
    assert.deepEqual(corpo.endereco, { ...ENDERECO_ANA, bairro: "Cabo Branco", numero: "250" });
    await s.encerrar();
  });

  test("remoção: 'Remover endereço' limpa os campos e o PUT envia endereco null; a ficha passa a 'sem endereço'", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirEdicao("Ana Fictícia");
    await s.dialogo.getByRole("button", { name: "Remover endereço" }).click();
    assert.equal(await s.dialogo.locator("#endereco-cidade").inputValue(), "");
    assert.equal(await s.dialogo.getByRole("button", { name: "Remover endereço" }).count(), 0);
    await s.salvar();
    await s.pagina.getByText("Cliente atualizada.").waitFor();
    const [[, , corpo]] = s.escritas();
    assert.equal(corpo.endereco, null);
    assert.equal(s.backend.clientes.find((c) => c.id === ANA).endereco, null);
    await s.dialogo.waitFor({ state: "detached" });
    const ficha = await s.abrirFicha("Ana Fictícia");
    await ficha.getByTestId("cliente-sem-endereco").waitFor();
    await s.encerrar();
  });
});

// ─── Foco ao abrir a edição pelo menu de ações ─────────────────────────────────────────────────────────────────────

describe("foco ao abrir a edição pelo menu de ações (causa da perda de teclas)", () => {
  /**
   * Registra, desde antes de abrir o menu, toda saída de foco de DENTRO do diálogo para FORA dele. Antes da correção,
   * o menu de ações (ainda montado na animação de saída) devolvia o foco ao botão "Ações" e focava o próprio menu no
   * pointerleave — a trava do diálogo trazia o foco de volta, mas as teclas digitadas nesse intervalo se perdiam.
   */
  async function vigiarSaidasDeFoco(pagina) {
    await pagina.evaluate(() => {
      window.__saidasDeFoco = [];
      document.addEventListener(
        "focusout",
        (evento) => {
          const dialogo = document.querySelector('[role="dialog"]');
          if (!dialogo || !dialogo.contains(evento.target)) return;
          const destino = evento.relatedTarget;
          if (destino && dialogo.contains(destino)) return;
          window.__saidasDeFoco.push(
            destino
              ? destino.getAttribute("aria-label") ||
                  destino.getAttribute("role") ||
                  destino.tagName
              : "BODY",
          );
        },
        true,
      );
    });
  }

  test("depois de escolher 'Editar', o foco nunca sai do diálogo (o menu não devolve nem rouba o foco)", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await vigiarSaidasDeFoco(s.pagina);
    await s.abrirEdicao("Ana Fictícia"); // espera o menu desmontar e o formulário carregar
    assert.deepEqual(await s.pagina.evaluate(() => window.__saidasDeFoco), []);
    assert.equal(
      await s.pagina.evaluate(() =>
        document.querySelector('[role="dialog"]')?.contains(document.activeElement),
      ),
      true,
    );
    // Digitar logo em seguida não perde nenhuma tecla.
    await preencher(s, { "endereco-bairro": "Cabo Branco" });
    assert.equal(await s.dialogo.locator("#endereco-bairro").inputValue(), "Cabo Branco");
    assert.equal(await s.dialogo.locator("#nome").inputValue(), "Ana Fictícia");
    await s.encerrar();
  });

  test("fechar o menu SEM escolher (Esc) continua devolvendo o foco ao botão 'Ações' (acessibilidade)", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    const botao = s.pagina.getByRole("button", { name: "Ações de Ana Fictícia" });
    await botao.click();
    await s.pagina.getByRole("menuitem", { name: "Editar" }).waitFor();
    await s.pagina.keyboard.press("Escape");
    await s.pagina.getByRole("menu").waitFor({ state: "detached" });
    await s.pagina.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Ações de Ana Fictícia",
    );
    assert.equal(await s.dialogo.count(), 0, "nenhum diálogo foi aberto");
    await s.encerrar();
  });
});

// ─── Validações e erros ────────────────────────────────────────────────────────────────────────────────────────────

describe("validações e erros da API (Etapa 6.1)", () => {
  test("validação local igual à da API: cidade sem UF, UF sem cidade, UF inválida, CEP inválido — nada é enviado", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirNovo();
    await preencher(s, {
      nome: "Eva Fictícia",
      telefone: "83900000015",
      "endereco-cidade": "Natal",
    });
    await s.salvar();
    assert.equal(
      await textoDoErro(s, "endereco-estado"),
      "Estado é obrigatório quando o endereço é informado.",
    );

    await preencher(s, { "endereco-cidade": "", "endereco-estado": "RN" });
    await s.salvar();
    assert.equal(
      await textoDoErro(s, "endereco-cidade"),
      "Cidade é obrigatória quando o endereço é informado.",
    );

    await preencher(s, {
      "endereco-cidade": "Natal",
      "endereco-estado": "XX",
      "endereco-cep": "5900",
    });
    await s.salvar();
    assert.equal(
      await textoDoErro(s, "endereco-estado"),
      "Estado deve ser uma UF válida (ex.: PB).",
    );
    assert.equal(
      await textoDoErro(s, "endereco-cep"),
      "CEP inválido. Use 8 dígitos (ex.: 58000-000).",
    );

    assert.deepEqual(s.escritas(), [], "formulário inválido não chega à API");
    await s.encerrar();
  });

  test("erro 400 da API com field endereco.cep aparece no campo CEP; o diálogo mantém o que foi digitado", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirEdicao("Ana Fictícia");
    await preencher(s, { "endereco-bairro": "Cabo Branco" });
    s.backend.falhas.proxima = {
      status: 400,
      corpo: {
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Dados inválidos.",
        errors: [{ field: "endereco.cep", message: "CEP recusado pelo servidor." }],
      },
    };
    await s.salvar();
    await esperarAte(
      async () => (await s.dialogo.locator("#endereco-cep-erro").count()) > 0,
      "erro no campo CEP",
    );
    assert.equal(await textoDoErro(s, "endereco-cep"), "CEP recusado pelo servidor.");
    // O erro e a edição sobrevivem ao re-render causado pela falha (antes, o formulário era resetado).
    await dormir(500);
    assert.equal(await textoDoErro(s, "endereco-cep"), "CEP recusado pelo servidor.");
    assert.equal(await s.dialogo.locator("#endereco-bairro").inputValue(), "Cabo Branco");
    assert.equal(await s.dialogo.locator("#endereco-cidade").inputValue(), "João Pessoa");
    assert.deepEqual(
      s.backend.clientes.find((c) => c.id === ANA).endereco,
      ENDERECO_ANA,
      "nada gravado",
    );
    await s.encerrar();
  });

  test("erro 500 da API: mensagem de erro, diálogo aberto com a edição e endereço gravado intacto", async () => {
    const s = await novaSessao();
    await s.abrirClientes();
    await s.abrirEdicao("Ana Fictícia");
    await preencher(s, { "endereco-numero": "999" });
    s.backend.falhas.proxima = {
      status: 500,
      corpo: {
        statusCode: 500,
        code: "INTERNAL_ERROR",
        message: "Falha interna simulada.",
        errors: [],
      },
    };
    await s.salvar();
    await s.pagina.getByText("Falha interna simulada.").waitFor();
    assert.equal(await s.dialogo.getByText("Editar cliente").count(), 1);
    await dormir(500);
    assert.equal(await s.dialogo.locator("#endereco-numero").inputValue(), "999");
    assert.deepEqual(s.backend.clientes.find((c) => c.id === ANA).endereco, ENDERECO_ANA);
    await s.encerrar();
  });
});
