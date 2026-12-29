/**
 * Fase 8.3 — testes de INTERFACE da integração funcional do Backoffice, no app real (React, roteador, React Query,
 * cliente HTTP) rodando no Vite local e dirigido pelo Chrome do sistema via Playwright (mesma infraestrutura de
 * `operacoes.ui.mjs`).
 *
 * Executar:  node --test --test-concurrency=1 tests/ui/integracao.ui.mjs
 *
 * Cobre:
 *   - F-08  edição de adquirente, fornecedor, vendedor(a), campanha e coleção: 400 da API mantém o diálogo aberto com
 *           o que foi digitado; corrigir e salvar fecha o diálogo e atualiza o registro.
 *   - DT-02 cadastro de produto com `idempotencyKey`: criação normal; timeout depois de gravar + "Tentar novamente"
 *           com a MESMA chave (um produto); duplo clique e envios simultâneos (uma requisição); 409
 *           IDEMPOTENCY_KEY_CONFLICT com mensagem clara; novo cadastro independente com chave nova; a chave nunca
 *           aparece na tela. DT-01: exclusão de produto com estoque mostra o 409 PRODUCT_HAS_STOCK da API.
 *   - F-05  histórico de movimentações de estoque: acesso, vazio, paginação, filtros combinados (query enviada),
 *           erro HTTP, 400 de parâmetro inválido e registro antigo sem `origem`.
 *   - F-09  filtro e busca das vendas por TODAS as formas (sem duplicar resultados).
 *   - F-10  cabeçalho do detalhe com todas as formas e valores individuais (inclui FIADO e recebimento posterior).
 *   - F-12  card da venda derivado de `pagamentos`/`parcelas` (as respostas não trazem `totalParcelas`).
 *   - F-11  caixa sem a linha/métrica "Recebimentos" (constante 0 no backend).
 *   - Item 1 senha do vendedor: na criação, senha e confirmação visíveis e validadas (obrigatória, mínimo, conferência);
 *           na edição, nenhum campo ou mensagem de senha e o PUT sem `senha`/`confirmacaoSenha`; a redefinição segue
 *           pelo `SenhaDialog` (`PATCH /vendedores/:id/senha`).
 *   - Item 2 Instagram no produto (link opcional + status manual) no `ProdutoForm`: cadastro e edição em Produtos e
 *           cadastro dentro da aquisição; padrão "Não publicado" (inclusive produto antigo sem os campos); link inválido
 *           ou perigoso não é enviado; prévia só com texto e link seguro em nova aba; limpar/alterar/remover o link;
 *           erro 400 do backend no campo; status discreto na listagem.
 *
 * Isolamento — NENHUMA chamada real: o Vite sobe com `VITE_USE_MOCK_API=false` e `VITE_API_URL` num caminho FICTÍCIO
 * da mesma origem, atendido por um backend FALSO em memória (dados fictícios). Toda requisição para fora de
 * `localhost:<porta>` é ABORTADA e registrada.
 *
 * Nome sem `.test.` de propósito: `bun test tests/unit` não deve tentar rodar este arquivo.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORTA = Number(process.env.UI_PORT ?? 5325);
const BASE = `http://localhost:${PORTA}`;
const PREFIXO_API_FICTICIA = "/__api_ficticia__";
const API = `${BASE}${PREFIXO_API_FICTICIA}/api/v1`;

const AGORA = "2026-11-20T14:00:00.000Z";
const MSG_PENDENTE = "O servidor não confirmou a operação anterior";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ADQ_A = "adquirente-ficticia-a";
const ADQ_B = "adquirente-ficticia-b";
const PRODUTO_COM_ESTOQUE = "produto-ficticio-estoque";
const VARIANTE_AZUL = "variante-ficticia-azul";
const VARIANTE_ROSA = "variante-ficticia-rosa";
const TAM_M = "tamanho-ficticio-m";
const TAM_G = "tamanho-ficticio-g";
const TAM_P_ROSA = "tamanho-ficticio-p-rosa";
const CAIXA = "caixa-ficticio-1";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperarAte(condicao, descricao, timeout = 10_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    if (await condicao()) return;
    await dormir(100);
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}`);
}

// ─── Dados fictícios ───────────────────────────────────────────────────────────────────────────────────────────────

function adquirente(id, nome) {
  return {
    id,
    nome,
    ativo: true,
    observacao: null,
    excluidoEm: null,
    criadoEm: AGORA,
    atualizadoEm: AGORA,
    tabelaTarifas: [{ id: `${id}-t1`, modalidade: "credito", parcelas: 1, percentual: 3 }],
  };
}

function fornecedor() {
  return {
    id: "fornecedor-ficticio-1",
    codigo: "FOR-9001",
    nome: "Fornecedor Fictício",
    foto: null,
    contato: "Contato Fictício",
    telefone: "83900000021",
    email: "fornecedor@ficticio.test",
    cnpj: "",
    instagram: "",
    observacao: "",
    endereco: null,
    criadoEm: AGORA,
    atualizadoEm: AGORA,
    produtosVinculados: 0,
    valorEmCusto: 0,
    ultimaEntrada: null,
  };
}

function vendedor() {
  return {
    id: "vendedor-ficticio-1",
    codigo: "VEN-9001",
    nome: "Vendedora Fictícia",
    foto: null,
    telefone: "83900000031",
    dataNascimento: null,
    observacao: "",
    ativo: true,
    criadoEm: AGORA,
    atualizadoEm: AGORA,
    vendas: 0,
    totalVendido: 0,
    ultimaVenda: null,
  };
}

function periodo(id, codigo, nome) {
  return {
    id,
    codigo,
    nome,
    descricao: "",
    inicio: "2026-01-01",
    fim: "2026-12-31",
    ativo: true,
    destaque: false,
    banner: false,
    fotoDestaque: null,
    fotoBanner: null,
    criadoEm: AGORA,
    atualizadoEm: AGORA,
    produtosVinculados: 0,
  };
}

function produtoComEstoque() {
  return {
    id: PRODUTO_COM_ESTOQUE,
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
    quantidadeTotal: 3,
    estoqueZeradoEm: null,
    variantes: [
      {
        id: VARIANTE_AZUL,
        codVariante: "PRD-9001-AZUL",
        cor: "Azul",
        quantidadeVariante: 3,
        foto: null,
        video: null,
        tamanhos: [{ id: TAM_M, tamanho: "M", quantidade: 3 }],
      },
    ],
    midias: [],
    criadoEm: AGORA,
    atualizadoEm: AGORA,
  };
}

/** Produto como o backend devolveria após o POST (sem estoque: o cadastro inicial não cria variantes). */
function produtoCriado(id, numero, corpo) {
  const { idempotencyKey: _chave, ...dados } = corpo;
  return {
    id,
    codProduto: `PRD-${String(9100 + numero)}`,
    // Item 2 — como o backend grava: link vazio/ausente = null; status ausente = NAO_PUBLICADO.
    instagramStatus: "NAO_PUBLICADO",
    descricao: "",
    colecaoId: null,
    campanhaId: null,
    fornecedorId: null,
    ehPromocao: false,
    precoPromocional: null,
    quantidadeTotal: 0,
    estoqueZeradoEm: null,
    variantes: [],
    midias: [],
    criadoEm: AGORA,
    atualizadoEm: AGORA,
    ...dados,
    instagramUrl: dados.instagramUrl?.trim() || null,
  };
}

const AQUISICAO_RASCUNHO = "aquisicao-ficticia-rascunho";

/** Item 2 — aquisição em rascunho, ainda sem itens (só para abrir "Adicionar produto"). */
function aquisicaoRascunho() {
  return {
    id: AQUISICAO_RASCUNHO,
    codAquisicao: "AQ-009001",
    situacao: "rascunho",
    data: "2026-11-20T12:00:00.000Z",
    local: "Local Fictício",
    cidade: "Cidade Fictícia",
    uf: "PB",
    observacao: null,
    valorOperacional: 0,
    complementoOperacional: null,
    itens: [],
    totalMercadorias: 0,
    desembolsoTotal: 0,
    quantidadeProdutos: 0,
    quantidadeUnidades: 0,
    receitaPotencial: 0,
    confirmadaEm: null,
    versao: 0,
    criadoEm: AGORA,
    atualizadoEm: AGORA,
  };
}

/** Resumo de estoque (`GET /estoque`): dá nome aos ids do ledger. */
function resumoEstoque() {
  return [
    {
      produtoId: PRODUTO_COM_ESTOQUE,
      codProduto: "PRD-9001",
      nome: "Vestido Fictício",
      categoria: "Vestidos",
      foto: null,
      fotos: [],
      quantidadeTotal: 5,
      totalVariantes: 2,
      cores: [
        {
          varianteId: VARIANTE_AZUL,
          cor: "Azul",
          quantidade: 3,
          tamanhos: [
            { id: TAM_M, tamanho: "M", quantidade: 2 },
            { id: TAM_G, tamanho: "G", quantidade: 1 },
          ],
        },
        {
          varianteId: VARIANTE_ROSA,
          cor: "Rosa",
          quantidade: 2,
          tamanhos: [{ id: TAM_P_ROSA, tamanho: "P", quantidade: 2 }],
        },
      ],
    },
  ];
}

/**
 * Ledger fictício: 25 movimentações em dias distintos de novembro (a mais nova primeiro na resposta). A nº 3 é um
 * registro antigo SEM `origem` (anterior ao campo); a nº 24 é uma saída de venda com `vendaId`.
 */
function ledgerInicial() {
  const combinacoes = [
    [VARIANTE_AZUL, TAM_M],
    [VARIANTE_AZUL, TAM_G],
    [VARIANTE_ROSA, TAM_P_ROSA],
  ];
  return Array.from({ length: 25 }, (_, i) => {
    const [varianteId, tamanhoId] = combinacoes[i % 3];
    const saida = i % 2 === 1;
    const registro = {
      id: `mov-${String(i + 1).padStart(2, "0")}`,
      produtoId: PRODUTO_COM_ESTOQUE,
      varianteId,
      tamanhoId,
      tipo: saida ? "saida" : "entrada",
      quantidade: 1 + (i % 3),
      saldoResultante: 10 + i,
      motivo: saida ? `Motivo fictício ${i + 1}` : null,
      usuarioId: "usr",
      origem: saida ? "manual" : "cadastro",
      vendaId: null,
      criadoEm: `2026-11-${String(i + 1).padStart(2, "0")}T15:00:00.000Z`,
    };
    if (i === 2) delete registro.origem;
    if (i === 23) Object.assign(registro, { origem: "venda", vendaId: "venda-ficticia-v1" });
    return registro;
  });
}

const PARAMETROS_MOVIMENTACOES = new Set([
  "produtoId",
  "varianteId",
  "tamanhoId",
  "tipo",
  "de",
  "ate",
  "page",
  "limit",
]);

/** `de`/`ate` como dias civis de Brasília (UTC−3), inclusivos — como o backend. */
const diaCivil = (iso) =>
  new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 10);

function pagamento(id, forma, valor, extra = {}) {
  return { id, forma, valor, dataPagamento: AGORA, parcelas: 1, adquirenteId: null, ...extra };
}

function parcela(numero, total, valor, recebido, formaRecebida = null) {
  const saldo = Math.round((valor - recebido) * 100) / 100;
  return {
    id: `parcela-${numero}`,
    numero,
    total,
    valor,
    vencimento: "2026-12-20",
    pagoEm: saldo === 0 ? AGORA : null,
    formaPagamento: saldo === 0 ? formaRecebida : null,
    valorRecebido: recebido,
    saldo,
    situacao: saldo === 0 ? "quitada" : recebido > 0 ? "parcial" : "aberta",
    recebimentos: [],
  };
}

