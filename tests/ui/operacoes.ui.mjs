/**
 * Fase 2 — testes de INTERFACE das correções operacionais essenciais, no app real (React, roteador, React Query,
 * cliente HTTP) rodando no Vite local e dirigido pelo Chrome do sistema via Playwright (mesma infraestrutura de
 * `cancelamento.ui.mjs`).
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/operacoes.ui.mjs
 *
 * Cobre:
 *   - P1-01 entrada/saída de estoque: resposta perdida (timeout de 15 s e falha de rede) → aviso de operação pendente;
 *     reabrir o diálogo mantém o aviso; "Tentar novamente" reenvia com a MESMA chave (um registro); uma nova operação
 *     depois da confirmação usa chave NOVA; erro definitivo não deixa operação pendente.
 *   - P1-02 sangria de caixa e recebimento: mesma chave na nova tentativa, um registro.
 *   - P2-02 caixa: "Dinheiro esperado na gaveta" (não a soma de todas as formas) e DINHEIRO como forma padrão.
 *   - P2-01 "Dar baixa": abre o diálogo de recebimento da parcela; nada é enviado sem escolher a forma de pagamento;
 *     a forma enviada é a escolhida, nunca a da venda.
 *   - Fase 5.3 — formas fechadas: só os quatro códigos recebíveis (nunca FIADO) com os rótulos oficiais; cartão exige
 *     adquirente (e parcelas no crédito) e o payload leva o código, sem `modalidade`; o 400 mostra o motivo da API e
 *     mantém o diálogo preenchido; o saldo fiado aparece como valor a receber; o caixa mostra o resumo por forma.
 *
 * Isolamento — NENHUMA chamada real: o Vite sobe com `VITE_USE_MOCK_API=false` e `VITE_API_URL` num caminho FICTÍCIO
 * da mesma origem, atendido por um backend FALSO em memória (dados fictícios) que deduplica pela `idempotencyKey` como
 * o backend real. Toda requisição para fora de `localhost:<porta>` é ABORTADA e registrada.
 *
 * Nome sem `.test.` de propósito: `bun test tests/unit` não deve tentar rodar este arquivo.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT ?? 5319);
const BASE = `http://localhost:${PORTA}`;
const PREFIXO_API_FICTICIA = "/__api_ficticia__";
const API = `${BASE}${PREFIXO_API_FICTICIA}/api/v1`;

const PRODUTO = "produto-ficticio-1";
const VARIANTE = "variante-ficticia-1";
const TAMANHO = "tamanho-ficticio-m";
const CAIXA = "caixa-ficticio-1";
const VENDA = "venda-ficticia-fiado";
const ADQUIRENTE = "adquirente-ficticia-1";

const MSG_PENDENTE = "O servidor não confirmou a operação anterior";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperarAte(condicao, descricao, timeout = 10_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

/** Correção D2 — aplica um valor a uma parcela fictícia (recebido, saldo, situação e trilha), como o backend real. */
function aplicarNaParcelaFalsa(parcela, valor, pagamentoId, forma, origem) {
  parcela.valorRecebido = Math.round((parcela.valorRecebido + valor) * 100) / 100;
  parcela.saldo = Math.round((parcela.valor - parcela.valorRecebido) * 100) / 100;
  parcela.recebimentos.push({ pagamentoId, valor, data: AGORA, forma, origem });
  if (parcela.saldo <= 0) {
    parcela.saldo = 0;
    parcela.pagoEm = AGORA;
    parcela.formaPagamento = forma;
    parcela.situacao = "quitada";
  } else {
    parcela.situacao = "parcial";
  }
}

// ─── Dados fictícios ───────────────────────────────────────────────────────────────────────────────────────────────

const AGORA = "2026-11-20T14:00:00.000Z";

function novoProduto() {
  return {
    id: PRODUTO,
    codProduto: "PRD-9001",
    nome: "Vestido Fictício",
    descricao: "",
    categoria: "Vestidos",
    colecaoId: null,
    campanhaId: null,
    fornecedorId: null,
    aquisicaoId: null,
    custo: { unitario: 50, classificacao: "real", definidoEm: "2026-01-01T12:00:00.000Z" },
    precoVenda: 130,
    ehNovidade: false,
    ehPromocao: false,
    precoPromocional: null,
    quantidadeTotal: 5,
    estoqueZeradoEm: null,
    variantes: [
      {
        id: VARIANTE,
        codVariante: "PRD-9001-AZUL",
        cor: "Azul",
        quantidadeVariante: 5,
        foto: null,
        video: null,
        tamanhos: [{ id: TAMANHO, tamanho: "M", quantidade: 5 }],
      },
    ],
    midias: [],
    criadoEm: AGORA,
    atualizadoEm: AGORA,
  };
}

function novoCaixa() {
  return {
    id: CAIXA,
    codigo: "CX-9001",
    status: "aberto",
    abertura: {
      dataHora: AGORA,
      responsavelId: null,
      responsavelNome: "Admin Fictício",
      valorInicial: 100,
      observacao: "",
    },
    fechamento: null,
    movimentacoes: [],
    vendas: [],
    // Fase 8.6 (C-06/C-09) — contrato atual do detalhe: `fiado` no lugar do antigo `recebimentos` (sempre vazio).
    fiado: { quantidadeVendas: 0, valorFinanciado: 0, saldoEmAberto: 0 },
  };
}

const ROTULOS = {
  DINHEIRO: "Dinheiro",
  PIX: "PIX",
  CARTAO_DE_DEBITO: "Cartão de débito",
  CARTAO_DE_CREDITO: "Cartão de crédito",
};
const RECEBIVEIS = Object.keys(ROTULOS);

/** Como o backend (Fase 5.1): a forma é um código recebível; cartão exige adquirente e parcelas. `null` = válido. */
function motivoDaRecusa(forma, corpo) {
  if (forma === "FIADO")
    return "FIADO só é aceito na criação da venda, para o saldo que a cliente fica devendo.";
  if (!RECEBIVEIS.includes(forma))
    return "Forma de pagamento inválida. Use: DINHEIRO, PIX, CARTAO_DE_DEBITO, CARTAO_DE_CREDITO.";
  if ("modalidade" in corpo) return "property modalidade should not exist";
  const cartao = forma.startsWith("CARTAO_");
  // Item 4 — o PIX pode identificar a adquirente que recebeu; DINHEIRO nunca.
  if (!cartao && forma !== "PIX" && corpo.adquirenteId)
    return `Adquirente não deve ser informado para pagamento em ${ROTULOS[forma]}.`;
  if (forma === "PIX" && corpo.adquirenteId && corpo.adquirenteId !== ADQUIRENTE)
    return "Adquirente não encontrada.";
  if (!cartao && corpo.bandeira) return "Bandeira só pode ser informada em pagamento no cartão.";
  if (cartao && corpo.adquirenteId !== ADQUIRENTE)
    return "Adquirente é obrigatório para pagamento no cartão.";
  if (cartao && corpo.bandeira && !BANDEIRAS_FALSAS.includes(corpo.bandeira))
    return "Bandeira inválida.";
  if (forma === "CARTAO_DE_CREDITO" && !(corpo.parcelas in PERCENTUAL_CREDITO))
    return `Crédito em ${corpo.parcelas}x não está configurado para esta adquirente.`;
  return null;
}

/** Item 4 — tabela da adquirente fictícia (padrão da modalidade, sem bandeira específica). */
const BANDEIRAS_FALSAS = ["VISA", "MASTERCARD", "ELO", "HIPERCARD", "AMERICAN_EXPRESS"];
const PERCENTUAL_CREDITO = { 1: 3, 3: 4.5, 6: 6 };

/** Item 4 — gross-up como o backend: menor total T (centavos) com T − round_half_up(T·P/100) ≥ original. */
function totalComRepasse(valor, percentual) {
  const original = Math.round(valor * 100);
  let total = original;
  while (total - Math.floor((total * percentual) / 100 + 0.5) < original) total += 1;
  return total / 100;
}

/** Item 4 — prévia/confirmação: o que o backend calcularia para a linha (`null` se não houver acréscimo). */
function cobrancaDoCartao(forma, corpo) {
  if (forma !== "CARTAO_DE_CREDITO" || !(corpo.parcelas > 3)) return null;
  const valorCobrado = totalComRepasse(corpo.valor, PERCENTUAL_CREDITO[corpo.parcelas]);
  return { valorCobrado, acrescimo: Number((valorCobrado - corpo.valor).toFixed(2)) };
}