/** Venda completa (detalhe), no formato de `GET /vendas` e `GET /vendas/:id` — SEM `totalParcelas`/`parcelasPagas`. */
function venda(n, { pagamentos, parcelas = [], valorFinal }) {
  const valorPago = Math.round(pagamentos.reduce((t, p) => t + p.valor, 0) * 100) / 100;
  const valorPendente = Math.round(parcelas.reduce((t, p) => t + p.saldo, 0) * 100) / 100;
  return {
    id: `venda-ficticia-v${n}`,
    codigo: `VEN-910${n}`,
    numero: `910${n}`,
    dataVenda: AGORA,
    clienteId: null,
    clienteNome: `Cliente Fictícia ${n}`,
    vendedorId: null,
    vendedorNome: "Vendedora Fictícia",
    caixaId: null,
    caixaCodigo: "CX-9001",
    totalItens: 1,
    valorBruto: valorFinal,
    descontoPromocional: 0,
    descontoVenda: 0,
    descontoTotal: 0,
    valorFinal,
    valorPago,
    valorPendente,
    valorDevolvido: 0,
    temPromocao: false,
    temDesconto: false,
    formaPagamento: pagamentos[0]?.forma ?? "FIADO",
    status: valorPendente > 0 ? "em_pagamento" : "concluida",
    observacao: "",
    itens: [
      {
        id: `item-${n}`,
        produtoId: PRODUTO_COM_ESTOQUE,
        codProduto: "PRD-9001",
        nome: "Vestido Fictício",
        categoria: "Vestidos",
        varianteId: null,
        codVariante: null,
        cor: null,
        tamanho: "M",
        foto: null,
        quantidade: 1,
        precoOriginal: valorFinal,
        precoPraticado: valorFinal,
        emPromocao: false,
        descontoItem: 0,
        subtotal: valorFinal,
        quantidadeDevolvida: 0,
      },
    ],
    pagamentos,
    parcelas,
    historico: [{ dataHora: AGORA, tipo: "criacao", descricao: "Venda fictícia", autor: "Teste" }],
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

/**
 * Vendas por combinação de formas:
 *   v1 PIX · v2 Dinheiro+PIX · v3 Dinheiro+crédito 3x (adquirente A) · v4 PIX+FIADO (2 parcelas, a 1ª quitada depois
 *   em Dinheiro) · v5 débito (adquirente B) · v6 só FIADO (3 parcelas) · v7 crédito à vista (adquirente B).
 */
function vendasIniciais() {
  return [
    venda(1, { valorFinal: 100, pagamentos: [pagamento("p1", "PIX", 100)] }),
    venda(2, {
      valorFinal: 150,
      pagamentos: [pagamento("p2a", "DINHEIRO", 50), pagamento("p2b", "PIX", 100)],
    }),
    venda(3, {
      valorFinal: 300,
      pagamentos: [
        pagamento("p3a", "DINHEIRO", 60),
        pagamento("p3b", "CARTAO_DE_CREDITO", 240, { parcelas: 3, adquirenteId: ADQ_A }),
      ],
    }),
    venda(4, {
      valorFinal: 100,
      pagamentos: [pagamento("p4a", "PIX", 50), pagamento("p4b", "DINHEIRO", 25)],
      parcelas: [parcela(1, 2, 25, 25, "DINHEIRO"), parcela(2, 2, 25, 0)],
    }),
    venda(5, {
      valorFinal: 80,
      pagamentos: [pagamento("p5", "CARTAO_DE_DEBITO", 80, { adquirenteId: ADQ_B })],
    }),
    venda(6, {
      valorFinal: 90,
      pagamentos: [],
      parcelas: [parcela(1, 3, 30, 0), parcela(2, 3, 30, 0), parcela(3, 3, 30, 0)],
    }),
    venda(7, {
      valorFinal: 120,
      pagamentos: [pagamento("p7", "CARTAO_DE_CREDITO", 120, { adquirenteId: ADQ_B })],
    }),
  ];
}

/**
 * Item 4 — venda com SNAPSHOTS de tarifa (o backend grava; a tela só mostra): crédito 6x com repasse (Visa, tarifa
 * específica 5%: 180,00 → 189,47), PIX com tarifa fixa de R$ 0,50 e um débito ANTERIOR ao Item 4 (sem bandeira,
 * acréscimo nem responsável).
 */
function vendaComTarifas() {
  return venda(8, {
    valorFinal: 230,
    pagamentos: [
      pagamento("p8a", "CARTAO_DE_CREDITO", 180, {
        parcelas: 6,
        adquirenteId: ADQ_A,
        tarifaAplicada: {
          adquirenteId: ADQ_A,
          adquirenteNome: "Adquirente Fictícia A",
          modalidade: "credito",
          bandeira: "VISA",
          parcelas: 6,
          origemConfiguracao: "ESPECIFICA",
          tipoTarifa: "PERCENTUAL",
          percentual: 5,
          valorFixo: null,
          valorOriginal: 180,
          acrescimo: 9.47,
          valorCobrado: 189.47,
          valorBruto: 189.47,
          valorTarifa: 9.47,
          valorLiquido: 180,
          responsavel: "CLIENTE",
          versaoTabela: 3,
        },
      }),
      pagamento("p8b", "PIX", 20, {
        adquirenteId: ADQ_B,
        tarifaAplicada: {
          adquirenteId: ADQ_B,
          adquirenteNome: "Adquirente Fictícia B",
          modalidade: "pix",
          bandeira: null,
          parcelas: 1,
          origemConfiguracao: "PIX",
          tipoTarifa: "FIXO",
          percentual: null,
          valorFixo: 0.5,
          valorOriginal: 20,
          acrescimo: 0,
          valorCobrado: 20,
          valorBruto: 20,
          valorTarifa: 0.5,
          valorLiquido: 19.5,
          responsavel: "LOJA",
          versaoTabela: 1,
        },
      }),
      pagamento("p8c", "CARTAO_DE_DEBITO", 30, {
        adquirenteId: ADQ_B,
        tarifaAplicada: {
          adquirenteId: ADQ_B,
          adquirenteNome: "Adquirente Fictícia B",
          modalidade: "debito",
          parcelas: 1,
          percentual: 1.5,
          valorBruto: 30,
          valorTarifa: 0.45,
          valorLiquido: 29.55,
        },
      }),
    ],
  });
}

/**
 * Item 4 — venda com PIX SEM adquirente (snapshot isento) + crédito 6x, observação da venda e uma devolução parcial
 * rateada entre as duas formas (acréscimo devolvido e tarifa não recuperada gravados no evento).
 */
function vendaComEstornos() {
  const v = venda(9, {
    valorFinal: 100,
    pagamentos: [
      pagamento("p9a", "PIX", 40, {
        tarifaAplicada: {
          adquirenteId: null,
          adquirenteNome: null,
          modalidade: "pix",
          bandeira: null,
          parcelas: 1,
          origemConfiguracao: "SEM_ADQUIRENTE",
          tipoTarifa: "ISENTO",
          percentual: null,
          valorFixo: null,
          valorOriginal: 40,
          acrescimo: 0,
          valorCobrado: 40,
          valorBruto: 40,
          valorTarifa: 0,
          valorLiquido: 40,
          responsavel: "LOJA",
          versaoTabela: null,
        },
      }),
      pagamento("p9b", "CARTAO_DE_CREDITO", 60, { parcelas: 6, adquirenteId: ADQ_A }),
    ],
  });
  v.observacao = "PIX recebido em conta CNPJ Nubank.";
  v.valorDevolvido = 50;
  v.cancelamentos = [
    {
      id: "cancel-9",
      tipo: "parcial",
      motivo: "Troca de tamanho",
      dataHora: AGORA,
      autor: "Backoffice",
      valorDevolvido: 50,
      itens: [],
      idempotencyKey: "chave-9",
      efeitosPosteriores: "concluidos",
      estornos: [
        {
          pagamentoId: "p9a",
          forma: "PIX",
          adquirenteId: null,
          adquirenteNome: null,
          modalidade: "pix",
          bandeira: null,
          valorOriginalDevolvido: 20,
          acrescimoDevolvido: 0,
          valorDevolvidoCliente: 20,
          tarifaNaoRecuperada: 0,
          tarifaRecuperada: 0,
        },
        {
          pagamentoId: "p9b",
          forma: "CARTAO_DE_CREDITO",
          adquirenteId: ADQ_A,
          adquirenteNome: "Adquirente Fictícia A",
          modalidade: "credito",
          bandeira: "VISA",
          valorOriginalDevolvido: 30,
          acrescimoDevolvido: 1.58,
          valorDevolvidoCliente: 31.58,
          tarifaNaoRecuperada: 1.58,
          tarifaRecuperada: 0,
        },
      ],
    },
  ];
  return v;
}

/** Item 4 — resposta pronta de `GET /relatorios/tarifas` (os snapshots da `vendaComTarifas`). */
function relatorioTarifas() {
  const linha = (chave, rotulo, t) => ({ chave, rotulo, ...t });
  const totais = (
    pagamentos,
    valorOriginal,
    valorProcessado,
    tarifas,
    acrescimos,
    absorvidas,
    devolvido = 0,
    acrescimoDevolvido = 0,
    naoRecuperada = 0,
  ) => ({
    pagamentos,
    valorOriginal,
    valorProcessado,
    tarifas,
    acrescimos,
    liquidoEstimado: Math.round((valorProcessado - tarifas) * 100) / 100,
    tarifasAbsorvidas: absorvidas,
    tarifasRepassadas: Math.round((tarifas - absorvidas) * 100) / 100,
    // Item 4 — devolução parcial do crédito 6x (metade): acréscimo devolvido e tarifa não recuperada.
    valorOriginalDevolvido: devolvido,
    acrescimosDevolvidos: acrescimoDevolvido,
    acrescimosRetidos: Math.round((acrescimos - acrescimoDevolvido) * 100) / 100,
    tarifasRecuperadas: 0,
    tarifasNaoRecuperadas: naoRecuperada,
  });
  return {
    periodo: { de: "2026-12-01", ate: "2026-12-31" },
    resumo: totais(3, 230, 239.47, 10.42, 9.47, 0.95, 90, 4.74, 4.74),
    porAdquirente: [
      linha(ADQ_A, "Adquirente Fictícia A", totais(1, 180, 189.47, 9.47, 9.47, 0, 90, 4.74, 4.74)),
      linha(ADQ_B, "Adquirente Fictícia B", totais(2, 50, 50, 0.95, 0, 0.95)),
    ],
    porModalidade: [
      linha("credito", "Crédito", totais(1, 180, 189.47, 9.47, 9.47, 0)),
      linha("debito", "Débito", totais(1, 30, 30, 0.45, 0, 0.45)),
      linha("pix", "PIX", totais(1, 20, 20, 0.5, 0, 0.5)),
    ],
    porBandeira: [
      linha("VISA", "Visa", totais(1, 180, 189.47, 9.47, 9.47, 0)),
      linha("NAO_REGISTRADA", "Não registrada", totais(1, 30, 30, 0.45, 0, 0.45)),
    ],
  };
}

function caixaComResumo() {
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
    movimentacoes: [
      {
        id: "mov-caixa-1",
        dataHora: AGORA,
        tipo: "venda",
        origem: "venda",
        descricao: "Recebimento da parcela 1/2 · Cliente Fictícia 4",
        referencia: null,
        vendaId: "venda-ficticia-v4",
        vendaCodigo: "VEN-9104",
        formaPagamento: "DINHEIRO",
        valor: 25,
        sentido: "entrada",
        observacao: "",
        motivo: null,
      },
    ],
    vendas: [],
    // Fase 8.6 (C-06/C-09) — contrato atual do detalhe: `fiado` no lugar do antigo `recebimentos` (sempre vazio).
    fiado: { quantidadeVendas: 0, valorFinanciado: 0, saldoEmAberto: 0 },
    resumo: {
      valorAbertura: 100,
      totalVendas: 25,
      entradasManuais: 0,
      totalEntradas: 25,
      saidasManuais: 0,
      devolucoes: 12.34,
      totalSaidas: 12.34,
      saldoEsperado: 112.66,
      quantidadeVendas: 1,
      quantidadeMovimentacoes: 1,
      dinheiroEsperado: 112.66,
      porFormaPagamento: [
        {
          forma: "DINHEIRO",
          rotulo: "Dinheiro",
          dinheiroFisico: true,
          entradas: 25,
          saidas: 12.34,
          saldo: 12.66,
        },
      ],
    },
  };
}

// ─── Backend FALSO (em memória) ────────────────────────────────────────────────────────────────────────────────────

function criarBackend() {
  const adquirentes = [
    adquirente(ADQ_A, "Adquirente Fictícia A"),
    adquirente(ADQ_B, "Adquirente Fictícia B"),
  ];
  const fornecedores = [fornecedor()];
  const vendedores = [vendedor()];
  const campanhas = [periodo("campanha-ficticia-1", "CAM-9001", "Campanha Fictícia")];
  const colecoes = [periodo("colecao-ficticia-1", "COL-9001", "Coleção Fictícia")];
  const produtos = [produtoComEstoque()];
  const vendas = vendasIniciais();
  let ledger = ledgerInicial();

  /** Toda escrita recebida: { metodo, caminho, corpo }. */
  const escritas = [];
  /** Toda consulta de movimentações: URLSearchParams como objeto. */
  const consultasMovimentacoes = [];
  /** idempotencyKey → { assinatura, produtoId } — dedupe do cadastro de produto, como o backend (Fase 8.1). */
  const criacoes = new Map();
  /**
   * Comportamento das próximas ESCRITAS (FIFO; vazio ⇒ normal):
   *   { tipo: "erro-400", field, message } | "gravar-e-travar" (o cliente desiste aos 15 s) | { tipo: "lento", ms }
   */
  const comportamentos = [];
  /** Resposta forçada para a próxima consulta de movimentações: { status, corpo } | "vazio". */
  const respostaMovimentacoes = { proxima: null };
  const naoPrevistas = [];

  const json = (route, status, corpo) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(corpo) });

  const paginado = (data) => ({
    data,
    meta: { total: data.length, page: 1, limit: 100, totalPages: 1 },
  });

  function recusa400(route, field, message) {
    return json(route, 400, {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Dados inválidos.",
      errors: [{ field, message }],
    });
  }

  /** PUT/PATCH de cadastro: aplica o comportamento da fila ou grava os campos do corpo. */
  function atualizarCadastro(route, lista, id, corpo) {
    const c = comportamentos.shift();
    if (c?.tipo === "erro-400") return recusa400(route, c.field, c.message);
    const alvo = lista.find((item) => item.id === id);
    if (!alvo)
      return json(route, 404, { statusCode: 404, code: "NOT_FOUND", message: "Não encontrado." });
    const { senha: _senha, ...dados } = corpo;
    Object.assign(alvo, dados, { atualizadoEm: AGORA });
    return json(route, 200, { data: alvo });
  }

  async function criarProduto(route, corpo) {
    const c = comportamentos.shift();
    if (c?.tipo === "erro-400") return recusa400(route, c.field, c.message);
    if (c?.tipo === "lento") await dormir(c.ms);
    const { idempotencyKey, ...resto } = corpo;
    const assinatura = JSON.stringify(resto);
    const anterior = idempotencyKey ? criacoes.get(idempotencyKey) : undefined;
    let produto;
    let status = 201;
    if (anterior) {
      produto = produtos.find((p) => p.id === anterior.produtoId);
      if (anterior.assinatura !== assinatura || !produto) {
        return json(route, 409, {
          statusCode: 409,
          code: "IDEMPOTENCY_KEY_CONFLICT",
          message: "Esta chave de idempotência já foi usada em outro cadastro.",
        });
      }
    } else {
      const numero = produtos.length;
      produto = produtoCriado(`produto-criado-${numero}`, numero, corpo);
      produtos.push(produto);
      if (idempotencyKey) criacoes.set(idempotencyKey, { assinatura, produtoId: produto.id });
    }
    if (c === "gravar-e-travar") {
      await dormir(20_000); // o cliente desiste aos 15 s (TIMEOUT)
      return route.abort("timedout").catch(() => {});
    }
    return json(route, status, { data: produto });
  }

  function movimentacoes(route, url) {
    const params = Object.fromEntries(url.searchParams.entries());
    consultasMovimentacoes.push(params);
    const forcada = respostaMovimentacoes.proxima;
    respostaMovimentacoes.proxima = null;
    if (forcada === "vazio") ledger = [];
    else if (forcada) return json(route, forcada.status, forcada.corpo);
    const desconhecido = Object.keys(params).find((p) => !PARAMETROS_MOVIMENTACOES.has(p));
    if (desconhecido)
      return recusa400(route, desconhecido, `property ${desconhecido} should not exist`);
    if (params.de && params.ate && params.ate < params.de) {
      return recusa400(route, "ate", "A data final deve ser igual ou posterior à data inicial.");
    }
    const page = Number(params.page ?? 1);
    const limit = Number(params.limit ?? 20);
    const filtrados = ledger
      .filter(
        (m) =>
          (!params.produtoId || m.produtoId === params.produtoId) &&
          (!params.varianteId || m.varianteId === params.varianteId) &&
          (!params.tamanhoId || m.tamanhoId === params.tamanhoId) &&
          (!params.tipo || m.tipo === params.tipo) &&
          (!params.de || diaCivil(m.criadoEm) >= params.de) &&
          (!params.ate || diaCivil(m.criadoEm) <= params.ate),
      )
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
    return json(route, 200, {
      data: filtrados.slice((page - 1) * limit, page * limit),
      meta: {
        total: filtrados.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filtrados.length / limit)),
      },
    });
  }

  async function atender(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === `${PREFIXO_API_FICTICIA}/preparar`) {
      return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>ok" });
    }
    const caminho = url.pathname.slice(`${PREFIXO_API_FICTICIA}/api/v1`.length);
    const metodo = req.method();
    const corpo = req.postData() ? JSON.parse(req.postData()) : {};
    if (metodo !== "GET") escritas.push({ metodo, caminho, corpo });
    const id = caminho.split("/")[2];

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
          categorias: ["Vestidos", "Blusas"],
          tamanhos: ["P", "M", "G"],
          cores: ["Azul", "Rosa"],
          mensagensWhatsapp: [],
          atualizadoEm: AGORA,
        },
      });
    }

    // Cadastros (F-08)
    if (metodo === "GET" && caminho === "/adquirentes")
      return json(route, 200, paginado(adquirentes));
    if (metodo === "PATCH" && /^\/adquirentes\/[^/]+$/.test(caminho))
      return atualizarCadastro(route, adquirentes, id, corpo);
    if (metodo === "GET" && caminho === "/fornecedores")
      return json(route, 200, { data: fornecedores });
    if (metodo === "PUT" && caminho.startsWith("/fornecedores/"))
      return atualizarCadastro(route, fornecedores, id, corpo);
    if (metodo === "GET" && caminho === "/vendedores")
      return json(route, 200, { data: vendedores });
    if (metodo === "PUT" && caminho.startsWith("/vendedores/"))
      return atualizarCadastro(route, vendedores, id, corpo);
    // Item 1 (senha do vendedor) — criação com senha inicial e redefinição separada, como o backend: a senha nunca
    // volta na resposta.
    if (metodo === "POST" && caminho === "/vendedores") {
      const { senha: _senha, ...dados } = corpo;
      const novo = {
        ...vendedor(),
        ...dados,
        id: `vendedor-criado-${vendedores.length}`,
        codigo: `VEN-${9100 + vendedores.length}`,
      };
      vendedores.push(novo);
      return json(route, 201, { data: novo });
    }
    if (metodo === "PATCH" && /^\/vendedores\/[^/]+\/senha$/.test(caminho)) {
      return vendedores.some((v) => v.id === id)
        ? json(route, 200, { data: { id } }) // mesmo contrato do backend (`vendedores.controller.ts`)
        : json(route, 404, { statusCode: 404, code: "NOT_FOUND", message: "Não encontrado." });
    }
    if (metodo === "GET" && caminho === "/campanhas") return json(route, 200, { data: campanhas });
    if (metodo === "PUT" && caminho.startsWith("/campanhas/"))
      return atualizarCadastro(route, campanhas, id, corpo);
    if (metodo === "GET" && caminho === "/colecoes") return json(route, 200, { data: colecoes });
    if (metodo === "PUT" && caminho.startsWith("/colecoes/"))
      return atualizarCadastro(route, colecoes, id, corpo);

    // Produtos (DT-01, DT-02)
    if (metodo === "GET" && caminho === "/produtos") return json(route, 200, paginado(produtos));
    if (metodo === "POST" && caminho === "/produtos") return criarProduto(route, corpo);
    if (metodo === "GET" && /^\/produtos\/[^/]+$/.test(caminho)) {
      const produto = produtos.find((p) => p.id === id);
      return produto
        ? json(route, 200, { data: produto })
        : json(route, 404, {
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Produto não encontrado.",
          });
    }
    // Item 2 (Instagram) — edição completa do produto: grava o corpo como o backend (campos ausentes mantidos; link
    // vazio/null vira null). A validação de verdade é do backend (testada lá); aqui, o que a tela envia e mostra.
    if (metodo === "PUT" && /^\/produtos\/[^/]+$/.test(caminho)) {
      const c = comportamentos.shift();
      if (c?.tipo === "erro-400") return recusa400(route, c.field, c.message);
      const produto = produtos.find((p) => p.id === id);
      if (!produto)
        return json(route, 404, { statusCode: 404, code: "NOT_FOUND", message: "Não encontrado." });
      const { instagramUrl, ...dados } = corpo;
      Object.assign(produto, dados, { atualizadoEm: AGORA });
      if (instagramUrl !== undefined) produto.instagramUrl = instagramUrl?.trim() || null;
      return json(route, 200, { data: produto });
    }
    // Item 2 — a tela de edição do produto também carrega a galeria (vazia aqui: o item não mexe em fotos).
    if (metodo === "GET" && /^\/produtos\/[^/]+\/midias$/.test(caminho))
      return json(route, 200, { data: { midias: [], variantes: [] } });
    // Item 2 — cadastro de produto DENTRO de uma aquisição em rascunho (mesmo `ProdutoForm`/`useCadastroProduto`).
    if (metodo === "GET" && caminho === "/aquisicoes/ultimo-custo")
      return json(route, 200, { data: null });
    if (metodo === "GET" && caminho === `/aquisicoes/${AQUISICAO_RASCUNHO}`)
      return json(route, 200, { data: aquisicaoRascunho() });
    if (metodo === "DELETE" && /^\/produtos\/[^/]+$/.test(caminho)) {
      const produto = produtos.find((p) => p.id === id);
      if (produto && produto.quantidadeTotal > 0) {
        return json(route, 409, {
          statusCode: 409,
          code: "PRODUCT_HAS_STOCK",
          message: `Este produto ainda tem ${produto.quantidadeTotal} peça(s) em estoque. Zere o estoque antes de excluir.`,
          errors: [
            {
              field: "produtoId",
              message: `Este produto ainda tem ${produto.quantidadeTotal} peça(s) em estoque. Zere o estoque antes de excluir.`,
            },
          ],
        });
      }
      produtos.splice(produtos.indexOf(produto), 1);
      return json(route, 200, { data: { id } });
    }

    // Estoque (F-05)
    if (metodo === "GET" && caminho === "/estoque")
      return json(route, 200, { data: resumoEstoque() });
    if (metodo === "GET" && caminho === "/estoque/movimentacoes") return movimentacoes(route, url);

    // Vendas (F-09, F-10, F-12)
    if (metodo === "GET" && caminho === "/vendas") return listarVendas(route, url);
    if (metodo === "GET" && /^\/vendas\/[^/]+$/.test(caminho)) {
      const alvo = vendas.find((v) => v.id === id);
      return alvo
        ? json(route, 200, { data: alvo })
        : json(route, 404, {
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Venda não encontrada.",
          });
    }

    // Item 4 — relatório de tarifas: resposta pronta (o cálculo tem teste próprio no backend); guarda a consulta.
    if (metodo === "GET" && caminho === "/relatorios/tarifas") {
      consultasTarifas.push(Object.fromEntries(url.searchParams));
      return json(route, 200, { data: relatorioTarifas() });
    }

    // Caixa (F-11)
    if (metodo === "GET" && caminho === "/caixas")
      return json(route, 200, { data: [caixaComResumo()] });
    if (metodo === "GET" && caminho === "/caixas/atual")
      return json(route, 200, { data: caixaComResumo() });
    if (metodo === "GET" && caminho === "/caixas/estatisticas") {
      return json(route, 200, {
        data: {
          entradasHoje: 25,
          saidasHoje: 12.34,
          devolucoesHoje: 12.34,
          caixasFechados: 0,
          diferencaAcumulada: 0,
        },
      });
    }
    if (metodo === "GET" && caminho === `/caixas/${CAIXA}`)
      return json(route, 200, { data: caixaComResumo() });
    if (metodo === "GET" && caminho === `/caixas/${CAIXA}/movimentacoes`)
      return json(route, 200, { data: caixaComResumo().movimentacoes });

    naoPrevistas.push(`${metodo} ${caminho}`);
    return json(route, 200, paginado([]));
  }

  /**
   * Fase 8.6 (G-06) — `GET /vendas` com o contrato PAGINADO do backend: a tela envia `page`/`limit` (sempre), `busca`,
   * `ordenarPor`/`ordem` e as facetas em CSV. Aqui só `busca` e `pagamento` são aplicados, com a MESMA regra do backend
   * (`vendas-filtros.util.ts`: qualquer linha de pagamento ou o FIADO = parcelas; busca sem acento por código, cliente,
   * vendedor e rótulo/código das formas). A correção do filtro é testada no backend; aqui, o que a tela envia e mostra.
   */
  function listarVendas(route, url) {
    const q = Object.fromEntries(url.searchParams);
    consultasVendas.push(q);
    const semAcento = (t) =>
      String(t ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    const temForma = (v, forma) =>
      forma === "FIADO"
        ? (v.parcelas ?? []).length > 0
        : (v.pagamentos ?? []).some((p) => p.forma === forma);
    const ROTULOS_FORMA = {
      DINHEIRO: "Dinheiro",
      PIX: "PIX",
      CARTAO_DE_DEBITO: "Cartão de débito",
      CARTAO_DE_CREDITO: "Cartão de crédito",
      FIADO: "Fiado",
    };
    let lista = [...vendas];
    const termo = semAcento(q.busca).trim();
    if (termo) {
      const formas = Object.entries(ROTULOS_FORMA)
        .filter(
          ([codigo, rotulo]) =>
            semAcento(rotulo).includes(termo) || semAcento(codigo).includes(termo),
        )
        .map(([codigo]) => codigo);
      lista = lista.filter(
        (v) =>
          [v.codigo, v.numero, v.clienteNome, v.vendedorNome].some((c) =>
            semAcento(c).includes(termo),
          ) || formas.some((f) => temForma(v, f)),
      );
    }
    const pagamento = (q.pagamento ?? "").split(",").filter(Boolean);
    if (pagamento.length > 0) lista = lista.filter((v) => pagamento.some((f) => temForma(v, f)));
    const page = Number(q.page);
    const limit = Number(q.limit);
    if (!(page >= 1) || !(limit >= 1)) {
      return json(route, 400, {
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "page/limit ausentes.",
      });
    }
    return json(route, 200, {
      data: lista.slice((page - 1) * limit, page * limit),
      meta: {
        total: lista.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(lista.length / limit)),
      },
      facets: {
        pagamento: Object.keys(ROTULOS_FORMA).map((valor) => ({
          valor,
          count: vendas.filter((v) => temForma(v, valor)).length,
        })),
      },
    });
  }
  const consultasVendas = [];
  const consultasTarifas = [];

  return {
    consultasVendas,
    consultasTarifas,
    vendas,
    adquirentes,
    fornecedores,
    vendedores,
    campanhas,
    colecoes,
    produtos,
    escritas,
    consultasMovimentacoes,
    comportamentos,
    respostaMovimentacoes,
    naoPrevistas,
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
      for (const [rota, texto] of [
        ["/produtos/novo", "Criar produto"],
        ["/estoque/movimentacoes", "25 movimentação(ões) no filtro"],
        ["/vendas", "VEN-9101"],
        ["/adquirentes", "Adquirente Fictícia A"],
      ]) {
        await s.abrir(rota, texto);
      }
      seguidas += 1;
    } catch {
      seguidas = 0;
    } finally {
      assert.equal(s.backend.escritas.length, 0, "o aquecimento não pode enviar escritas");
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
    async abrir(rota, textoEsperado) {
      await pagina.goto(`${BASE}${rota}`);
      await pagina.getByText(textoEsperado).first().waitFor({ timeout: 60_000 });
    },
    async escolher(gatilho, opcao) {
      await gatilho.click();
      await pagina.getByRole("option", { name: opcao, exact: typeof opcao === "string" }).click();
    },
    async encerrar() {
      const apiExterna = externas.filter((u) => /\/api\/|\/auth\//.test(u));
      await contexto.close();
      assert.deepEqual(apiExterna, [], "requisição de API para fora do backend fictício");
      assert.deepEqual(errosDePagina, [], "erro não tratado na página");
    },
  };
}

// ─── F-08: formulários de edição preservados após falha ────────────────────────────────────────────────────────────

const CADASTROS = [
  {
    nome: "adquirente",
    rota: "/adquirentes",
    registro: "Adquirente Fictícia A",
    lista: "adquirentes",
    metodo: "PATCH",
    titulo: "Editar adquirente",
    sucesso: "Adquirente atualizada.",
    async abrirEdicao(s) {
      await s.pagina
        .getByRole("row", { name: /Adquirente Fictícia A/ })
        .getByRole("button", { name: "Editar adquirente" })
        .click();
    },
  },
  {
    nome: "fornecedor",
    rota: "/fornecedores",
    registro: "Fornecedor Fictício",
    lista: "fornecedores",
    metodo: "PUT",
    titulo: "Editar fornecedor",
    sucesso: "Fornecedor atualizado.",
  },
  {
    nome: "vendedor(a)",
    rota: "/vendedores",
    registro: "Vendedora Fictícia",
    lista: "vendedores",
    metodo: "PUT",
    titulo: "Editar vendedor(a)",
    sucesso: "Vendedor(a) atualizado(a).",
  },
  {
    nome: "campanha",
    rota: "/campanhas",
    registro: "Campanha Fictícia",
    lista: "campanhas",
    metodo: "PUT",
    titulo: "Editar campanha",
    sucesso: "Campanha atualizada.",
    campoExtra: "descricao",
  },
  {
    nome: "coleção",
    rota: "/colecoes",
    registro: "Coleção Fictícia",
    lista: "colecoes",
    metodo: "PUT",
    titulo: "Editar coleção",
    sucesso: "Coleção atualizada.",
    campoExtra: "descricao",
  },
];