/** Resumo calculado como o backend: saldo = todas as formas; dinheiro = abertura + movimentos em DINHEIRO. */
function comResumo(caixa, movimentos) {
  const soma = (f) => movimentos.filter(f).reduce((t, m) => t + m.valor, 0);
  const entradas = soma((m) => m.sentido === "entrada");
  const saidas = soma((m) => m.sentido === "saida");
  const dinheiro =
    soma((m) => m.sentido === "entrada" && m.formaPagamento === "DINHEIRO") -
    soma((m) => m.sentido === "saida" && m.formaPagamento === "DINHEIRO");
  const porFormaPagamento = RECEBIVEIS.filter((forma) =>
    movimentos.some((m) => m.formaPagamento === forma),
  ).map((forma) => {
    const ent = soma((m) => m.sentido === "entrada" && m.formaPagamento === forma);
    const sai = soma((m) => m.sentido === "saida" && m.formaPagamento === forma);
    return {
      forma,
      rotulo: ROTULOS[forma],
      dinheiroFisico: forma === "DINHEIRO",
      entradas: ent,
      saidas: sai,
      saldo: ent - sai,
    };
  });
  return {
    ...caixa,
    movimentacoes: movimentos,
    resumo: {
      valorAbertura: caixa.abertura.valorInicial,
      totalVendas: entradas,
      entradasManuais: 0,
      totalEntradas: entradas,
      saidasManuais: saidas,
      devolucoes: 0,
      totalSaidas: saidas,
      saldoEsperado: caixa.abertura.valorInicial + entradas - saidas,
      quantidadeVendas: 3,
      quantidadeMovimentacoes: movimentos.length,
      dinheiroEsperado: caixa.abertura.valorInicial + dinheiro,
      porFormaPagamento,
    },
  };
}

/** Vendas já lançadas no caixa: DINHEIRO 100 + PIX 134 + crédito 130 + débito 130 → dinheiro 200, saldo 594. */
function movimentosIniciais() {
  return [
    ["DINHEIRO", 100],
    ["PIX", 134],
    ["CARTAO_DE_CREDITO", 130],
    ["CARTAO_DE_DEBITO", 130],
  ].map(([formaPagamento, valor], i) => ({
    id: `mov-venda-${i}`,
    dataHora: AGORA,
    tipo: "venda",
    origem: "venda",
    descricao: "Venda fictícia",
    referencia: null,
    vendaId: null,
    vendaCodigo: null,
    formaPagamento,
    valor,
    sentido: "entrada",
    observacao: "",
    motivo: null,
  }));
}

function novaVenda() {
  return {
    id: VENDA,
    codigo: "VEN-9101",
    numero: "9101",
    dataVenda: AGORA,
    clienteId: null,
    clienteNome: "Cliente Fictícia",
    vendedorId: null,
    vendedorNome: "Vendedora Fictícia",
    caixaId: null,
    caixaCodigo: "CX-9001",
    totalItens: 1,
    valorBruto: 300,
    descontoPromocional: 0,
    descontoVenda: 0,
    descontoTotal: 0,
    valorFinal: 300,
    valorPago: 0,
    valorPendente: 300,
    valorDevolvido: 0,
    temPromocao: false,
    temDesconto: false,
    formaPagamento: "FIADO",
    status: "em_pagamento",
    observacao: "",
    itens: [
      {
        id: "item-1",
        produtoId: PRODUTO,
        codProduto: "PRD-9001",
        nome: "Vestido Fictício",
        categoria: "Vestidos",
        varianteId: null,
        codVariante: null,
        cor: null,
        tamanho: "M",
        foto: null,
        quantidade: 1,
        precoOriginal: 300,
        precoPraticado: 300,
        emPromocao: false,
        descontoItem: 0,
        subtotal: 300,
        quantidadeDevolvida: 0,
      },
    ],
    pagamentos: [],
    parcelas: [1, 2, 3].map((numero) => ({
      id: `parcela-${numero}`,
      numero,
      total: 3,
      valor: 100,
      vencimento: "2026-12-20",
      pagoEm: null,
      formaPagamento: null,
      // Correção D2 — contrato da parcela: recebido, saldo, situação e trilha.
      valorRecebido: 0,
      saldo: 100,
      situacao: "aberta",
      recebimentos: [],
    })),
    historico: [
      { dataHora: AGORA, tipo: "criacao", descricao: "Venda fiada (fictícia)", autor: "Teste" },
    ],
    cancelamentos: [],
    restauracaoEstoque: {
      status: "nao_aplicavel",
      totalItens: 0,
      concluidos: 0,
      pendentes: 0,
      emFalhaRecuperavel: 0,
      requerIntervencao: 0,
      indeterminados: 0,
    },
  };
}

// ─── Backend FALSO (em memória) ────────────────────────────────────────────────────────────────────────────────────