describe("F-08 — edição preservada depois de um 400 da API", () => {
  for (const cadastro of CADASTROS) {
    test(`${cadastro.nome}: 400 mantém o diálogo e o que foi digitado; corrigir e salvar atualiza o registro`, async () => {
      const s = await novaSessao();
      try {
        await s.abrir(cadastro.rota, cadastro.registro);
        if (cadastro.abrirEdicao) await cadastro.abrirEdicao(s);
        else {
          await s.pagina.getByRole("button", { name: `Ações de ${cadastro.registro}` }).click();
          await s.pagina.getByRole("menuitem", { name: "Editar" }).click();
        }
        await s.dialogo().getByText(cadastro.titulo).waitFor();

        const campoExtra = cadastro.campoExtra ?? "observacao";
        const nomeRecusado = `${cadastro.registro} Duplicado`;
        await s.dialogo().locator("#nome").fill(nomeRecusado);
        await s.dialogo().locator(`#${campoExtra}`).fill("Texto digitado antes da falha");

        const motivo = "Já existe um cadastro com este nome (fictício).";
        s.backend.comportamentos.push({ tipo: "erro-400", field: "nome", message: motivo });
        await s.dialogo().getByRole("button", { name: "Salvar" }).click();
        await s.dialogo().getByText(motivo).waitFor();

        // O diálogo continua aberto com o que foi digitado (o re-render da falha não reseta o formulário).
        await dormir(300);
        assert.equal(await s.dialogo().getByText(cadastro.titulo).count(), 1);
        assert.equal(await s.dialogo().locator("#nome").inputValue(), nomeRecusado);
        assert.equal(
          await s.dialogo().locator(`#${campoExtra}`).inputValue(),
          "Texto digitado antes da falha",
        );
        const [recusada] = s.backend.escritas;
        assert.equal(recusada.metodo, cadastro.metodo);
        assert.equal(recusada.corpo.nome, nomeRecusado);

        // Corrige e salva: fecha o diálogo e o registro é atualizado (na API e na tela).
        const nomeCorrigido = `${cadastro.registro} Revisado`;
        await s.dialogo().locator("#nome").fill(nomeCorrigido);
        await s.dialogo().getByRole("button", { name: "Salvar" }).click();
        await s.pagina.getByText(cadastro.sucesso).waitFor();
        await esperarAte(async () => (await s.dialogo().count()) === 0, "diálogo fechado");
        assert.equal(s.backend.escritas.length, 2);
        const registro = s.backend[cadastro.lista][0];
        assert.equal(registro.nome, nomeCorrigido);
        assert.equal(registro[campoExtra], "Texto digitado antes da falha");
        await s.pagina.getByText(nomeCorrigido).first().waitFor();
      } finally {
        await s.encerrar();
      }
    });
  }
});

// ─── DT-02: idempotência do cadastro de produto ────────────────────────────────────────────────────────────────────

async function preencherProduto(s, nome) {
  await s.pagina.locator("#nome").fill(nome);
  await s.escolher(s.pagina.locator("#categoria"), "Vestidos");
  await s.pagina.locator("#precoVenda").fill("130");
}

const postsDeProduto = (s) =>
  s.backend.escritas.filter((e) => e.metodo === "POST" && e.caminho === "/produtos");

async function abrirNovoProduto(s) {
  await s.abrir("/produtos/novo", "Criar produto");
}

async function esperarProdutoCriado(s) {
  await s.pagina.getByText("Produto criado com sucesso.").first().waitFor({ timeout: 20_000 });
  await s.pagina.waitForURL(/\/produtos\/produto-criado-\d+$/);
}

describe("DT-02 — cadastro de produto com idempotencyKey", () => {
  test("criação normal: uma POST com chave UUID, um produto, a chave não aparece na tela", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Blusa Fictícia");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await esperarProdutoCriado(s);
      const [post] = postsDeProduto(s);
      assert.equal(postsDeProduto(s).length, 1);
      assert.match(post.corpo.idempotencyKey, UUID);
      assert.equal(post.corpo.nome, "Blusa Fictícia");
      assert.equal(s.backend.produtos.length, 2);
      const html = await s.pagina.content();
      assert.equal(html.includes(post.corpo.idempotencyKey), false, "a chave não pode aparecer");
    } finally {
      await s.encerrar();
    }
  });

  test("timeout depois de gravar: aviso pendente; “Tentar novamente” reenvia a MESMA chave e o MESMO corpo; um produto", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Saia Fictícia");
      s.backend.comportamentos.push("gravar-e-travar");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await s.pagina.getByText(MSG_PENDENTE).waitFor({ timeout: 40_000 });
      assert.match(
        await s.pagina.locator("main").innerText(),
        /Cadastro do produto “Saia Fictícia”/,
      );
      assert.equal(
        await s.pagina.locator("#nome").isVisible(),
        false,
        "o formulário fica escondido",
      );
      assert.equal(s.backend.produtos.length, 2, "o backend gravou na primeira POST");

      await s.pagina.getByRole("button", { name: "Tentar novamente" }).click();
      await esperarProdutoCriado(s);
      const [primeira, segunda] = postsDeProduto(s);
      assert.equal(postsDeProduto(s).length, 2);
      assert.equal(segunda.corpo.idempotencyKey, primeira.corpo.idempotencyKey);
      assert.deepEqual(segunda.corpo, primeira.corpo);
      assert.equal(s.backend.produtos.length, 2, "nenhum produto duplicado");
    } finally {
      await s.encerrar();
    }
  });

  test("duplo clique: uma única POST e um único produto", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Calça Fictícia");
      s.backend.comportamentos.push({ tipo: "lento", ms: 1_500 });
      await s.pagina.getByRole("button", { name: "Criar produto" }).dblclick();
      await esperarProdutoCriado(s);
      await dormir(500);
      assert.equal(postsDeProduto(s).length, 1);
      assert.equal(s.backend.produtos.length, 2);
    } finally {
      await s.encerrar();
    }
  });

  test("envios simultâneos (dois submits no mesmo instante): uma única POST", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Short Fictício");
      s.backend.comportamentos.push({ tipo: "lento", ms: 1_500 });
      await s.pagina.evaluate(() => {
        const form = document.querySelector("main form");
        form.requestSubmit();
        form.requestSubmit();
        form.requestSubmit();
      });
      await esperarProdutoCriado(s);
      await dormir(500);
      assert.equal(postsDeProduto(s).length, 1);
      assert.equal(s.backend.produtos.length, 2);
    } finally {
      await s.encerrar();
    }
  });

  test("409 IDEMPOTENCY_KEY_CONFLICT (produto criado foi excluído antes da nova tentativa): mensagem clara, sem pendência", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Macacão Fictício");
      s.backend.comportamentos.push("gravar-e-travar");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await s.pagina.getByText(MSG_PENDENTE).waitFor({ timeout: 40_000 });
      // Enquanto a resposta estava perdida, o produto criado foi excluído por outra pessoa.
      s.backend.produtos.splice(1, 1);

      await s.pagina.getByRole("button", { name: "Tentar novamente" }).click();
      await s.pagina
        .getByText(
          "Este cadastro já tinha sido registrado com outros dados, ou o produto criado foi excluído.",
          {
            exact: false,
          },
        )
        .first()
        .waitFor();
      // Erro definitivo: a operação é encerrada; o formulário volta com o que foi digitado.
      await s.pagina.locator("#nome").waitFor();
      assert.equal(await s.pagina.getByText(MSG_PENDENTE).count(), 0);
      assert.equal(await s.pagina.locator("#nome").inputValue(), "Macacão Fictício");
      const html = await s.pagina.content();
      assert.equal(html.includes(postsDeProduto(s)[0].corpo.idempotencyKey), false);

      // O próximo envio é uma operação NOVA (chave nova).
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await esperarProdutoCriado(s);
      const posts = postsDeProduto(s);
      assert.equal(posts.length, 3);
      assert.notEqual(posts[2].corpo.idempotencyKey, posts[0].corpo.idempotencyKey);
    } finally {
      await s.encerrar();
    }
  });

  test("novo cadastro independente depois do sucesso usa chave NOVA (dois produtos)", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Blazer Fictício");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await esperarProdutoCriado(s);

      await abrirNovoProduto(s);
      await preencherProduto(s, "Blazer Fictício");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await s.pagina.waitForURL(/\/produtos\/produto-criado-2$/);
      const [primeira, segunda] = postsDeProduto(s);
      assert.notEqual(segunda.corpo.idempotencyKey, primeira.corpo.idempotencyKey);
      assert.equal(s.backend.produtos.length, 3);
    } finally {
      await s.encerrar();
    }
  });

  test("DT-01: excluir produto com estoque mostra o motivo do 409 PRODUCT_HAS_STOCK", async () => {
    const s = await novaSessao();
    try {
      await s.abrir(`/produtos/${PRODUTO_COM_ESTOQUE}`, "Vestido Fictício");
      await s.pagina.getByRole("button", { name: "Excluir" }).first().click();
      await s.pagina.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click();
      await s.pagina
        .getByText("Este produto ainda tem 3 peça(s) em estoque. Zere o estoque antes de excluir.")
        .first()
        .waitFor();
      assert.equal(s.backend.produtos.length, 1, "o produto não foi excluído");
    } finally {
      await s.encerrar();
    }
  });
});

// ─── F-05: histórico de movimentações de estoque ───────────────────────────────────────────────────────────────────

const linhasMovimentacao = (s) => s.pagina.locator("tr[data-movimentacao]");

describe("F-05 — histórico de movimentações (somente leitura)", () => {
  test("acesso pelo estoque; mais recentes primeiro; nomes resolvidos; registro antigo sem origem; paginação", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/estoque", "Histórico de movimentações");
      await s.pagina.getByRole("link", { name: "Histórico de movimentações" }).click();
      await s.pagina.waitForURL(/\/estoque\/movimentacoes$/);
      await s.pagina.getByText("25 movimentação(ões) no filtro").waitFor({ timeout: 30_000 });

      assert.equal(await linhasMovimentacao(s).count(), 20);
      const ids = await linhasMovimentacao(s).evaluateAll((linhas) =>
        linhas.map((l) => l.getAttribute("data-movimentacao")),
      );
      assert.equal(ids[0], "mov-25");
      assert.equal(ids[19], "mov-06");
      const primeira = await linhasMovimentacao(s).first().innerText();
      assert.match(primeira, /Vestido Fictício/);
      assert.match(primeira, /Azul · M/);
      // Aquisições — a origem legada `cadastro` é exibida como abertura de estoque.
      assert.match(primeira, /Abertura de estoque \(legado\)/);
      const venda = await s.pagina.locator('tr[data-movimentacao="mov-24"]').innerText();
      assert.match(venda, /Venda · ver venda/);
      assert.match(venda, /Motivo fictício 24/);

      const [inicial] = s.backend.consultasMovimentacoes;
      assert.deepEqual(inicial, { page: "1", limit: "20" });

      await s.pagina.getByRole("button", { name: "Próxima página" }).click();
      await s.pagina.locator('tr[data-movimentacao="mov-01"]').waitFor();
      assert.equal(await linhasMovimentacao(s).count(), 5);
      assert.equal(s.backend.consultasMovimentacoes.at(-1).page, "2");
      const antiga = await s.pagina.locator('tr[data-movimentacao="mov-03"]').innerText();
      assert.match(antiga, /Não informada/);
    } finally {
      await s.encerrar();
    }
  });

  test("resposta vazia: estado vazio, sem tabela", async () => {
    const s = await novaSessao();
    try {
      s.backend.respostaMovimentacoes.proxima = "vazio";
      await s.abrir("/estoque/movimentacoes", "Nenhuma movimentação encontrada");
      assert.equal(await linhasMovimentacao(s).count(), 0);
      await s.pagina.getByText("Ainda não há entradas ou saídas de estoque registradas.").waitFor();
    } finally {
      await s.encerrar();
    }
  });

  test("filtros combinados (produto, cor, tamanho, tipo e período) vão na query e voltam à página 1", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/estoque/movimentacoes", "25 movimentação(ões) no filtro");
      await s.pagina.getByRole("button", { name: "Próxima página" }).click();
      await esperarAte(() => s.backend.consultasMovimentacoes.at(-1)?.page === "2", "página 2");

      await s.escolher(s.pagina.getByLabel("Filtrar por produto"), /Vestido Fictício/);
      await s.escolher(s.pagina.getByLabel("Filtrar por cor"), "Azul");
      await s.escolher(s.pagina.getByLabel("Filtrar por tamanho"), "M");
      await s.escolher(s.pagina.getByLabel("Filtrar por tipo"), "Entradas");
      await s.pagina.locator("#filtro-de").fill("2026-11-01");
      await s.pagina.locator("#filtro-ate").fill("2026-11-20");

      await esperarAte(
        () => s.backend.consultasMovimentacoes.at(-1)?.ate === "2026-11-20",
        "consulta com o período completo",
      );
      assert.deepEqual(s.backend.consultasMovimentacoes.at(-1), {
        produtoId: PRODUTO_COM_ESTOQUE,
        varianteId: VARIANTE_AZUL,
        tamanhoId: TAM_M,
        tipo: "entrada",
        de: "2026-11-01",
        ate: "2026-11-20",
        page: "1",
        limit: "20",
      });
      // Entradas de Azul · M entre 01 e 20/11: mov-01, mov-07, mov-13, mov-19.
      await s.pagina.getByText("4 movimentação(ões) no filtro").waitFor();
      const ids = await linhasMovimentacao(s).evaluateAll((linhas) =>
        linhas.map((l) => l.getAttribute("data-movimentacao")),
      );
      assert.deepEqual(ids, ["mov-19", "mov-13", "mov-07", "mov-01"]);

      await s.pagina.getByRole("button", { name: "Limpar filtros" }).click();
      await s.pagina.getByText("25 movimentação(ões) no filtro").waitFor();
      assert.deepEqual(s.backend.consultasMovimentacoes.at(-1), { page: "1", limit: "20" });
    } finally {
      await s.encerrar();
    }
  });

  test("erro HTTP: estado de erro com “Tentar novamente” que refaz a consulta", async () => {
    const s = await novaSessao();
    try {
      const falha = {
        status: 500,
        corpo: { statusCode: 500, code: "INTERNAL", message: "Falha fictícia do servidor." },
      };
      s.backend.respostaMovimentacoes.proxima = falha;
      // `retry: 1` do React Query: a segunda tentativa também falha.
      const original = s.backend.atender;
      let falhas = 0;
      s.backend.atender = (route) => {
        if (
          new URL(route.request().url()).pathname.endsWith("/estoque/movimentacoes") &&
          falhas < 2
        ) {
          falhas += 1;
          s.backend.respostaMovimentacoes.proxima = falha;
        }
        return original(route);
      };
      await s.abrir("/estoque/movimentacoes", "Algo deu errado");
      await s.pagina.getByText("Falha fictícia do servidor.").waitFor();
      await s.pagina.getByRole("button", { name: "Tentar novamente" }).click();
      await s.pagina.getByText("25 movimentação(ões) no filtro").waitFor();
    } finally {
      await s.encerrar();
    }
  });

  test("400 de parâmetro inválido (período invertido): mostra o motivo da API", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/estoque/movimentacoes", "25 movimentação(ões) no filtro");
      await s.pagina.locator("#filtro-de").fill("2026-11-20");
      await s.pagina.locator("#filtro-ate").fill("2026-11-01");
      await s.pagina
        .getByText("A data final deve ser igual ou posterior à data inicial.")
        .waitFor({ timeout: 20_000 });
      assert.equal(await linhasMovimentacao(s).count(), 0);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── F-09 / F-10 / F-12: vendas com várias formas ──────────────────────────────────────────────────────────────────

/** Códigos das vendas visíveis na lista (cada um deve aparecer uma única vez). */
async function codigosVisiveis(s) {
  const texto = await s.pagina.locator("main").innerText();
  return [...texto.matchAll(/VEN-910\d/g)].map((m) => m[0]);
}

async function filtrarForma(s, rotulo) {
  await s.pagina.locator('button[role="combobox"]', { hasText: /^Forma de pagamento/ }).click();
  await s.pagina.getByRole("option", { name: new RegExp(`^${rotulo}`) }).click();
  await s.pagina.keyboard.press("Escape");
}

async function esperarCodigos(s, esperados) {
  await esperarAte(
    async () =>
      JSON.stringify((await codigosVisiveis(s)).sort()) === JSON.stringify([...esperados].sort()),
    `vendas ${esperados.join(", ")}`,
  ).catch(async (erro) => {
    throw new Error(`${erro.message}; visíveis: ${(await codigosVisiveis(s)).join(", ")}`);
  });
}

describe("F-09 — filtro e busca por todas as formas de pagamento", () => {
  test("forma única, várias formas, Dinheiro+PIX, Dinheiro+cartão, FIADO combinado e adquirentes diferentes — sem duplicar", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendas", "VEN-9101");
      await esperarCodigos(s, [
        "VEN-9101",
        "VEN-9102",
        "VEN-9103",
        "VEN-9104",
        "VEN-9105",
        "VEN-9106",
        "VEN-9107",
      ]);

      // PIX: v1 (só PIX), v2 (Dinheiro+PIX) e v4 (PIX+FIADO) — a forma não precisa ser a "principal".
      await filtrarForma(s, "PIX");
      await esperarCodigos(s, ["VEN-9101", "VEN-9102", "VEN-9104"]);
      // Fase 8.6 (G-06) — o filtro vai para o servidor, sempre com página e tamanho (nunca a lista completa).
      assert.ok(s.backend.consultasVendas.length > 0);
      assert.ok(
        s.backend.consultasVendas.every((q) => q.page && q.limit === "12"),
        JSON.stringify(s.backend.consultasVendas),
      );
      assert.deepEqual(
        { ...s.backend.consultasVendas.at(-1) },
        { ordenarPor: "data", ordem: "desc", page: "1", limit: "12", pagamento: "PIX" },
      );

      // PIX ou Dinheiro: v3 entra pelo Dinheiro; v4 (que tem as duas) aparece uma vez só.
      await filtrarForma(s, "Dinheiro");
      await esperarCodigos(s, ["VEN-9101", "VEN-9102", "VEN-9103", "VEN-9104"]);

      await s.pagina.getByRole("button", { name: "Limpar filtros" }).click();
      await filtrarForma(s, "Fiado");
      await esperarCodigos(s, ["VEN-9104", "VEN-9106"]);

      await s.pagina.getByRole("button", { name: "Limpar filtros" }).click();
      // Crédito com adquirentes diferentes (A no v3, B no v7).
      await filtrarForma(s, "Cartão de crédito");
      await esperarCodigos(s, ["VEN-9103", "VEN-9107"]);
    } finally {
      await s.encerrar();
    }
  });

  test("busca por forma (qualquer linha de pagamento ou o FIADO)", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendas", "VEN-9101");
      const busca = s.pagina.getByPlaceholder("Buscar por código, cliente, vendedor ou pagamento…");
      await busca.fill("pix");
      await esperarCodigos(s, ["VEN-9101", "VEN-9102", "VEN-9104"]);
      await busca.fill("fiado");
      await esperarCodigos(s, ["VEN-9104", "VEN-9106"]);
      await busca.fill("débito");
      await esperarCodigos(s, ["VEN-9105"]);
    } finally {
      await s.encerrar();
    }
  });

  test("F-12: o card mostra todas as formas e as parcelas do FIADO derivadas de `parcelas`", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendas", "VEN-9101");
      const texto = await s.pagina.locator("main").innerText();
      assert.match(texto, /Dinheiro \+ PIX/);
      assert.match(texto, /PIX \+ Dinheiro \+ Fiado \(1\/2 parcelas quitadas\)/);
      assert.match(texto, /Fiado \(0\/3 parcelas quitadas\)/);
      assert.match(texto, /Dinheiro \+ Cartão de crédito/);
    } finally {
      await s.encerrar();
    }
  });
});

async function composicao(s, id) {
  await s.abrir(`/vendas/${id}`, "Itens da venda");
  const lista = s.pagina.getByRole("list", { name: "Formas de pagamento" });
  await lista.waitFor();
  return lista
    .locator("li[data-forma]")
    .evaluateAll((itens) =>
      itens.map((li) => [
        li.getAttribute("data-forma"),
        li.textContent.replace(/\s+/g, " ").trim(),
      ]),
    );
}