function criarBackend() {
  const produto = novoProduto();
  const caixa = novoCaixa();
  const movimentos = movimentosIniciais();
  const venda = novaVenda();
  /** idempotencyKey → assinatura da operação já gravada. */
  const chaves = new Map();
  /** Toda POST de operação recebida: { rota, corpo }. */
  const posts = [];
  /** Registros efetivamente gravados (sem replays), por rota. */
  const gravados = { estoque: 0, caixa: 0, recebimento: 0, baixa: 0 };
  /**
   * Comportamento das próximas POSTs (FIFO; vazio ⇒ "normal"):
   *   normal | gravar-e-abortar (rede) | gravar-e-502 | gravar-e-travar (timeout do cliente) | erro-400
   */
  const comportamentos = [];
  /** Item 4 — corpos recebidos em POST /vendas/pagamentos/previa. */
  const previas = [];

  function json(route, status, corpo) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });
  }

  /** Grava UMA vez por chave (replay se a chave já foi usada na mesma operação; 409 se em outra). */
  function gravar(tipo, corpo, aplicar) {
    const { idempotencyKey, ...resto } = corpo;
    const assinatura = JSON.stringify([tipo, resto]);
    const anterior = idempotencyKey ? chaves.get(idempotencyKey) : undefined;
    if (anterior !== undefined) return anterior === assinatura ? "replay" : "conflito";
    aplicar();
    gravados[tipo] += 1;
    if (idempotencyKey) chaves.set(idempotencyKey, assinatura);
    return "gravado";
  }

  /** 400 de validação no formato do backend real: mensagem genérica + motivo específico em `errors[]`. */
  function recusar(route, tipo, corpo, campo, motivo) {
    posts.push({ tipo, corpo, recusado: true });
    return json(route, 400, {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Dados inválidos.",
      errors: [{ field: campo, message: motivo }],
    });
  }

  async function operacao(route, tipo, corpo, aplicar, resposta) {
    posts.push({ tipo, corpo });
    const c = comportamentos.shift() ?? "normal";
    if (c === "erro-400") {
      return json(route, 400, {
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Recusado (fictício).",
      });
    }
    const resultado = gravar(tipo, corpo, aplicar);
    if (resultado === "conflito") {
      return json(route, 409, {
        statusCode: 409,
        code: "CONFLICT",
        message: "Chave usada em outra operação.",
      });
    }
    if (c === "gravar-e-abortar") return route.abort("failed");
    if (c === "gravar-e-502") {
      return route.fulfill({ status: 502, contentType: "text/html", body: "<html>502</html>" });
    }
    if (c === "gravar-e-travar") {
      await dormir(20_000); // o cliente desiste aos 15 s (TIMEOUT)
      return route.abort("timedout").catch(() => {});
    }
    return json(route, resultado === "gravado" ? 201 : 200, { data: resposta() });
  }

  async function atender(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === `${PREFIXO_API_FICTICIA}/preparar`) {
      return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>ok" });
    }
    const caminho = url.pathname.slice(`${PREFIXO_API_FICTICIA}/api/v1`.length);
    const metodo = req.method();
    const corpo = () => JSON.parse(req.postData() ?? "{}");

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
    if (metodo === "GET" && caminho === "/configuracoes") {
      return json(route, 200, {
        data: {
          loja: {},
          categorias: ["Vestidos"],
          tamanhos: ["M"],
          cores: ["Azul"],
          mensagensWhatsapp: [],
          atualizadoEm: AGORA,
        },
      });
    }
    if (metodo === "GET" && caminho === "/adquirentes") {
      return json(route, 200, {
        data: [
          {
            id: ADQUIRENTE,
            nome: "Adquirente Fictícia",
            ativo: true,
            observacao: null,
            excluidoEm: null,
            criadoEm: AGORA,
            atualizadoEm: AGORA,
            tabelaTarifas: [
              { id: "t1", modalidade: "debito", parcelas: 1, percentual: 1.5 },
              { id: "t2", modalidade: "credito", parcelas: 1, percentual: 3 },
              { id: "t3", modalidade: "credito", parcelas: 3, percentual: 4.5 },
              { id: "t4", modalidade: "credito", parcelas: 6, percentual: 6 },
            ].map((tarifa) => ({ ...tarifa, bandeira: null })),
            pix: { tipo: "ISENTO", percentual: null, valorFixo: null },
            versaoTabela: 1,
            tabelaAtualizadaEm: null,
          },
        ],
        meta: { total: 1, page: 1, limit: 100, totalPages: 1 },
      });
    }
    if (metodo === "GET" && caminho === `/produtos/${PRODUTO}`)
      return json(route, 200, { data: produto });
    if (metodo === "POST" && (caminho === "/estoque/entrada" || caminho === "/estoque/saida")) {
      const c = corpo();
      const sinal = caminho.endsWith("entrada") ? 1 : -1;
      return operacao(
        route,
        "estoque",
        c,
        () => {
          produto.variantes[0].tamanhos[0].quantidade += sinal * c.quantidade;
          produto.variantes[0].quantidadeVariante += sinal * c.quantidade;
          produto.quantidadeTotal += sinal * c.quantidade;
        },
        () => produto,
      );
    }
    if (metodo === "GET" && caminho === `/caixas/${CAIXA}`)
      return json(route, 200, { data: comResumo(caixa, movimentos) });
    if (metodo === "GET" && caminho === `/caixas/${CAIXA}/movimentacoes`)
      return json(route, 200, { data: movimentos });
    if (
      metodo === "POST" &&
      (caminho === `/caixas/${CAIXA}/saida` || caminho === `/caixas/${CAIXA}/entrada`)
    ) {
      const c = corpo();
      const saida = caminho.endsWith("saida");
      return operacao(
        route,
        "caixa",
        c,
        () =>
          movimentos.push({
            id: `mov-${movimentos.length}`,
            dataHora: AGORA,
            tipo: saida ? "sangria" : "injecao",
            origem: "manual",
            descricao: c.descricao,
            referencia: null,
            vendaId: null,
            vendaCodigo: null,
            formaPagamento: c.formaPagamento,
            valor: c.valor,
            sentido: saida ? "saida" : "entrada",
            observacao: c.observacao ?? "",
            motivo: c.motivo ?? null,
          }),
        () => comResumo(caixa, movimentos),
      );
    }
    if (metodo === "GET" && caminho === `/vendas/${VENDA}`)
      return json(route, 200, { data: venda });
    // Item 4 — prévia oficial (mesmo cálculo da confirmação), sem gravar nada.
    if (metodo === "POST" && caminho === "/vendas/pagamentos/previa") {
      const c = corpo();
      previas.push(c);
      const motivo = motivoDaRecusa(c.forma, c);
      if (motivo)
        return json(route, 400, { statusCode: 400, code: "VALIDATION_ERROR", message: motivo });
      const cobranca = cobrancaDoCartao(c.forma, c);
      return json(route, 200, {
        data: {
          forma: c.forma,
          parcelas: c.parcelas ?? 1,
          adquirenteId: c.adquirenteId ?? null,
          valorOriginal: c.valor,
          acrescimo: cobranca?.acrescimo ?? 0,
          valorCobrado: cobranca?.valorCobrado ?? c.valor,
          responsavel: cobranca ? "CLIENTE" : c.adquirenteId ? "LOJA" : null,
          tarifa: null,
        },
      });
    }
    if (metodo === "POST" && caminho === `/vendas/${VENDA}/recebimentos`) {
      const c = corpo();
      const motivo = motivoDaRecusa(c.forma, c);
      if (motivo) return recusar(route, "recebimento", c, "forma", motivo);
      // Item 4 — acima de 3x o total com acréscimo precisa ter sido mostrado e confirmado.
      const cobranca = cobrancaDoCartao(c.forma, c);
      if (cobranca && c.valorCobradoConfirmado !== cobranca.valorCobrado) {
        posts.push({ tipo: "recebimento", corpo: c, recusado: true });
        return json(route, 409, {
          statusCode: 409,
          code: "ACRESCIMO_NAO_CONFIRMADO",
          message: "O total com acréscimo mudou. Confira a nova prévia e confirme de novo.",
        });
      }
      return operacao(
        route,
        "recebimento",
        c,
        () => {
          const pagamentoId = `pag-${venda.pagamentos.length}`;
          venda.pagamentos.push({
            id: pagamentoId,
            forma: c.forma,
            valor: c.valor,
            dataPagamento: AGORA,
            parcelas: 1,
          });
          venda.valorPago += c.valor;
          venda.valorPendente -= c.valor;
          // Correção D2 — distribuído entre as parcelas com saldo, como no backend real.
          let restante = Math.round(c.valor * 100);
          for (const parcela of venda.parcelas) {
            if (restante <= 0 || parcela.saldo <= 0) continue;
            const parte = Math.min(restante, Math.round(parcela.saldo * 100));
            aplicarNaParcelaFalsa(parcela, parte / 100, pagamentoId, c.forma, "recebimento");
            restante -= parte;
          }
        },
        () => venda,
      );
    }
    const baixa = caminho.match(new RegExp(`^/vendas/${VENDA}/parcelas/([^/]+)/baixa$`));
    if (metodo === "POST" && baixa) {
      const c = corpo();
      const motivo = motivoDaRecusa(c.formaPagamento, c);
      if (motivo)
        return recusar(route, "baixa", { ...c, parcelaId: baixa[1] }, "formaPagamento", motivo);
      return operacao(
        route,
        "baixa",
        { ...c, parcelaId: baixa[1] },
        () => {
          const parcela = venda.parcelas.find((p) => p.id === baixa[1]);
          // Correção D2 — a baixa cobra o SALDO da parcela.
          const valor = parcela.saldo;
          const pagamentoId = `pag-${venda.pagamentos.length}`;
          aplicarNaParcelaFalsa(parcela, valor, pagamentoId, c.formaPagamento, "baixa");
          venda.pagamentos.push({
            id: pagamentoId,
            forma: c.formaPagamento,
            valor,
            dataPagamento: AGORA,
            parcelas: 1,
          });
          venda.valorPago += valor;
          venda.valorPendente -= valor;
        },
        () => venda,
      );
    }
    // Fase 8.6 (C-13) — relatório de contas a receber (resposta pronta do backend; o cálculo tem teste próprio).
    if (metodo === "GET" && caminho === "/relatorios/contas-a-receber") {
      return json(route, 200, { data: contasAReceber });
    }
    // Fase 8.6 (D-10) — troca da própria senha: 400 no campo quando a atual não confere (como o backend real).
    if (metodo === "POST" && caminho === "/auth/senha") {
      const c = corpo();
      trocasDeSenha.push(c);
      if (c.senhaAtual !== "senha-atual-ficticia") {
        return json(route, 400, {
          statusCode: 400,
          code: "VALIDATION_ERROR",
          message: "Dados inválidos.",
          errors: [{ field: "senhaAtual", message: "A senha atual não confere." }],
        });
      }
      return json(route, 200, { data: { sessoesRevogadas: 2 } });
    }
    if (metodo === "POST" && caminho === "/auth/logout")
      return json(route, 200, { data: { ok: true } });
    // Fase 8.6 — pendências de vendas (contrato do backend: listas por venda + ações idempotentes que devolvem a venda).
    if (metodo === "GET" && caminho === "/vendas/restauracoes-estoque/pendentes") {
      const vendas = new Set(pendencias.restauracoes.map((item) => item.vendaId));
      return json(route, 200, {
        data: {
          totalVendas: vendas.size,
          vendasListadas: vendas.size,
          itens: pendencias.restauracoes,
        },
      });
    }
    if (metodo === "GET" && caminho === "/vendas/efeitos-pendentes") {
      const vendas = new Set(pendencias.efeitos.map((item) => item.vendaId));
      return json(route, 200, {
        data: { totalVendas: vendas.size, vendasListadas: vendas.size, itens: pendencias.efeitos },
      });
    }
    const acaoPendencia = caminho.match(
      /^\/vendas\/([^/]+)\/(restauracao-estoque\/reconciliacao|efeitos-pendentes\/conclusao)$/,
    );
    if (metodo === "POST" && acaoPendencia) {
      const [, vendaId, acao] = acaoPendencia;
      acoesPendencias.push(`${acao}:${vendaId}`);
      if (acao.startsWith("restauracao")) {
        pendencias.restauracoes = pendencias.restauracoes.filter((i) => i.vendaId !== vendaId);
      } else {
        pendencias.efeitos = pendencias.efeitos.filter((i) => i.vendaId !== vendaId);
      }
      return json(route, 200, { data: venda });
    }
    naoPrevistas.push(`${metodo} ${caminho}`);
    return json(route, 200, { data: [] });
  }

  const naoPrevistas = [];
  /** Fase 8.6 — pendências servidas pelas rotas acima; os testes preenchem antes de abrir a página. */
  const pendencias = { restauracoes: [], efeitos: [] };
  const acoesPendencias = [];
  const trocasDeSenha = [];
  const contasAReceber = {
    geradoEm: AGORA,
    resumo: {
      totalEmAberto: 150,
      totalVencido: 50,
      clientes: 2,
      parcelasEmAberto: 3,
      parcelasVencidas: 1,
    },
    clientes: [
      {
        clienteId: "cli-1",
        clienteNome: "Cliente Atrasada",
        totalEmAberto: 100,
        totalVencido: 50,
        parcelasEmAberto: 2,
        parcelasVencidas: 1,
        proximoVencimento: "2026-11-10T15:00:00.000Z",
        vendas: [
          {
            vendaId: "venda-car-1",
            codigo: "VENDA-2026-10-10-0001",
            dataVenda: "2026-10-10T15:00:00.000Z",
            saldo: 100,
            parcelas: [
              {
                numero: 1,
                total: 2,
                vencimento: "2026-11-10T15:00:00.000Z",
                valor: 50,
                valorRecebido: 0,
                saldo: 50,
                situacao: "aberta",
                vencida: true,
                diasEmAtraso: 10,
              },
              {
                numero: 2,
                total: 2,
                vencimento: "2026-12-10T15:00:00.000Z",
                valor: 50,
                valorRecebido: 0,
                saldo: 50,
                situacao: "aberta",
                vencida: false,
                diasEmAtraso: 0,
              },
            ],
          },
        ],
      },
      {
        clienteId: "cli-2",
        clienteNome: "Cliente Em Dia",
        totalEmAberto: 50,
        totalVencido: 0,
        parcelasEmAberto: 1,
        parcelasVencidas: 0,
        proximoVencimento: "2026-12-20T15:00:00.000Z",
        vendas: [
          {
            vendaId: "venda-car-2",
            codigo: "VENDA-2026-11-20-0009",
            dataVenda: "2026-11-20T15:00:00.000Z",
            saldo: 50,
            parcelas: [
              {
                numero: 1,
                total: 1,
                vencimento: "2026-12-20T15:00:00.000Z",
                valor: 50,
                valorRecebido: 0,
                saldo: 50,
                situacao: "aberta",
                vencida: false,
                diasEmAtraso: 0,
              },
            ],
          },
        ],
      },
    ],
  };
  return {
    trocasDeSenha,
    produto,
    caixa,
    movimentos,
    venda,
    posts,
    gravados,
    comportamentos,
    previas,
    naoPrevistas,
    pendencias,
    acoesPendencias,
    atender,
  };
}