describe("F-10 — cabeçalho do detalhe com todas as formas e valores", () => {
  test("uma forma", async () => {
    const s = await novaSessao();
    try {
      assert.deepEqual(await composicao(s, "venda-ficticia-v1"), [["PIX", "PIX R$ 100,00"]]);
    } finally {
      await s.encerrar();
    }
  });

  test("várias formas com valores individuais e parcelamento do cartão (soma = valor pago)", async () => {
    const s = await novaSessao();
    try {
      assert.deepEqual(await composicao(s, "venda-ficticia-v3"), [
        ["DINHEIRO", "Dinheiro R$ 60,00"],
        ["CARTAO_DE_CREDITO", "Cartão de crédito R$ 240,00 · 3x"],
      ]);
    } finally {
      await s.encerrar();
    }
  });

  test("FIADO com recebimento posterior: PIX na venda, Dinheiro depois, Fiado com parcelas e saldo", async () => {
    const s = await novaSessao();
    try {
      assert.deepEqual(await composicao(s, "venda-ficticia-v4"), [
        ["PIX", "PIX R$ 50,00"],
        ["DINHEIRO", "Dinheiro R$ 25,00"],
        ["FIADO", "Fiado R$ 50,00 · 2 parcelas (1 quitada) · saldo R$ 25,00"],
      ]);
    } finally {
      await s.encerrar();
    }
  });

  test("só FIADO: nenhuma forma recebida, saldo integral", async () => {
    const s = await novaSessao();
    try {
      assert.deepEqual(await composicao(s, "venda-ficticia-v6"), [
        ["FIADO", "Fiado R$ 90,00 · 3 parcelas (0 quitadas) · saldo R$ 90,00"],
      ]);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── F-11: caixa sem "Recebimentos" ────────────────────────────────────────────────────────────────────────────────

describe("F-11 — caixa sem a linha/métrica “Recebimentos” (constante 0 no backend)", () => {
  // Aquisições (spec v3, seção 15.1) — os cartões DIÁRIOS do caixa ("Entradas hoje", "Devoluções hoje"…) foram para
  // Relatórios; ficam só os totais do caixa aberto (conferência operacional), ainda sem "Recebimentos".
  test("lista do caixa: sem “Recebimentos” e sem os cartões diários; totais do caixa aberto mantidos", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/caixa", "Devoluções");
      const texto = await s.pagina.locator("main").innerText();
      assert.doesNotMatch(texto, /Recebimentos/);
      assert.doesNotMatch(texto, /Entradas hoje|Saídas hoje|Devoluções hoje|Caixas fechados/);
      assert.match(texto, /Entradas/);
    } finally {
      await s.encerrar();
    }
  });

  test("detalhe e fechamento: sem “Recebimentos”; o recebimento posterior aparece nas movimentações de venda", async () => {
    const s = await novaSessao();
    try {
      await s.abrir(`/caixa/${CAIXA}`, "Resumo financeiro");
      const texto = await s.pagina.locator("main").innerText();
      assert.doesNotMatch(texto, /Recebimentos/);
      assert.match(texto, /Recebimento da parcela 1\/2/);
      await s.pagina.getByRole("button", { name: "Fechar caixa" }).click();
      await s.dialogo().getByText("Devoluções").first().waitFor();
      assert.doesNotMatch(await s.dialogo().innerText(), /Recebimentos/);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Item 1: senha fora da edição de vendedor ──────────────────────────────────────────────────────────────────────

describe("Item 1 — senha do vendedor: só na criação; edição sem senha; redefinição separada", () => {
  const VENDEDORA = "Vendedora Fictícia";
  const escritasDe = (s, metodo, caminho) =>
    s.backend.escritas.filter((e) => e.metodo === metodo && caminho.test(e.caminho));

  async function abrirMenu(s, acao) {
    await s.pagina.getByRole("button", { name: `Ações de ${VENDEDORA}` }).click();
    await s.pagina.getByRole("menuitem", { name: acao }).click();
  }

  async function abrirNovo(s) {
    await s.pagina.getByRole("button", { name: "Novo vendedor", exact: true }).first().click();
    await s.dialogo().getByText("Novo vendedor(a)").waitFor();
  }

  test("criação: senha e confirmação visíveis; senha obrigatória, mínima e confirmada; o POST leva só a senha", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendedores", VENDEDORA);
      // Edição antes, para provar que o modo do diálogo (e as regras) volta à criação ao abrir "Novo vendedor".
      await abrirMenu(s, "Editar");
      await s.dialogo().getByText("Editar vendedor(a)").waitFor();
      await s.dialogo().getByRole("button", { name: "Cancelar" }).click();
      await s.dialogo().waitFor({ state: "detached" });

      await abrirNovo(s);
      assert.equal(await s.dialogo().locator("#senha").isVisible(), true);
      assert.equal(await s.dialogo().locator("#confirmacaoSenha").isVisible(), true);
      await s.dialogo().getByText("Acesso ao PDV").waitFor();
      await s
        .dialogo()
        .getByText("Defina a senha inicial de acesso — ao menos 8 caracteres.")
        .waitFor();
      assert.equal(await s.dialogo().getByText("Nova senha (opcional)").count(), 0);

      await s.dialogo().locator("#nome").fill("Vendedora Nova Fictícia");
      await s.dialogo().locator("#telefone").fill("83988887777");

      // Obrigatória: sem senha, nada é enviado.
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.dialogo().getByText("Senha é obrigatória para novos vendedores.").waitFor();
      // Mínimo de 8 caracteres (mesmo do backend).
      await s.dialogo().locator("#senha").fill("1234567");
      await s.dialogo().locator("#confirmacaoSenha").fill("1234567");
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.dialogo().getByText("A senha deve ter ao menos 8 caracteres.").waitFor();
      // Confirmação diferente.
      await s.dialogo().locator("#senha").fill("senha-ficticia-1");
      await s.dialogo().locator("#confirmacaoSenha").fill("senha-ficticia-2");
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.dialogo().getByText("As senhas não conferem.").waitFor();
      assert.deepEqual(
        escritasDe(s, "POST", /^\/vendedores$/),
        [],
        "nada enviado com senha inválida",
      );

      // Válida: um POST, com a senha e sem a confirmação.
      await s.dialogo().locator("#confirmacaoSenha").fill("senha-ficticia-1");
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.pagina.getByText("Vendedor(a) cadastrado(a).").waitFor();
      const [post, ...outros] = escritasDe(s, "POST", /^\/vendedores$/);
      assert.equal(outros.length, 0);
      assert.equal(post.corpo.nome, "Vendedora Nova Fictícia");
      assert.equal(post.corpo.telefone, "83988887777");
      assert.equal(post.corpo.senha, "senha-ficticia-1");
      assert.equal("confirmacaoSenha" in post.corpo, false);
      await s.pagina.getByText("Vendedora Nova Fictícia").first().waitFor();
    } finally {
      await s.encerrar();
    }
  });

  test("edição: sem campos nem mensagens de senha; os demais dados são salvos; o PUT não tem senha nem confirmação", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendedores", VENDEDORA);
      // Criação antes (com senha digitada), para provar que nada dela passa para a edição.
      await abrirNovo(s);
      await s.dialogo().locator("#senha").fill("senha-que-nao-vai");
      await s.dialogo().getByRole("button", { name: "Cancelar" }).click();
      await s.dialogo().waitFor({ state: "detached" });

      await abrirMenu(s, "Editar");
      await s.dialogo().getByText("Editar vendedor(a)").waitFor();
      assert.equal(await s.dialogo().locator("#senha").count(), 0);
      assert.equal(await s.dialogo().locator("#confirmacaoSenha").count(), 0);
      assert.equal(await s.dialogo().locator('input[type="password"]').count(), 0);
      const texto = await s.dialogo().innerText();
      assert.doesNotMatch(texto, /senha/i, "nenhuma menção a senha no formulário de edição");
      assert.doesNotMatch(texto, /Acesso ao PDV|Deixe em branco/);

      await s.dialogo().locator("#nome").fill("Vendedora Fictícia Editada");
      await s.dialogo().locator("#telefone").fill("83977776666");
      await s.dialogo().locator("#observacao").fill("Observação editada (fictícia)");
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.pagina.getByText("Vendedor(a) atualizado(a).").waitFor();
      await s.dialogo().waitFor({ state: "detached" });

      const puts = escritasDe(s, "PUT", /^\/vendedores\/[^/]+$/);
      assert.equal(puts.length, 1);
      assert.equal(puts[0].caminho, "/vendedores/vendedor-ficticio-1");
      assert.deepEqual(Object.keys(puts[0].corpo).sort(), [
        "ativo",
        "dataNascimento",
        "foto",
        "nome",
        "observacao",
        "telefone",
      ]);
      assert.equal(puts[0].corpo.nome, "Vendedora Fictícia Editada");
      assert.equal(puts[0].corpo.telefone, "83977776666");
      assert.equal(puts[0].corpo.observacao, "Observação editada (fictícia)");
      assert.equal(s.backend.escritas.filter((e) => e.caminho.endsWith("/senha")).length, 0);
      assert.equal(s.backend.vendedores[0].nome, "Vendedora Fictícia Editada");
      await s.pagina.getByText("Vendedora Fictícia Editada").first().waitFor();
    } finally {
      await s.encerrar();
    }
  });

  test("redefinição: fluxo próprio (SenhaDialog) valida e envia só PATCH /vendedores/:id/senha com a nova senha", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendedores", VENDEDORA);
      await abrirMenu(s, "Redefinir senha");
      await s.dialogo().getByText("Redefinir senha").first().waitFor();
      assert.equal(await s.dialogo().locator("#nova-senha").isVisible(), true);
      assert.equal(await s.dialogo().locator("#nova-senha-confirmacao").isVisible(), true);

      await s.dialogo().locator("#nova-senha").fill("1234567");
      await s.dialogo().locator("#nova-senha-confirmacao").fill("1234567");
      await s.dialogo().getByRole("button", { name: "Salvar senha" }).click();
      await s.dialogo().getByText("A senha deve ter ao menos 8 caracteres.").waitFor();
      await s.dialogo().locator("#nova-senha").fill("nova-senha-ficticia");
      await s.dialogo().locator("#nova-senha-confirmacao").fill("outra-senha-ficticia");
      await s.dialogo().getByRole("button", { name: "Salvar senha" }).click();
      await s.dialogo().getByText("As senhas não conferem.").waitFor();
      assert.equal(s.backend.escritas.length, 0, "nada enviado com senha inválida");

      await s.dialogo().locator("#nova-senha-confirmacao").fill("nova-senha-ficticia");
      await s.dialogo().getByRole("button", { name: "Salvar senha" }).click();
      await s.pagina.getByText("Senha redefinida.").waitFor();
      await s.dialogo().waitFor({ state: "detached" });
      assert.deepEqual(s.backend.escritas, [
        {
          metodo: "PATCH",
          caminho: "/vendedores/vendedor-ficticio-1/senha",
          corpo: { senha: "nova-senha-ficticia" },
        },
      ]);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Item 2: publicação no Instagram (link opcional + status manual) ───────────────────────────────────────────────

describe("Item 2 — Instagram no produto: cadastro, edição, listagem e cadastro dentro da aquisição", () => {
  const LINK = "https://www.instagram.com/p/UiItem2a/";
  const LINK_NOVO = "https://www.instagram.com/p/UiItem2b/?igsh=ficticio";
  const MSG_LINK = "Informe um link válido começando com http:// ou https://.";
  const previa = (escopo) => escopo.locator('[data-testid="instagram-previa"]');
  const statusSelecionado = async (escopo) =>
    (await escopo.locator("#instagramStatus").innerText()).trim();
  const putsDeProduto = (s) =>
    s.backend.escritas.filter((e) => e.metodo === "PUT" && /^\/produtos\/[^/]+$/.test(e.caminho));

  /** Prévia segura: só texto + link http(s) em nova aba, sem `opener`/`referrer`; nada incorporado do Instagram. */
  async function conferirPrevia(escopo, href, resumo) {
    const caixa = previa(escopo);
    await caixa.waitFor();
    assert.match(await caixa.innerText(), new RegExp(resumo.replace(/[.?/]/g, "\\$&")));
    const link = caixa.getByRole("link", { name: "Abrir em nova aba" });
    assert.equal(await link.getAttribute("href"), href);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
    assert.equal(
      await escopo.locator("iframe, embed, object, script[src*='instagram']").count(),
      0,
    );
  }

  test("cadastro em Produtos: padrão “Não publicado”; link inválido não envia; prévia segura; limpar; POST com os dois campos", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      const main = s.pagina.locator("main");
      assert.equal(await statusSelecionado(main), "Não publicado");
      assert.equal(await s.pagina.locator("#instagramUrl").inputValue(), "");
      assert.equal(await previa(main).count(), 0);
      await preencherProduto(s, "Vestido Instagram Fictício");

      // Protocolos perigosos ou texto solto: sem prévia, sem `href` perigoso, mensagem no campo e NENHUM POST.
      for (const invalido of [
        "javascript:alert(1)",
        "data:text/html,<b>x</b>",
        "instagram.com/p/x",
      ]) {
        await s.pagina.locator("#instagramUrl").fill(invalido);
        assert.equal(await previa(main).count(), 0);
        assert.equal(await s.pagina.locator('a[href^="javascript"], a[href^="data:"]').count(), 0);
        await s.pagina.getByRole("button", { name: "Criar produto" }).click();
        await s.pagina.getByText(MSG_LINK).waitFor();
      }
      assert.equal(postsDeProduto(s).length, 0, "nada enviado com link inválido");

      // Link válido: prévia simples; "Limpar link" esvazia e some com a prévia.
      await s.pagina.locator("#instagramUrl").fill(LINK);
      await conferirPrevia(main, LINK, "instagram.com/p/UiItem2a");
      await s.pagina.getByRole("button", { name: "Limpar link" }).click();
      assert.equal(await s.pagina.locator("#instagramUrl").inputValue(), "");
      assert.equal(await previa(main).count(), 0);
      assert.equal(await s.pagina.getByRole("button", { name: "Limpar link" }).count(), 0);

      // Status manual + link: um POST com os dois campos.
      await s.pagina.locator("#instagramUrl").fill(`  ${LINK}  `);
      await s.escolher(s.pagina.locator("#instagramStatus"), "Publicado");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await esperarProdutoCriado(s);
      const [post, ...outros] = postsDeProduto(s);
      assert.equal(outros.length, 0);
      assert.equal(post.corpo.instagramUrl, LINK, "o link vai aparado");
      assert.equal(post.corpo.instagramStatus, "PUBLICADO");
      assert.equal(s.backend.produtos.at(-1).instagramUrl, LINK);
    } finally {
      await s.encerrar();
    }
  });

  test("cadastro sem mexer nos campos: POST com NAO_PUBLICADO e link vazio (sem link)", async () => {
    const s = await novaSessao();
    try {
      await abrirNovoProduto(s);
      await preencherProduto(s, "Blusa Sem Instagram Fictícia");
      await s.pagina.getByRole("button", { name: "Criar produto" }).click();
      await esperarProdutoCriado(s);
      const [post] = postsDeProduto(s);
      assert.equal(post.corpo.instagramStatus, "NAO_PUBLICADO");
      assert.equal(post.corpo.instagramUrl, "");
      assert.equal(s.backend.produtos.at(-1).instagramUrl, null);
    } finally {
      await s.encerrar();
    }
  });

  test("edição de produto ANTIGO (sem os campos): abre “Não publicado”; adiciona, altera e remove o link; alterna o status; listagem mostra o status", async () => {
    const s = await novaSessao();
    try {
      assert.equal("instagramStatus" in s.backend.produtos[0], false, "produto anterior ao item");
      await s.abrir("/produtos", "Vestido Fictício");
      assert.equal(
        await s.pagina.locator('[data-testid="instagram-status"]').first().innerText(),
        "Instagram: não publicado",
      );

      const editar = async () => {
        await s.abrir(`/produtos/${PRODUTO_COM_ESTOQUE}/editar`, "Salvar alterações");
      };
      const salvar = async (quantidade) => {
        await s.pagina.getByRole("button", { name: "Salvar alterações" }).click();
        await s.pagina.getByText("Produto atualizado com sucesso.").first().waitFor();
        await esperarAte(
          async () => putsDeProduto(s).length === quantidade,
          `${quantidade} PUT(s)`,
        );
        return putsDeProduto(s).at(-1).corpo;
      };

      // 1) adiciona link e publica.
      await editar();
      const main = s.pagina.locator("main");
      assert.equal(await statusSelecionado(main), "Não publicado");
      assert.equal(await s.pagina.locator("#instagramUrl").inputValue(), "");
      await s.pagina.locator("#instagramUrl").fill(LINK);
      await s.escolher(s.pagina.locator("#instagramStatus"), "Publicado");
      let corpo = await salvar(1);
      assert.equal(corpo.instagramUrl, LINK);
      assert.equal(corpo.instagramStatus, "PUBLICADO");
      assert.equal(corpo.nome, "Vestido Fictício", "os demais campos seguem no PUT");

      // 2) a edição reabre com o gravado (prévia incluída) e altera o link.
      await editar();
      assert.equal(await statusSelecionado(main), "Publicado");
      assert.equal(await s.pagina.locator("#instagramUrl").inputValue(), LINK);
      await conferirPrevia(main, LINK, "instagram.com/p/UiItem2a");
      await s.pagina.locator("#instagramUrl").fill(LINK_NOVO);
      await conferirPrevia(main, LINK_NOVO, "instagram.com/p/UiItem2b");
      corpo = await salvar(2);
      assert.equal(corpo.instagramUrl, LINK_NOVO);

      // 3) remove o link (Limpar) e volta a "Não publicado".
      await editar();
      await s.pagina.getByRole("button", { name: "Limpar link" }).click();
      await s.escolher(s.pagina.locator("#instagramStatus"), "Não publicado");
      corpo = await salvar(3);
      assert.equal(corpo.instagramUrl, "");
      assert.equal(corpo.instagramStatus, "NAO_PUBLICADO");
      assert.equal(s.backend.produtos[0].instagramUrl, null);

      // 4) publicado SEM link é permitido; a listagem mostra o status de forma discreta.
      await editar();
      await s.escolher(s.pagina.locator("#instagramStatus"), "Publicado");
      await salvar(4);
      await s.abrir("/produtos", "Vestido Fictício");
      await esperarAte(
        async () =>
          (await s.pagina.locator('[data-testid="instagram-status"]').first().innerText()) ===
          "Instagram: publicado",
        "status publicado na listagem",
      );

      // Link inválido na edição: mensagem no campo e nenhum PUT a mais.
      await editar();
      await s.pagina.locator("#instagramUrl").fill("javascript:alert(1)");
      await s.pagina.getByRole("button", { name: "Salvar alterações" }).click();
      await s.pagina.getByText(MSG_LINK).waitFor();
      await dormir(300);
      assert.equal(putsDeProduto(s).length, 4);
    } finally {
      await s.encerrar();
    }
  });

  test("erro 400 do backend no link aparece no campo e o formulário mantém o que foi digitado", async () => {
    const s = await novaSessao();
    try {
      await s.abrir(`/produtos/${PRODUTO_COM_ESTOQUE}/editar`, "Salvar alterações");
      await s.pagina.locator("#instagramUrl").fill(LINK);
      const motivo = "Link recusado pelo servidor (fictício).";
      s.backend.comportamentos.push({ tipo: "erro-400", field: "instagramUrl", message: motivo });
      await s.pagina.getByRole("button", { name: "Salvar alterações" }).click();
      // A mensagem do backend aparece NO CAMPO (além do aviso geral).
      await s.pagina.locator("#instagramUrl-erro").getByText(motivo).waitFor();
      assert.equal(await s.pagina.locator("#instagramUrl").inputValue(), LINK);
    } finally {
      await s.encerrar();
    }
  });

  test("cadastro DENTRO da aquisição: o mesmo ProdutoForm mostra os campos; POST com link e status; segue para o item", async () => {
    const s = await novaSessao();
    try {
      await s.abrir(`/aquisicoes/${AQUISICAO_RASCUNHO}`, "AQ-009001");
      await s.pagina.getByRole("button", { name: "Adicionar produto" }).first().click();
      await s.dialogo().getByText("Adicionar produto à aquisição").waitFor();
      const dialogo = s.dialogo();
      assert.equal(await statusSelecionado(dialogo), "Não publicado");
      assert.equal(await previa(dialogo).count(), 0);

      await dialogo.locator("#nome").fill("Conjunto Aquisição Fictício");
      await s.escolher(dialogo.locator("#categoria"), "Vestidos");
      await dialogo.locator("#precoVenda").fill("149.9");
      await dialogo.locator("#instagramUrl").fill("ftp://instagram.com/p/x");
      await dialogo.getByRole("button", { name: "Criar produto" }).click();
      await dialogo.getByText(MSG_LINK).waitFor();
      assert.equal(postsDeProduto(s).length, 0);

      await dialogo.locator("#instagramUrl").fill(LINK);
      await conferirPrevia(dialogo, LINK, "instagram.com/p/UiItem2a");
      await s.escolher(dialogo.locator("#instagramStatus"), "Publicado");
      await dialogo.getByRole("button", { name: "Criar produto" }).click();
      await s.pagina
        .getByText("Produto cadastrado. Agora informe custo, preço e quantidades.")
        .first()
        .waitFor();
      const [post, ...outros] = postsDeProduto(s);
      assert.equal(outros.length, 0);
      assert.match(post.corpo.idempotencyKey, UUID, "mesma orquestração (useCadastroProduto)");
      assert.equal(post.corpo.instagramUrl, LINK);
      assert.equal(post.corpo.instagramStatus, "PUBLICADO");
      // O fluxo da aquisição continua: o editor do item abre para o produto criado.
      await s.dialogo().getByText("Conjunto Aquisição Fictício").first().waitFor();
      assert.equal(
        s.backend.escritas.filter((e) => e.caminho.startsWith("/aquisicoes")).length,
        0,
        "nada é gravado na aquisição antes de o item ser salvo",
      );
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Item 4: tarifas por adquirente × modalidade × bandeira × parcelas, PIX e repasse ─────────────────────────────────

describe("Item 4 — tarifas: grade da adquirente, PIX, detalhe da venda e relatório", () => {
  const celula = (dialogo, linha, modalidade, n) =>
    dialogo.getByLabel(`${linha} ${modalidade} ${n}x (%)`, { exact: true });

  test("grade: padrão herdada, tarifa específica, copiar padrão, débito e PIX percentual — o PATCH leva a tabela e o PIX", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/adquirentes", "Adquirente Fictícia A");
      const linhaA = s.pagina.getByRole("row", { name: /Adquirente Fictícia A/ });
      assert.match(await linhaA.innerText(), /PIX: isento/i, "sem configuração PIX = isento");
      await linhaA.getByRole("button", { name: "Editar adquirente" }).click();
      const d = s.dialogo();
      await d.getByText("Editar adquirente").waitFor();

      // Crédito (aba inicial): a padrão 1x = 3% gravada aparece; Visa 1x herda (valor apagado no placeholder).
      const PADRAO = "Padrão (todas as bandeiras)";
      assert.equal(await celula(d, PADRAO, "crédito", 1).inputValue(), "3");
      assert.equal(await celula(d, "Visa", "crédito", 1).inputValue(), "");
      assert.equal(await celula(d, "Visa", "crédito", 1).getAttribute("placeholder"), "3");

      await celula(d, PADRAO, "crédito", 6).fill("5,99");
      await celula(d, "Visa", "crédito", 6).fill("6,49");
      assert.equal(await celula(d, "Mastercard", "crédito", 6).getAttribute("placeholder"), "5,99");
      await d.getByRole("button", { name: "Copiar a tarifa padrão para Elo" }).click();
      assert.equal(await celula(d, "Elo", "crédito", 1).inputValue(), "3");
      assert.equal(await celula(d, "Elo", "crédito", 6).inputValue(), "5,99");

      // Valor inválido bloqueia o envio (0 a 100%).
      await celula(d, "Hipercard", "crédito", 2).fill("101");
      await d.getByRole("button", { name: "Salvar" }).click();
      await d.getByText(/Uma célula tem valor inválido/).waitFor();
      assert.equal(s.backend.escritas.length, 0, "célula inválida não envia");
      await celula(d, "Hipercard", "crédito", 2).fill("");

      // Débito: só 1x.
      await d.getByRole("tab", { name: "Débito" }).click();
      assert.equal(
        await d.getByRole("table", { name: "Tarifas de débito" }).locator("thead th").count(),
        3,
      );
      await celula(d, PADRAO, "débito", 1).fill("1,2");

      // PIX: um único tipo.
      await d.locator("#pix-PERCENTUAL").click();
      await d.locator("#pix-percentual").fill("0,99");

      await d.getByRole("button", { name: "Salvar" }).click();
      await s.pagina.getByText("Adquirente atualizada.").waitFor();
      const [patch, ...outras] = s.backend.escritas;
      assert.equal(outras.length, 0);
      assert.equal(patch.metodo, "PATCH");
      assert.deepEqual(patch.corpo.tabelaTarifas, [
        { modalidade: "debito", bandeira: null, parcelas: 1, percentual: 1.2 },
        { modalidade: "credito", bandeira: null, parcelas: 1, percentual: 3 },
        { modalidade: "credito", bandeira: null, parcelas: 6, percentual: 5.99 },
        { modalidade: "credito", bandeira: "VISA", parcelas: 6, percentual: 6.49 },
        { modalidade: "credito", bandeira: "ELO", parcelas: 1, percentual: 3 },
        { modalidade: "credito", bandeira: "ELO", parcelas: 6, percentual: 5.99 },
      ]);
      assert.deepEqual(patch.corpo.pix, { tipo: "PERCENTUAL", percentual: 0.99 });
    } finally {
      await s.encerrar();
    }
  });

  test("PIX: trocar o tipo descarta o valor do outro; valor fixo vai sozinho", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/adquirentes", "Adquirente Fictícia A");
      await s.pagina
        .getByRole("row", { name: /Adquirente Fictícia A/ })
        .getByRole("button", { name: "Editar adquirente" })
        .click();
      const d = s.dialogo();
      await d.locator("#pix-PERCENTUAL").click();
      await d.locator("#pix-percentual").fill("0,99");
      await d.locator("#pix-FIXO").click();
      assert.equal(await d.locator("#pix-percentual").count(), 0);
      await d.locator("#pix-valorFixo").fill("0,50");
      await d.getByRole("button", { name: "Salvar" }).click();
      await s.pagina.getByText("Adquirente atualizada.").waitFor();
      assert.deepEqual(s.backend.escritas[0].corpo.pix, { tipo: "FIXO", valorFixo: 0.5 });
    } finally {
      await s.encerrar();
    }
  });

  test("detalhe da venda: tarifa repassada (6x), PIX fixo e registro anterior ao Item 4, a partir do snapshot", async () => {
    const s = await novaSessao();
    try {
      s.backend.vendas.push(vendaComTarifas());
      await s.abrir("/vendas/venda-ficticia-v8", "Itens da venda");
      const blocos = s.pagina.getByTestId("tarifa-pagamento");
      await blocos.first().waitFor();
      assert.equal(await blocos.count(), 3);
      const textos = (await blocos.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));

      // Rótulo do pagamento com adquirente: o nome do snapshot e as parcelas.
      assert.equal(
        (await s.pagina.getByTestId("rotulo-pagamento").first().innerText()).trim(),
        "Cartão de crédito · Adquirente Fictícia A · 6x",
      );

      // Crédito 6x: repassada ao cliente, bandeira, acréscimo e total cobrado; líquido estimado = original.
      assert.match(textos[0], /Repassada ao cliente/i);
      assert.match(textos[0], /Tarifa específica da bandeira · tabela v3/);
      assert.match(textos[0], /Crédito · 6x/);
      assert.match(textos[0], /Bandeira Visa/);
      assert.match(textos[0], /Valor original R\$\s180,00/);
      assert.match(textos[0], /Acréscimo repassado R\$\s9,47/);
      assert.match(textos[0], /Total cobrado R\$\s189,47/);
      assert.match(textos[0], /Tarifa R\$\s9,47 \(5%\)/);
      assert.match(textos[0], /Líquido estimado R\$\s180,00/);

      // PIX fixo: absorvida pela loja, sem bandeira nem acréscimo.
      assert.match(textos[1], /Absorvida pela loja/i);
      assert.match(textos[1], /Tarifa PIX: valor fixo/);
      assert.doesNotMatch(textos[1], /Bandeira|Acréscimo/);
      assert.match(textos[1], /Tarifa R\$\s0,50 \(valor fixo\)/);
      assert.match(textos[1], /Líquido estimado R\$\s19,50/);

      // Snapshot antigo: loja absorveu, bandeira não registrada, original = bruto.
      assert.match(textos[2], /Absorvida pela loja \(registro anterior\)/i);
      assert.match(textos[2], /Bandeira Não registrada/);
      assert.match(textos[2], /Total cobrado R\$\s30,00/);
      assert.match(textos[2], /Líquido estimado R\$\s29,55/);
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("detalhe: PIX sem adquirente (isento), observação da venda e devolução parcial rateada por forma, a partir do gravado", async () => {
    const s = await novaSessao();
    try {
      s.backend.vendas.push(vendaComEstornos());
      await s.abrir("/vendas/venda-ficticia-v9", "Itens da venda");
      const observacao = s.pagina.getByTestId("observacao-venda");
      await observacao.waitFor();
      assert.match(
        (await observacao.innerText()).replace(/\s+/g, " "),
        /Observação da venda PIX recebido em conta CNPJ Nubank\./i,
      );

      const tarifaPix = (
        await s.pagina.getByTestId("tarifa-pagamento").first().innerText()
      ).replace(/\s+/g, " ");
      assert.match(tarifaPix, /PIX sem adquirente \(isento\)/);
      assert.match(tarifaPix, /Adquirente Sem adquirente/);
      assert.match(tarifaPix, /Tarifa R\$\s0,00 \(isento\)/);
      assert.match(tarifaPix, /Líquido estimado R\$\s40,00/);

      // Rótulo do PIX sem adquirente: "Sem adquirente", nunca "null" nem adquirente inventada.
      const rotulos = (await s.pagina.getByTestId("rotulo-pagamento").allInnerTexts()).map((t) =>
        t.trim(),
      );
      assert.equal(rotulos[0], "PIX · Sem adquirente");
      assert.ok(
        rotulos.every((r) => !/null/i.test(r)),
        `rótulos: ${rotulos.join(" | ")}`,
      );

      const estornos = s.pagina.getByTestId("estornos-cancelamento");
      await estornos.waitFor();
      const pix = (await estornos.locator('[data-estorno="PIX"]').innerText()).replace(/\s+/g, " ");
      assert.match(pix, /^PIX R\$\s20,00 Original R\$\s20,00$/);
      const credito = (
        await estornos.locator('[data-estorno="CARTAO_DE_CREDITO"]').innerText()
      ).replace(/\s+/g, " ");
      assert.match(credito, /Cartão de crédito · Adquirente Fictícia A R\$\s31,58/);
      assert.match(
        credito,
        /Original R\$\s30,00 · acréscimo devolvido R\$\s1,58 · tarifa não recuperada R\$\s1,58/,
      );
      assert.doesNotMatch(
        credito,
        /tarifa recuperada/,
        "tarifa recuperada não informada não aparece",
      );
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("relatórios: aba Tarifas com totais (absorvidas × repassadas) e agrupamentos por adquirente, modalidade e bandeira", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/relatorios?aba=tarifas", "Total de tarifas");
      const main = s.pagina.locator("main");
      const texto = (await main.innerText()).replace(/\s+/g, " ");
      assert.match(texto, /Valor processado R\$\s239,47/i);
      assert.match(texto, /Total de tarifas R\$\s10,42/i);
      assert.match(texto, /Absorvidas pela loja R\$\s0,95/);
      assert.match(texto, /Repassadas aos clientes R\$\s9,47/i);
      assert.match(texto, /Acréscimos cobrados R\$\s9,47/);
      assert.doesNotMatch(texto, /lucro/i, "nenhum cálculo de lucro");
      // Item 4 — cancelamentos e devoluções: devolvido, acréscimo devolvido/retido e tarifa não recuperada.
      assert.match(texto, /Cancelamentos e devoluções R\$\s90,00/i);
      assert.match(texto, /Acréscimos devolvidos R\$\s4,74 · retidos R\$\s4,73/);
      assert.match(texto, /Tarifa não recuperada R\$\s4,74/i);

      const linhas = async (nome) =>
        (await s.pagina.getByRole("table", { name: nome }).locator("tbody tr").allInnerTexts()).map(
          (t) => t.replace(/\s+/g, " ").trim(),
        );
      const porAdquirente = await linhas("Por adquirente");
      assert.equal(porAdquirente.length, 2);
      assert.match(
        porAdquirente[0],
        // Pagamentos · Processado · Tarifas · Absorvidas · Repassadas · Devolvido · Acréscimo devolvido · Não recuperada · Líquido
        /^Adquirente Fictícia A 1 R\$\s189,47 R\$\s9,47 R\$\s0,00 R\$\s9,47 R\$\s90,00 R\$\s4,74 R\$\s4,74 R\$\s180,00$/,
      );
      assert.deepEqual(
        (await linhas("Por modalidade")).map((l) => l.split(" ")[0]),
        ["Crédito", "Débito", "PIX"],
      );
      const porBandeira = await linhas("Por bandeira");
      assert.equal(porBandeira.length, 2, "o PIX não entra no agrupamento por bandeira");
      assert.match(porBandeira[1], /^Não registrada/);

      // O período escolhido vai na consulta.
      await s.pagina.locator("#relatorios-de").fill("2026-12-01");
      await esperarAte(
        async () => s.backend.consultasTarifas.some((q) => q.de === "2026-12-01"),
        "consulta com o período",
      );
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });
});

// ─── Foco nos menus de ações que abrem diálogos (produtos e períodos) ─────────────────────────────────────────────

describe("foco nos menus de ações: o menu não disputa o foco com o diálogo que abriu (produtos, coleções e campanhas)", () => {
  /**
   * Navega pelas setas até o item `rotulo`. O Radix move o foco de forma ASSÍNCRONA (setTimeout) depois de cada seta:
   * ler `document.activeElement` logo após a tecla ainda vê o item anterior (falha intermitente "Visualizar" no CI).
   * Por isso espera o foco estar num item do menu e, a cada seta, espera o foco MUDAR antes de ler de novo.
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

  /** Registra toda saída de foco de DENTRO de um diálogo para FORA dele (o menu roubando o foco). */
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
  const esperarFocoNoBotao = (s, rotulo) =>
    s.pagina.waitForFunction(
      (r) => document.activeElement?.getAttribute("aria-label") === r,
      rotulo,
    );

  /** Diálogo comum (role=dialog) ou de confirmação (role=alertdialog). */
  const modal = (s) => s.pagina.locator('[role="dialog"],[role="alertdialog"]');

  /** Abre o menu pelo mouse e escolhe o item; espera o diálogo aparecer e o menu terminar de sair. */
  async function escolherNoMenu(s, botao, item) {
    await s.pagina.getByRole("button", { name: botao }).first().click();
    await s.pagina.getByRole("menuitem", { name: item, exact: true }).click();
    await modal(s).first().waitFor();
    await s.pagina.getByRole("menu").waitFor({ state: "detached" });
  }

  test("coleção › Editar: foco dentro do diálogo, digitação imediata sem perda, Salvar fecha e o foco volta ao botão", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/colecoes", "Coleção Fictícia");
      await vigiarSaidasDeFoco(s.pagina);
      await escolherNoMenu(s, "Ações de Coleção Fictícia", "Editar");
      await s.dialogo().getByText("Editar coleção").waitFor();
      assert.equal(await focoDentroDoDialogo(s), true);
      assert.deepEqual(await saidas(s), [], "o menu não tira o foco do diálogo");
      const nome = s.dialogo().locator("#nome");
      await nome.fill("");
      await nome.pressSequentially("Coleção Revisada");
      assert.equal(await nome.inputValue(), "Coleção Revisada", "nenhuma tecla perdida");
      await s.dialogo().getByRole("button", { name: "Salvar" }).click();
      await s.pagina.getByText("Coleção atualizada.").waitFor();
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Coleção Revisada");
    } finally {
      await s.encerrar();
    }
  });

  test("campanha › Editar: Cancelar e Esc fecham o diálogo e devolvem o foco ao botão 'Ações' (nunca ao documento)", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/campanhas", "Campanha Fictícia");
      await vigiarSaidasDeFoco(s.pagina);
      await escolherNoMenu(s, "Ações de Campanha Fictícia", "Editar");
      await s.dialogo().getByText("Editar campanha").waitFor();
      assert.equal(await focoDentroDoDialogo(s), true);
      assert.deepEqual(await saidas(s), [], "o menu não tira o foco do diálogo");
      await s.dialogo().getByRole("button", { name: "Cancelar" }).click();
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Campanha Fictícia");

      await s.pagina.evaluate(() => (window.__saidasDeFoco = []));
      await escolherNoMenu(s, "Ações de Campanha Fictícia", "Editar");
      assert.deepEqual(await saidas(s), [], "reabrir também não tira o foco do diálogo");
      await s.pagina.keyboard.press("Escape");
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Campanha Fictícia");
      assert.equal(s.backend.escritas.length, 0, "cancelar não grava nada");
    } finally {
      await s.encerrar();
    }
  });

  test("produto › Ativar promoção: foco no diálogo, digitação imediata sem perda; Esc devolve o foco ao botão", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/produtos", "Vestido Fictício");
      await vigiarSaidasDeFoco(s.pagina);
      await escolherNoMenu(s, /^Ações de Vestido Fictício/, "Ativar promoção");
      await s.dialogo().getByRole("heading", { name: "Ativar promoção" }).waitFor();
      assert.equal(await focoDentroDoDialogo(s), true);
      assert.deepEqual(await saidas(s), []);
      const preco = s.dialogo().locator("#precoPromocional");
      await preco.fill("");
      await preco.pressSequentially("99.90");
      assert.equal(await preco.inputValue(), "99.90", "nenhuma tecla perdida");
      const rotulo = await s.pagina.evaluate(() => {
        // O botão de origem é o "Ações de …" do card cujo menu foi aberto (há mais de um produto fictício).
        const botoes = [
          ...document.querySelectorAll('button[aria-label^="Ações de Vestido Fictício"]'),
        ];
        return botoes[0]?.getAttribute("aria-label") ?? null;
      });
      await s.pagina.keyboard.press("Escape");
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, rotulo);
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("produto › Excluir: o diálogo de confirmação recebe o foco; Cancelar devolve o foco ao botão", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/produtos", "Vestido Fictício");
      await vigiarSaidasDeFoco(s.pagina);
      await escolherNoMenu(s, /^Ações de Vestido Fictício/, "Excluir");
      assert.equal(await focoDentroDoDialogo(s), true);
      assert.deepEqual(await saidas(s), []);
      await modal(s).getByRole("button", { name: "Cancelar" }).click();
      await modal(s).waitFor({ state: "detached" });
      await s.pagina.waitForFunction(() =>
        document.activeElement?.getAttribute("aria-label")?.startsWith("Ações de Vestido Fictício"),
      );
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("coleção › Inativar (sem diálogo): o menu mantém o padrão e o foco volta ao botão — nunca fica perdido", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/colecoes", "Coleção Fictícia");
      await s.pagina.getByRole("button", { name: "Ações de Coleção Fictícia" }).click();
      await s.pagina.getByRole("menuitem", { name: /^(Inativar|Ativar)$/ }).click();
      await s.pagina.getByRole("menu").waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Coleção Fictícia");
      assert.equal(await s.dialogo().count(), 0);
    } finally {
      await s.encerrar();
    }
  });

  test("teclado: Enter abre o menu, setas escolhem 'Editar', Enter abre o diálogo; Tab/Shift+Tab ficam no diálogo; Esc devolve o foco", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/colecoes", "Coleção Fictícia");
      await vigiarSaidasDeFoco(s.pagina);
      const botao = s.pagina.getByRole("button", { name: "Ações de Coleção Fictícia" });
      await botao.focus();
      await s.pagina.keyboard.press("Enter");
      await s.pagina.getByRole("menu").waitFor();
      // Navega até "Editar" só pelo teclado.
      await navegarNoMenuAte(s.pagina, "Editar", 6);
      assert.equal(
        await s.pagina.evaluate(() => document.activeElement?.textContent?.trim()),
        "Editar",
      );
      await s.pagina.keyboard.press("Enter");
      await s.dialogo().getByText("Editar coleção").waitFor();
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
      assert.deepEqual(await saidas(s), [], "Tab/Shift+Tab nunca levaram o foco para fora");
      await s.pagina.keyboard.press("Escape");
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Coleção Fictícia");
    } finally {
      await s.encerrar();
    }
  });
});

describe("foco nos menus de ações do card de pessoas (fornecedores e vendedores)", () => {
  const focoDentroDoDialogo = (s) =>
    s.pagina.evaluate(
      () => !!document.activeElement?.closest('[role="dialog"],[role="alertdialog"]'),
    );
  const esperarFocoNoBotao = (s, rotulo) =>
    s.pagina.waitForFunction(
      (r) => document.activeElement?.getAttribute("aria-label") === r,
      rotulo,
    );

  test("fornecedor › Editar: digitação imediata sem perda; Cancelar devolve o foco ao botão 'Ações'", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/fornecedores", "Fornecedor Fictício");
      await s.pagina.getByRole("button", { name: "Ações de Fornecedor Fictício" }).click();
      await s.pagina.getByRole("menuitem", { name: "Editar", exact: true }).click();
      await s.dialogo().getByText("Editar fornecedor").waitFor();
      await s.pagina.getByRole("menu").waitFor({ state: "detached" });
      assert.equal(await focoDentroDoDialogo(s), true);
      const nome = s.dialogo().locator("#nome");
      await nome.fill("");
      await nome.pressSequentially("Fornecedor Revisado");
      assert.equal(await nome.inputValue(), "Fornecedor Revisado", "nenhuma tecla perdida");
      await s.dialogo().getByRole("button", { name: "Cancelar" }).click();
      await s.dialogo().waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Fornecedor Fictício");
      assert.equal(s.backend.escritas.length, 0);
    } finally {
      await s.encerrar();
    }
  });

  test("vendedora › Inativar (sem diálogo): o foco volta ao botão 'Ações' — nunca fica perdido no documento", async () => {
    const s = await novaSessao();
    try {
      await s.abrir("/vendedores", "Vendedora Fictícia");
      await s.pagina.getByRole("button", { name: "Ações de Vendedora Fictícia" }).click();
      await s.pagina.getByRole("menuitem", { name: /^(Inativar|Ativar)$/ }).click();
      await s.pagina.getByRole("menu").waitFor({ state: "detached" });
      await esperarFocoNoBotao(s, "Ações de Vendedora Fictícia");
      assert.equal(await s.dialogo().count(), 0);
    } finally {
      await s.encerrar();
    }
  });
});