// ─── Infra: Vite + navegador ───────────────────────────────────────────────────────────────────────────────────────

let servidor;
let navegador;
let saidaServidor = "";

before(async () => {
  servidor = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "dev", "--port", String(PORTA), "--strictPort", "--force"],
    {
      env: { ...process.env, VITE_USE_MOCK_API: "false", VITE_API_URL: API },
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
  await aquecerServidor();
});

after(async () => {
  await navegador?.close();
  servidor?.kill();
});

/** Com o cache do Vite frio, a primeira carga re-otimiza dependências e recarrega: espera duas cargas estáveis. */
async function aquecerServidor() {
  const limite = Date.now() + 240_000;
  let seguidas = 0;
  while (seguidas < 2) {
    if (Date.now() > limite) throw new Error(`O Vite não estabilizou.\n${saidaServidor}`);
    const s = await novaSessao();
    try {
      await s.abrirVariantes();
      seguidas += 1;
    } catch {
      seguidas = 0;
    } finally {
      assert.equal(s.backend.posts.length, 0, "o aquecimento não pode enviar operações");
      await s.contexto.close();
    }
  }
}

async function novaSessao() {
  const backend = criarBackend();
  const contexto = await navegador.newContext({ viewport: { width: 1366, height: 900 } });
  const externas = [];
  await contexto.route(
    (url) => url.host !== `localhost:${PORTA}`,
    (route) => {
      externas.push(route.request().url());
      return route.abort("blockedbyclient");
    },
  );
  await contexto.route(
    (url) => url.host === `localhost:${PORTA}` && url.pathname.startsWith(PREFIXO_API_FICTICIA),
    (route) => backend.atender(route),
  );
  const pagina = await contexto.newPage();
  const errosDePagina = [];
  pagina.on("pageerror", (e) => errosDePagina.push(String(e)));
  await pagina.goto(`${BASE}${PREFIXO_API_FICTICIA}/preparar`);
  await pagina.evaluate(() =>
    localStorage.setItem("mariela.accessToken", "token-ficticio-de-teste"),
  );

  const dialogo = () => pagina.getByRole("dialog");
  return {
    backend,
    contexto,
    pagina,
    dialogo,
    async abrirVariantes() {
      await pagina.goto(`${BASE}/produtos/${PRODUTO}/variantes`);
      await pagina.getByText("PRD-9001-AZUL").first().waitFor({ timeout: 60_000 });
    },
    async abrirCaixa() {
      await pagina.goto(`${BASE}/caixa/${CAIXA}`);
      await pagina.getByText("Resumo financeiro").waitFor({ timeout: 60_000 });
    },
    async abrirVenda() {
      await pagina.goto(`${BASE}/vendas/${VENDA}`);
      await pagina.getByText("Itens da venda").waitFor({ timeout: 60_000 });
    },
    async escolher(rotuloOuId, opcao) {
      await dialogo().locator(rotuloOuId).click();
      await pagina.getByRole("option", { name: opcao }).click();
    },
    async encerrar() {
      const apiExterna = externas.filter((u) => /\/api\/|\/auth\//.test(u));
      await contexto.close();
      assert.deepEqual(apiExterna, [], "requisição de API para fora do backend fictício");
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

// ─── Estoque (P1-01) ───────────────────────────────────────────────────────────────────────────────────────────────

async function lancarEntrada(s, quantidade) {
  await s.pagina.getByRole("button", { name: "Entrada" }).click();
  await s.escolher("#tamanhoId", /^M — /);
  await s.dialogo().locator("#quantidade").fill(String(quantidade));
  await s.dialogo().getByRole("button", { name: "Registrar entrada" }).click();
}

describe("estoque — uma chave por operação (P1-01)", () => {
  for (const [nome, comportamento, limite] of [
    ["falha de rede depois de gravar", "gravar-e-abortar", 15_000],
    ["TIMEOUT de 15 s depois de gravar", "gravar-e-travar", 40_000],
  ]) {
    test(`${nome}: aviso pendente, reabrir mantém, nova tentativa com a MESMA chave grava UMA vez`, async () => {
      const s = await novaSessao();
      try {
        await s.abrirVariantes();
        s.backend.comportamentos.push(comportamento);
        await lancarEntrada(s, 2);
        await s.dialogo().getByText(MSG_PENDENTE).waitFor({ timeout: limite });
        assert.equal(
          await s.dialogo().locator("#quantidade").count(),
          0,
          "o formulário não pode aparecer",
        );
        assert.match(await s.dialogo().innerText(), /Entrada de 2 un\. no tamanho M/);

        // Fechar e reabrir: a operação continua pendente (não nasce uma operação nova).
        await s.pagina.keyboard.press("Escape");
        await s.pagina.getByRole("button", { name: "Entrada" }).click();
        await s.dialogo().getByText(MSG_PENDENTE).waitFor();

        await s.dialogo().getByRole("button", { name: "Tentar novamente" }).click();
        await s.pagina.getByText("Estoque atualizado com sucesso.").waitFor();
        const [primeiro, segundo] = s.backend.posts;
        assert.equal(s.backend.posts.length, 2);
        assert.ok(primeiro.corpo.idempotencyKey, "a entrada precisa levar idempotencyKey");
        assert.equal(segundo.corpo.idempotencyKey, primeiro.corpo.idempotencyKey);
        assert.equal(s.backend.gravados.estoque, 1);
        assert.equal(s.backend.produto.variantes[0].tamanhos[0].quantidade, 7);

        // Operação nova e legítima: chave nova, grava de novo.
        await lancarEntrada(s, 1);
        await s.pagina.getByText("Estoque atualizado com sucesso.").last().waitFor();
        await esperarAte(() => s.backend.posts.length === 3, "terceira POST");
        assert.notEqual(s.backend.posts[2].corpo.idempotencyKey, primeiro.corpo.idempotencyKey);
        assert.equal(s.backend.gravados.estoque, 2);
        assert.equal(s.backend.produto.variantes[0].tamanhos[0].quantidade, 8);
      } finally {
        await s.encerrar();
      }
    });
  }

  test("erro definitivo (400): sem operação pendente; o novo envio é uma operação nova", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVariantes();
      s.backend.comportamentos.push("erro-400");
      await lancarEntrada(s, 2);
      await s.pagina.getByText("Recusado (fictício).").first().waitFor();
      assert.equal(await s.dialogo().getByText(MSG_PENDENTE).count(), 0);
      await s.dialogo().getByRole("button", { name: "Registrar entrada" }).click();
      await s.pagina.getByText("Estoque atualizado com sucesso.").waitFor();
      assert.equal(s.backend.posts.length, 2);
      assert.notEqual(
        s.backend.posts[1].corpo.idempotencyKey,
        s.backend.posts[0].corpo.idempotencyKey,
      );
      assert.equal(s.backend.gravados.estoque, 1);
    } finally {
      await s.encerrar();
    }
  });

  test("descartar a operação pendente libera o formulário (com confirmação)", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVariantes();
      s.backend.comportamentos.push("gravar-e-abortar");
      await lancarEntrada(s, 2);
      await s.dialogo().getByText(MSG_PENDENTE).waitFor();
      await s.dialogo().getByRole("button", { name: "Descartar", exact: true }).click();
      await s.dialogo().getByRole("button", { name: "Descartar operação pendente" }).click();
      await s.dialogo().locator("#quantidade").waitFor();
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Caixa (P2-02 + P1-02) ─────────────────────────────────────────────────────────────────────────────────────────

describe("caixa — dinheiro da gaveta e sangria idempotente", () => {
  test("a página mostra o dinheiro esperado na gaveta, não a soma de todas as formas", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      const texto = await s.pagina.locator("main").innerText();
      assert.match(texto, /Dinheiro esperado na gaveta\s+R\$\s200,00/);
      assert.match(texto, /Saldo de todas as formas\s+R\$\s594,00/);
    } finally {
      await s.encerrar();
    }
  });

  test("sangria: Dinheiro vem como padrão, saldo informado é o da gaveta; 502 → mesma chave, UM registro", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await s.pagina.getByRole("button", { name: "Saída" }).click();
      const d = s.dialogo();
      assert.match(await d.innerText(), /Dinheiro esperado na gaveta:\s+R\$\s200,00/);
      assert.equal((await d.locator("#mov-forma").innerText()).trim(), "Dinheiro");

      await d.locator("#mov-descricao").fill("Compra de material (fictícia)");
      await d.locator("#mov-valor").fill("30");
      await d.getByRole("button", { name: "Continuar" }).click();
      s.backend.comportamentos.push("gravar-e-502");
      await d.getByRole("button", { name: "Confirmar" }).click();
      await d.getByText(MSG_PENDENTE).waitFor();

      await d.getByRole("button", { name: "Tentar novamente" }).click();
      await s.pagina.getByText("Saída registrada.").waitFor();
      assert.equal(s.backend.posts.length, 2);
      assert.equal(
        s.backend.posts[1].corpo.idempotencyKey,
        s.backend.posts[0].corpo.idempotencyKey,
      );
      assert.equal(s.backend.posts[0].corpo.formaPagamento, "DINHEIRO");
      assert.equal(s.backend.gravados.caixa, 1);
      // A gaveta agora mostra 200 − 30.
      await s.pagina
        .getByText(/R\$\s170,00/)
        .first()
        .waitFor();
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Recebimento e baixa de parcela (P1-02 + P2-01) ───────────────────────────────────────────────────────────────

describe("recebimentos", () => {
  test("recebimento: forma obrigatória; falha de rede → mesma chave na nova tentativa, UM recebimento", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const d = s.dialogo();
      assert.equal(
        await d.getByRole("button", { name: "Confirmar recebimento" }).isDisabled(),
        true,
      );
      await s.escolher("#receb-forma", "Dinheiro");
      await d.locator("#receb-valor").fill("50");
      s.backend.comportamentos.push("gravar-e-abortar");
      await d.getByRole("button", { name: "Confirmar recebimento em Dinheiro" }).click();
      await d.getByText(MSG_PENDENTE).waitFor();
      await d.getByRole("button", { name: "Tentar novamente" }).click();
      await s.pagina.getByText("Recebimento registrado.").waitFor();
      assert.equal(s.backend.posts.length, 2);
      assert.equal(
        s.backend.posts[1].corpo.idempotencyKey,
        s.backend.posts[0].corpo.idempotencyKey,
      );
      assert.equal(s.backend.gravados.recebimento, 1);
      assert.equal(s.backend.venda.valorPago, 50);
    } finally {
      await s.encerrar();
    }
  });

  test("Dar baixa: abre o recebimento da parcela, nada é enviado sem escolher a forma, e a forma é a escolhida", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Dar baixa" }).first().click();
      const d = s.dialogo();
      await d.getByText("Receber parcela 1/3").waitFor();
      assert.equal(s.backend.posts.length, 0, "abrir o diálogo não pode enviar nada");
      assert.equal(await d.locator("#receb-valor").inputValue(), "100");
      assert.equal(await d.locator("#receb-valor").getAttribute("readonly"), "");
      assert.equal(
        await d.getByRole("button", { name: "Confirmar recebimento" }).isDisabled(),
        true,
      );

      await s.escolher("#receb-forma", "Dinheiro");
      await d.getByRole("button", { name: "Confirmar recebimento em Dinheiro" }).click();
      await s.pagina.getByText("Parcela baixada.").waitFor();
      assert.equal(s.backend.posts.length, 1);
      assert.equal(s.backend.posts[0].corpo.formaPagamento, "DINHEIRO");
      assert.equal("modalidade" in s.backend.posts[0].corpo, false);
      assert.equal(s.backend.posts[0].corpo.parcelaId, "parcela-1");
      assert.ok(s.backend.posts[0].corpo.idempotencyKey);
      assert.equal(s.backend.venda.parcelas[0].formaPagamento, "DINHEIRO");
    } finally {
      await s.encerrar();
    }
  });

  test("Dar baixa com resposta perdida: nova tentativa da MESMA parcela usa a mesma chave", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Dar baixa" }).first().click();
      await s.escolher("#receb-forma", "PIX");
      s.backend.comportamentos.push("gravar-e-abortar");
      await s.dialogo().getByRole("button", { name: "Confirmar recebimento em PIX" }).click();
      await s.dialogo().getByText(MSG_PENDENTE).waitFor();
      await s.dialogo().getByRole("button", { name: "Tentar novamente" }).click();
      await s.pagina.getByText("Parcela baixada.").waitFor();
      assert.equal(
        s.backend.posts[1].corpo.idempotencyKey,
        s.backend.posts[0].corpo.idempotencyKey,
      );
      assert.equal(s.backend.gravados.baixa, 1);
      // Item 4 — o PIX identifica a (única) adquirente ativa que recebeu.
      assert.equal(s.backend.posts[0].corpo.adquirenteId, ADQUIRENTE);
      assert.equal("bandeira" in s.backend.posts[0].corpo, false);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Fase 5.3 — formas de pagamento fechadas ──────────────────────────────────────────────────────────────────────

describe("Fase 5.3 — formas de pagamento fechadas", () => {
  /** Rótulos das opções de um select do diálogo (fecha a lista depois). */
  async function opcoesDo(s, id) {
    await s.dialogo().locator(id).click();
    const opcoes = await s.pagina.getByRole("option").allInnerTexts();
    await s.pagina.keyboard.press("Escape");
    return opcoes.map((texto) => texto.trim());
  }

  test("recebimento, baixa e caixa oferecem só as quatro formas recebíveis, com rótulo — nunca FIADO", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const esperadas = ["Dinheiro", "PIX", "Cartão de débito", "Cartão de crédito"];
      assert.deepEqual(await opcoesDo(s, "#receb-forma"), esperadas);
      await s.dialogo().getByRole("button", { name: "Voltar" }).click();

      await s.pagina.getByRole("button", { name: "Dar baixa" }).first().click();
      assert.deepEqual(await opcoesDo(s, "#receb-forma"), esperadas);
      await s.dialogo().getByRole("button", { name: "Voltar" }).click();

      await s.abrirCaixa();
      await s.pagina.getByRole("button", { name: "Entrada" }).click();
      assert.deepEqual(await opcoesDo(s, "#mov-forma"), esperadas);
      assert.equal(s.backend.posts.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("cartão de crédito: exige adquirente e parcelas; o payload leva código, adquirente e parcelas, sem modalidade", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const d = s.dialogo();
      await d.locator("#receb-valor").fill("60");
      await s.escolher("#receb-forma", "Cartão de crédito");
      const confirmar = d.getByRole("button", {
        name: "Confirmar recebimento em Cartão de crédito",
      });
      assert.equal(await confirmar.isDisabled(), true, "sem adquirente não envia");
      await s.escolher("#receb-adquirente", "Adquirente Fictícia");
      assert.equal(await confirmar.isDisabled(), true, "sem parcelas não envia");
      await s.escolher("#receb-parcelas", "3x");
      assert.equal(await confirmar.isDisabled(), true, "sem bandeira não envia");
      await s.escolher("#receb-bandeira", "Visa");
      // Até 3x a loja absorve a tarifa: prévia sem acréscimo e sem confirmação.
      await d.getByTestId("previa-pagamento").getByText("Valor original").waitFor();
      assert.equal(await d.locator("#receb-confirmar-acrescimo").count(), 0);
      await confirmar.click();
      await s.pagina.getByText("Recebimento registrado.").waitFor();
      const corpo = s.backend.posts[0].corpo;
      assert.equal(corpo.forma, "CARTAO_DE_CREDITO");
      assert.equal(corpo.adquirenteId, ADQUIRENTE);
      assert.equal(corpo.parcelas, 3);
      assert.equal(corpo.bandeira, "VISA");
      assert.equal(corpo.valor, 60);
      assert.equal("modalidade" in corpo, false);
      assert.equal("valorCobradoConfirmado" in corpo, false);
    } finally {
      await s.encerrar();
    }
  });

  test("Item 4 — crédito em 6x: prévia oficial com acréscimo, confirmação obrigatória e total confirmado no corpo", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const d = s.dialogo();
      await d.locator("#receb-valor").fill("60");
      await s.escolher("#receb-forma", "Cartão de crédito");
      await s.escolher("#receb-adquirente", "Adquirente Fictícia");
      await s.escolher("#receb-parcelas", "6x (com acréscimo ao cliente)");
      await s.escolher("#receb-bandeira", "Mastercard");
      const previa = d.getByTestId("previa-pagamento");
      await previa.getByText("Acréscimo do parcelamento", { exact: true }).waitFor();
      const texto = (await previa.innerText()).replace(/\s+/g, " ");
      // 6% sobre 60,00: menor total com total − round(total × 6%) ≥ 60,00 → 63,83.
      assert.match(texto, /Valor original R\$\s60,00/);
      assert.match(texto, /Acréscimo do parcelamento \+ R\$\s3,83/);
      assert.match(texto, /Total a cobrar do cliente R\$\s63,83/);
      assert.doesNotMatch(texto, /%/, "o percentual não aparece para o operador");
      const confirmar = d.getByRole("button", {
        name: "Confirmar recebimento em Cartão de crédito",
      });
      assert.equal(await confirmar.isDisabled(), true, "sem marcar a confirmação não envia");
      await d.locator("#receb-confirmar-acrescimo").check();
      await confirmar.click();
      await s.pagina.getByText("Recebimento registrado.").waitFor();
      const corpo = s.backend.posts.at(-1).corpo;
      assert.equal(corpo.valor, 60, "o valor da linha continua sendo o original");
      assert.equal(corpo.valorCobradoConfirmado, 63.83);
      assert.equal(corpo.bandeira, "MASTERCARD");
      assert.equal(corpo.parcelas, 6);
      const ultimaPrevia = s.backend.previas.at(-1);
      assert.deepEqual(
        { forma: ultimaPrevia.forma, valor: ultimaPrevia.valor, parcelas: ultimaPrevia.parcelas },
        { forma: "CARTAO_DE_CREDITO", valor: 60, parcelas: 6 },
      );
    } finally {
      await s.encerrar();
    }
  });

  test("débito: adquirente e bandeira (1 parcela automática); PIX com a única adquirente já escolhida, sem parcelas nem bandeira", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Dar baixa" }).first().click();
      const d = s.dialogo();
      await s.escolher("#receb-forma", "PIX");
      // Item 4 — com uma única adquirente ativa, o PIX já vem com ela; sem parcelas nem bandeira.
      await d.locator("#receb-adquirente").getByText("Adquirente Fictícia").waitFor();
      assert.equal(await d.locator("#receb-parcelas").count(), 0);
      assert.equal(await d.locator("#receb-bandeira").count(), 0);
      await s.escolher("#receb-forma", "Cartão de débito");
      assert.equal(await d.locator("#receb-parcelas").count(), 0);
      await s.escolher("#receb-adquirente", "Adquirente Fictícia");
      await s.escolher("#receb-bandeira", "Elo");
      await d.getByRole("button", { name: "Confirmar recebimento em Cartão de débito" }).click();
      await s.pagina.getByText("Parcela baixada.").waitFor();
      const corpo = s.backend.posts[0].corpo;
      assert.deepEqual(
        {
          formaPagamento: corpo.formaPagamento,
          adquirenteId: corpo.adquirenteId,
          parcelas: corpo.parcelas,
          bandeira: corpo.bandeira,
        },
        {
          formaPagamento: "CARTAO_DE_DEBITO",
          adquirenteId: ADQUIRENTE,
          parcelas: 1,
          bandeira: "ELO",
        },
      );
    } finally {
      await s.encerrar();
    }
  });

  test("Item 4 — PIX sem adquirente: com uma adquirente ativa ela vem escolhida, mas 'Sem adquirente (isento)' envia o PIX sem adquirenteId", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Dar baixa" }).first().click();
      const d = s.dialogo();
      await s.escolher("#receb-forma", "PIX");
      await d.locator("#receb-adquirente").getByText("Adquirente Fictícia").waitFor();
      assert.match(await d.locator('label[for="receb-adquirente"]').innerText(), /opcional/i);
      await s.escolher("#receb-adquirente", "Sem adquirente (isento)");
      // Escolha manual: nada é preenchido sozinho de novo.
      await dormir(300);
      assert.equal(
        (await d.locator("#receb-adquirente").innerText()).trim(),
        "Sem adquirente (isento)",
      );
      await d.getByRole("button", { name: "Confirmar recebimento em PIX" }).click();
      await s.pagina.getByText("Parcela baixada.").waitFor();
      const corpo = s.backend.posts.at(-1).corpo;
      assert.equal(corpo.formaPagamento, "PIX");
      assert.equal("adquirenteId" in corpo, false);
    } finally {
      await s.encerrar();
    }
  });

  test("recusa da API (400): o motivo específico aparece e o diálogo continua aberto e preenchido", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const d = s.dialogo();
      await d.locator("#receb-valor").fill("40");
      await s.escolher("#receb-forma", "Cartão de crédito");
      await s.escolher("#receb-adquirente", "Adquirente Fictícia");
      await s.escolher("#receb-parcelas", "1x");
      await s.escolher("#receb-bandeira", "Visa");
      s.backend.comportamentos.push("erro-400");
      await d.getByRole("button", { name: "Confirmar recebimento em Cartão de crédito" }).click();
      await s.pagina.getByText("Recusado (fictício).").waitFor();
      assert.equal(await d.isVisible(), true);
      assert.equal(await d.locator("#receb-valor").inputValue(), "40");
      assert.equal((await d.locator("#receb-forma").innerText()).trim(), "Cartão de crédito");
      assert.equal((await d.locator("#receb-parcelas").innerText()).trim(), "1x");
      assert.equal((await d.locator("#receb-bandeira").innerText()).trim(), "Visa");
    } finally {
      await s.encerrar();
    }
  });

  test("Correção D2: recebimento de 150 em 3 × 100 — parcela 1 quitada, 2 parcial (saldo 50); a baixa da 2 oferece e envia só os 50", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      await s.pagina.getByRole("button", { name: "Receber pagamento" }).click();
      const d = s.dialogo();
      await d.locator("#receb-valor").fill("150");
      await s.escolher("#receb-forma", "Dinheiro");
      await d.getByRole("button", { name: "Confirmar recebimento em Dinheiro" }).click();
      await s.pagina.getByText("Recebimento registrado.").waitFor();
      await s.pagina.locator('[data-parcela="2"][data-situacao="parcial"]').waitFor();

      const situacoes = await s.pagina
        .locator("[data-parcela]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-situacao")));
      assert.deepEqual(situacoes, ["quitada", "parcial", "aberta"]);
      const linha2 = (await s.pagina.locator('[data-parcela="2"]').innerText()).replace(
        /\s+/g,
        " ",
      );
      assert.match(linha2, /recebido R\$\s50,00 · saldo R\$\s50,00/);
      assert.match(linha2, /Parcialmente paga/i);
      assert.equal(
        await s.pagina
          .locator('[data-parcela="1"]')
          .getByRole("button", { name: "Dar baixa" })
          .count(),
        0,
      );

      await s.pagina
        .locator('[data-parcela="2"]')
        .getByRole("button", { name: "Dar baixa" })
        .click();
      await d.getByText("Receber parcela 2/3").waitFor();
      assert.equal(await d.locator("#receb-valor").inputValue(), "50");
      assert.equal(await d.locator("#receb-valor").getAttribute("readonly"), "");
      const parcela = (await d.locator('dl[aria-label="Parcela"]').innerText()).replace(
        /\s+/g,
        " ",
      );
      assert.match(
        parcela,
        /Valor original da parcela R\$\s100,00 Já recebido R\$\s50,00 Saldo da parcela R\$\s50,00/,
      );
      await s.escolher("#receb-forma", "PIX");
      await d.getByRole("button", { name: "Confirmar recebimento em PIX" }).click();
      await s.pagina.getByText("Parcela baixada.").waitFor();
      const corpo = s.backend.posts.at(-1).corpo;
      assert.equal(corpo.formaPagamento, "PIX");
      assert.equal(corpo.valor, 50);
      await s.pagina.locator('[data-parcela="2"][data-situacao="quitada"]').waitFor();
      assert.equal(await s.pagina.locator('[data-parcela="3"][data-situacao="aberta"]').count(), 1);
    } finally {
      await s.encerrar();
    }
  });

  test("venda fiada: o saldo aparece como valor a receber, nunca como pagamento recebido", async () => {
    const s = await novaSessao();
    try {
      await s.abrirVenda();
      const texto = await s.pagina.locator("main").innerText();
      assert.match(texto, /Fiado — saldo a receber/);
      assert.match(texto, /Ainda não recebido · 3 de 3 parcela\(s\) em aberto/);
      assert.match(texto, /Nenhum pagamento registrado\./);
    } finally {
      await s.encerrar();
    }
  });

  test("caixa: resumo por forma com os rótulos do backend; só Dinheiro marcado como gaveta", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      const texto = await s.pagina.locator("main").innerText();
      assert.match(texto, /Por forma de pagamento/);
      assert.match(texto, /Dinheiro \(gaveta\)\s+R\$\s100,00/);
      assert.match(texto, /PIX\s+R\$\s134,00/);
      assert.match(texto, /Cartão de crédito\s+R\$\s130,00/);
      assert.match(texto, /Cartão de débito\s+R\$\s130,00/);
    } finally {
      await s.encerrar();
    }
  });
});

describe("Fase 8.6 — pendências de vendas e fiado no caixa", () => {
  test("C-08: lista estoque não devolvido e efeitos pendentes; cada ação chama a rota da venda e a linha some", async () => {
    const s = await novaSessao();
    s.backend.pendencias.restauracoes.push({
      vendaId: "venda-pend-1",
      vendaCodigo: "VENDA-2026-11-20-0001",
      vendaStatus: "CANCELADA",
      eventoId: "ev-1",
      eventoTipo: "integral",
      eventoDataHora: AGORA,
      itemId: "item-1",
      codProduto: "PRD-9001-AZUL-M",
      nome: "Vestido Fictício",
      quantidade: 2,
      estado: "requer_intervencao",
      tentativas: 3,
      ultimaTentativaEm: AGORA,
      proximaTentativaEm: null,
      ultimaFalha: {
        classe: "ReferenciaDeEstoqueAusenteErro",
        codigo: "PRODUTO_EXCLUIDO_OU_INEXISTENTE",
        mensagem: "O produto foi excluído ou não existe.",
        em: AGORA,
      },
    });
    for (const efeito of ["caixa", "agregados"]) {
      s.backend.pendencias.efeitos.push({
        vendaId: "venda-pend-2",
        vendaCodigo: "VENDA-2026-11-20-0002",
        vendaStatus: "CANCELADA",
        clienteNome: "Cliente Fictícia",
        eventoId: "ev-2",
        eventoTipo: "integral",
        efeito,
        registradoEm: AGORA,
      });
    }
    try {
      await s.pagina.goto(`${BASE}/vendas/pendencias`);
      const estoque = s.pagina.getByRole("region", { name: "Estoque não devolvido" });
      const efeitos = s.pagina.getByRole("region", { name: "Cancelamentos com efeitos pendentes" });
      await estoque.getByText("VENDA-2026-11-20-0001").waitFor({ timeout: 60_000 });
      const textoEstoque = await estoque.innerText();
      assert.match(textoEstoque, /Vestido Fictício/);
      assert.match(textoEstoque, /Requer intervenção/i);
      assert.match(textoEstoque, /O produto foi excluído ou não existe\./);
      const textoEfeitos = await efeitos.innerText();
      assert.match(textoEfeitos, /Cliente Fictícia/);
      assert.match(textoEfeitos, /Lançamento no caixa/i);
      assert.match(textoEfeitos, /Totais de cliente e vendedor/i);

      await estoque
        .getByRole("button", {
          name: "Tentar de novo devolver o estoque da venda VENDA-2026-11-20-0001",
        })
        .click();
      await estoque.getByText("Nenhuma devolução de estoque pendente").waitFor();
      await efeitos
        .getByRole("button", { name: "Concluir pendências da venda VENDA-2026-11-20-0002" })
        .click();
      await efeitos.getByText("Nenhum efeito pendente").waitFor();
      assert.deepEqual(s.backend.acoesPendencias, [
        "restauracao-estoque/reconciliacao:venda-pend-1",
        "efeitos-pendentes/conclusao:venda-pend-2",
      ]);
      assert.deepEqual(s.backend.naoPrevistas, []);
    } finally {
      await s.encerrar();
    }
  });

  test("C-09: o caixa mostra as vendas no fiado à parte, sem somar ao dinheiro recebido", async () => {
    const s = await novaSessao();
    s.backend.caixa.fiado = { quantidadeVendas: 2, valorFinanciado: 450, saldoEmAberto: 300 };
    try {
      await s.abrirCaixa();
      const secao = s.pagina.getByRole("region", { name: "Vendas no fiado (a receber)" });
      await secao.waitFor();
      const texto = await secao.innerText();
      assert.match(texto, /Vendas com fiado\s+2/);
      assert.match(texto, /Valor financiado\s+R\$\s450,00/);
      assert.match(texto, /Ainda a receber\s+R\$\s300,00/);
    } finally {
      await s.encerrar();
    }
  });

  test("C-09: sem vendas no fiado, a seção não aparece", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      assert.equal(
        await s.pagina.getByRole("region", { name: "Vendas no fiado (a receber)" }).count(),
        0,
      );
    } finally {
      await s.encerrar();
    }
  });

  test("D-10: alterar a própria senha — senha atual errada aparece no campo; sucesso encerra a sessão e pede login", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await s.pagina.getByRole("button", { name: "Menu do usuário" }).click();
      await s.pagina.getByRole("menuitem", { name: "Alterar minha senha" }).click();
      const d = s.dialogo();
      await d.getByRole("heading", { name: "Alterar minha senha" }).waitFor();

      // Validação local: nova curta e confirmação diferente — nada é enviado.
      await d.locator("#senha-atual").fill("errada");
      await d.locator("#senha-nova").fill("curta");
      await d.locator("#senha-nova-confirmacao").fill("outra");
      await d.getByRole("button", { name: "Alterar senha" }).click();
      await d.getByText("A nova senha deve ter ao menos 8 caracteres.").waitFor();
      assert.equal(s.backend.trocasDeSenha.length, 0);

      // Recusa do backend no campo da senha atual; o diálogo continua aberto.
      await d.locator("#senha-nova").fill("nova-senha-ficticia");
      await d.locator("#senha-nova-confirmacao").fill("nova-senha-ficticia");
      await d.getByRole("button", { name: "Alterar senha" }).click();
      await d.getByText("A senha atual não confere.").waitFor();
      assert.equal(s.backend.trocasDeSenha.length, 1);

      await d.locator("#senha-atual").fill("senha-atual-ficticia");
      await d.getByRole("button", { name: "Alterar senha" }).click();
      await s.pagina.waitForURL(/\/login/, { timeout: 15_000 });
      assert.deepEqual(s.backend.trocasDeSenha[1], {
        senhaAtual: "senha-atual-ficticia",
        novaSenha: "nova-senha-ficticia",
      });
      assert.equal(
        await s.pagina.evaluate(() => localStorage.getItem("mariela.accessToken")),
        null,
        "a sessão local precisa ser encerrada",
      );
    } finally {
      await s.encerrar();
    }
  });

  test("C-13: contas a receber mostra o resumo, as parcelas vencidas e filtra só quem tem vencido", async () => {
    const s = await novaSessao();
    try {
      await s.pagina.goto(`${BASE}/contas-a-receber`);
      const resumo = s.pagina.getByRole("region", { name: "Resumo a receber" });
      await resumo.waitFor({ timeout: 60_000 });
      const textoResumo = await resumo.innerText();
      assert.match(textoResumo, /Total em aberto\s+R\$\s150,00/i);
      assert.match(textoResumo, /Vencido\s+R\$\s50,00/i);
      assert.match(textoResumo, /A vencer\s+R\$\s100,00/i);

      const lista = s.pagina.getByRole("list", { name: "Clientes com valores a receber" });
      assert.equal(await lista.getByRole("listitem").count(), 2);
      const atrasada = lista.getByRole("listitem", { name: "Cliente Atrasada" });
      assert.match(await atrasada.innerText(), /Vencida há 10 dia\(s\)/i);

      await s.pagina.getByLabel("Só clientes com parcelas vencidas").click();
      await esperarAte(
        async () => (await lista.getByRole("listitem").count()) === 1,
        "filtro de vencidos",
      );
      assert.equal(await lista.getByRole("listitem", { name: "Cliente Em Dia" }).count(), 0);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Foco no menu do usuário (cabeçalho) → "Alterar minha senha" ──────────────────────────────────────────────────

describe("menu do usuário: 'Alterar minha senha' não tem o foco disputado pelo menu", () => {
  /**
   * Navega pelas setas até o item `rotulo`. O Radix move o foco de forma ASSÍNCRONA (setTimeout) depois de cada seta:
   * ler `document.activeElement` logo após a tecla ainda vê o item anterior (mesma corrida que falhou no CI em
   * integracao.ui.mjs). Por isso espera o foco estar num item do menu e, a cada seta, espera o foco MUDAR.
   */
  async function navegarNoMenuAte(pagina, rotulo, maxTeclas) {
    const focoAtual = () =>
      pagina.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
    await pagina.waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem");
    for (let i = 0; i < maxTeclas; i += 1) {
      const atual = await focoAtual();
      if (atual === rotulo) return;
      await pagina.keyboard.press("ArrowDown");
      await pagina.waitForFunction(
        (anterior) => (document.activeElement?.textContent?.trim() ?? "") !== anterior,
        atual,
      );
    }
  }

  /** Registra toda saída de foco de DENTRO do diálogo para FORA dele (o menu roubando o foco). */
  async function vigiarSaidasDeFoco(pagina) {
    await pagina.evaluate(() => {
      window.__saidasDeFoco = [];
      const dentro = (el) => !!el?.closest?.('[role="dialog"],[role="alertdialog"]');
      document.addEventListener(
        "focusout",
        (evento) => {
          if (!dentro(evento.target) || (evento.relatedTarget && dentro(evento.relatedTarget)))
            return;
          window.__saidasDeFoco.push(
            evento.relatedTarget
              ? evento.relatedTarget.getAttribute("aria-label") ||
                  evento.relatedTarget.getAttribute("role") ||
                  "?"
              : "BODY",
          );
        },
        true,
      );
    });
  }
  const saidas = (s) => s.pagina.evaluate(() => window.__saidasDeFoco);
  const focoDentroDoDialogo = (s) =>
    s.pagina.evaluate(
      () => !!document.activeElement?.closest('[role="dialog"],[role="alertdialog"]'),
    );
  const focoNoBotaoDoMenu = (s) =>
    s.pagina.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Menu do usuário",
    );

  async function abrirAlterarSenhaPeloMouse(s) {
    await s.pagina.getByRole("button", { name: "Menu do usuário" }).click();
    await s.pagina.getByRole("menuitem", { name: "Alterar minha senha" }).click();
    await s.dialogo().getByRole("heading", { name: "Alterar minha senha" }).waitFor();
    await s.pagina.getByRole("menu").waitFor({ state: "detached" });
  }

  test("pelo mouse: foco no diálogo, digitação imediata na senha atual sem perda; Cancelar devolve o foco ao botão", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await vigiarSaidasDeFoco(s.pagina);
      await abrirAlterarSenhaPeloMouse(s);
      assert.equal(await focoDentroDoDialogo(s), true);
      assert.deepEqual(await saidas(s), [], "o menu não tira o foco do diálogo");
      const atual = s.dialogo().locator("#senha-atual");
      await atual.fill("");
      await atual.pressSequentially("senha-atual-ficticia");
      assert.equal(await atual.inputValue(), "senha-atual-ficticia", "nenhuma tecla perdida");
      assert.deepEqual(await saidas(s), []);
      await s.dialogo().getByRole("button", { name: "Cancelar" }).click();
      await s.dialogo().waitFor({ state: "detached" });
      await focoNoBotaoDoMenu(s);
      assert.equal(s.backend.trocasDeSenha.length, 0, "cancelar não envia nada");
    } finally {
      await s.encerrar();
    }
  });

  test("Esc fecha o diálogo e devolve o foco ao botão 'Menu do usuário'", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await vigiarSaidasDeFoco(s.pagina);
      await abrirAlterarSenhaPeloMouse(s);
      assert.deepEqual(await saidas(s), []);
      await s.pagina.keyboard.press("Escape");
      await s.dialogo().waitFor({ state: "detached" });
      await focoNoBotaoDoMenu(s);
      assert.equal(s.backend.trocasDeSenha.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("teclado: Enter abre o menu, setas chegam a 'Alterar minha senha', Enter abre o diálogo; Tab/Shift+Tab ficam nele; Esc devolve o foco", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await vigiarSaidasDeFoco(s.pagina);
      await s.pagina.getByRole("button", { name: "Menu do usuário" }).focus();
      await s.pagina.keyboard.press("Enter");
      await s.pagina.getByRole("menu").waitFor();
      await navegarNoMenuAte(s.pagina, "Alterar minha senha", 4);
      assert.equal(
        await s.pagina.evaluate(() => document.activeElement?.textContent?.trim()),
        "Alterar minha senha",
      );
      await s.pagina.keyboard.press("Enter");
      await s.dialogo().getByRole("heading", { name: "Alterar minha senha" }).waitFor();
      await s.pagina.getByRole("menu").waitFor({ state: "detached" });
      assert.equal(await focoDentroDoDialogo(s), true);
      for (const tecla of [
        "Tab",
        "Tab",
        "Tab",
        "Shift+Tab",
        "Shift+Tab",
        "Shift+Tab",
        "Shift+Tab",
      ]) {
        await s.pagina.keyboard.press(tecla);
        assert.equal(await focoDentroDoDialogo(s), true, `foco preso no diálogo após ${tecla}`);
      }
      assert.deepEqual(await saidas(s), [], "o foco nunca saiu do diálogo enquanto aberto");
      await s.pagina.keyboard.press("Escape");
      await s.dialogo().waitFor({ state: "detached" });
      await focoNoBotaoDoMenu(s);
    } finally {
      await s.encerrar();
    }
  });

  test("fechar o menu SEM escolher (Esc) mantém o padrão: o foco volta ao botão e nenhum diálogo abre", async () => {
    const s = await novaSessao();
    try {
      await s.abrirCaixa();
      await s.pagina.getByRole("button", { name: "Menu do usuário" }).click();
      await s.pagina.getByRole("menuitem", { name: "Alterar minha senha" }).waitFor();
      await s.pagina.keyboard.press("Escape");
      await s.pagina.getByRole("menu").waitFor({ state: "detached" });
      await focoNoBotaoDoMenu(s);
      assert.equal(await s.dialogo().count(), 0);
    } finally {
      await s.encerrar();
    }
  });
});
