import { registerMock, type MockContext } from "./mock-transport";
import { calcularTarifaMock, conferirConfirmacaoMock } from "./tarifas.mock";
import {
  aplicarNaParcela,
  baixaDestaParcela,
  distribuirRecebimento,
  recalcularParcelas,
  saldoDaParcela,
} from "./parcelas-fiado.mock";
import {
  agora,
  clonar,
  db,
  gerarId,
  recalcularProduto,
  sincronizarAgregadosClientes,
  sincronizarAgregadosVendedores,
} from "./db";
import {
  caixaAberto,
  registrarDevolucao,
  registrarRecebimentoParcela,
  registrarRecebimentoPosterior,
} from "./caixas.lancamentos";
import { ApiError } from "@/types/api";
import {
  calcularFacetasApi,
  filtrarPorSelecao,
  lerSelecaoDaQuery,
  valoresUnicos,
  type FacetaServidor,
} from "@/lib/filtros/facetas-servidor";
import {
  CONSUMIDOR_FINAL,
  FACETAS_VENDA,
  vendaCorresponde,
  vendaCorrespondeBusca,
} from "@/utils/vendas-filtros";
import {
  FAIXAS_VALOR_VENDA,
  OPCOES_PERIODO_VENDA,
  ordenarVendas,
  type OrdenacaoVenda,
} from "@/utils/venda";
import {
  FORMAS_PAGAMENTO,
  ROTULO_FORMA,
  ehFormaRecebimento,
  exigeAdquirente,
  type FormaRecebimento,
} from "@/utils/forma-pagamento";
import {
  STATUS_VENDA,
  type BaixaParcelaPayload,
  type PreviaPagamentoPayload,
  type CancelamentoPayload,
  type ItemDevolvido,
  type RegistrarRecebimentoPayload,
  type TarifaAplicada,
  type VendaDetalhe,
  type VendaResumo,
  type VendasEstatisticas,
} from "@/types/venda";

function arredondar(valor: number): number {
  return Number(valor.toFixed(2));
}

/**
 * Fase 5.3 / Item 4 — espelho de `VendasService.validarPagamentoEstruturado` (backend): a forma é um código recebível
 * (FIADO recusado); dinheiro sem adquirente; PIX com adquirente opcional (tarifa PIX dela); cartões com adquirente ativa,
 * bandeira e tarifa específica/padrão para as parcelas (débito: 1); crédito acima de 3x exige o total com acréscimo
 * confirmado. Devolve o que o pagamento grava.
 */
function validarFormaRecebida(
  dados: {
    forma: unknown;
    adquirenteId?: string | undefined;
    parcelas?: number | undefined;
    bandeira?: string | undefined;
    valorCobradoConfirmado?: number | undefined;
    valor: number;
  },
  campoForma: string,
  conferirConfirmacao = true,
): {
  forma: FormaRecebimento;
  parcelas: number;
  adquirenteId?: string;
  tarifaAplicada?: TarifaAplicada;
} {
  if (!ehFormaRecebimento(dados.forma)) {
    const message =
      dados.forma === "FIADO"
        ? "FIADO só é aceito na criação da venda, para o saldo que a cliente fica devendo."
        : "Forma de pagamento inválida. Use: DINHEIRO, PIX, CARTAO_DE_DEBITO, CARTAO_DE_CREDITO. FIADO não é aceito aqui.";
    throw ApiError.validation("Dados inválidos.", [{ field: campoForma, message }]);
  }
  const forma = dados.forma;
  const valorBruto = arredondar(dados.valor);
  const adquirenteAtiva = (id: string) => {
    const adquirente = db.adquirentes.find((item) => item.id === id && item.excluidoEm === null);
    if (!adquirente) throw ApiError.notFound("Adquirente não encontrada.");
    if (!adquirente.ativo)
      throw ApiError.validation("Dados inválidos.", [
        { field: "pagamentos", message: "A adquirente informada está inativa." },
      ]);
    return adquirente;
  };
  if (!exigeAdquirente(forma)) {
    if (dados.bandeira)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "pagamentos",
          message: `Bandeira não se aplica a pagamento em ${ROTULO_FORMA[forma]}.`,
        },
      ]);
    if (dados.adquirenteId && forma !== "PIX")
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "pagamentos",
          message: `Adquirente não deve ser informado para pagamento em ${ROTULO_FORMA[forma]}.`,
        },
      ]);
    if ((dados.parcelas ?? 1) !== 1)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "pagamentos",
          message: `Pagamento em ${ROTULO_FORMA[forma]} deve ser em 1 parcela.`,
        },
      ]);
    if (conferirConfirmacao)
      conferirConfirmacaoMock(undefined, dados.valorCobradoConfirmado, valorBruto);
    if (forma === "PIX" && dados.adquirenteId) {
      const adquirente = adquirenteAtiva(dados.adquirenteId);
      return {
        forma,
        parcelas: 1,
        adquirenteId: adquirente.id,
        tarifaAplicada: calcularTarifaMock(adquirente, "pix", null, 1, valorBruto),
      };
    }
    return { forma, parcelas: 1 };
  }
  const modalidade = forma === "CARTAO_DE_DEBITO" ? "debito" : "credito";
  if (!dados.adquirenteId)
    throw ApiError.validation("Dados inválidos.", [
      {
        field: "pagamentos",
        message: `Adquirente é obrigatório para pagamento no ${modalidade === "credito" ? "crédito" : "débito"}.`,
      },
    ]);
  const parcelas = modalidade === "debito" ? (dados.parcelas ?? 1) : dados.parcelas;
  if (modalidade === "debito" && parcelas !== 1)
    throw ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: "Pagamento no débito deve ser em 1 parcela." },
    ]);
  if (parcelas === undefined)
    throw ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: "Parcelamento no crédito deve ser informado." },
    ]);
  if (parcelas < 1 || parcelas > 12)
    throw ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: "Parcelamento no crédito deve estar entre 1 e 12 parcelas." },
    ]);
  const adquirente = adquirenteAtiva(dados.adquirenteId);
  const tarifaAplicada = calcularTarifaMock(
    adquirente,
    modalidade,
    dados.bandeira ?? null,
    parcelas,
    valorBruto,
  );
  if (conferirConfirmacao)
    conferirConfirmacaoMock(tarifaAplicada, dados.valorCobradoConfirmado, valorBruto);
  return { forma, parcelas, adquirenteId: adquirente.id, tarifaAplicada };
}
function encontrar(id: string): VendaDetalhe {
  const venda = db.vendasDetalhes.find((item) => item.id === id);
  if (!venda) throw ApiError.notFound("Venda não encontrada.");
  return venda;
}

function resumoDe(id: string): VendaResumo | undefined {
  return db.vendas.find((item) => item.id === id);
}

/** Reprojeta os campos do resumo a partir do detalhamento (papel do NestJS). */
function sincronizarResumo(venda: VendaDetalhe): void {
  const resumo = resumoDe(venda.id);
  if (!resumo) return;
  Object.assign(resumo, {
    status: venda.status,
    valorPago: venda.valorPago,
    valorPendente: venda.valorPendente,
    valorDevolvido: venda.valorDevolvido,
    totalItens: venda.totalItens,
  });
  sincronizarAgregadosClientes();
  sincronizarAgregadosVendedores();
}

/** Devolução física ao estoque: o item volta para o tamanho de origem. */
function devolverAoEstoque(
  produtoId: string,
  varianteId: string | null,
  tamanho: string | null,
  quantidade: number,
): void {
  const produto = db.produtos.find((item) => item.id === produtoId);
  if (!produto || quantidade <= 0) return;
  const variante = produto.variantes.find((item) => item.id === varianteId) ?? produto.variantes[0];
  if (!variante) return;
  const alvo = variante.tamanhos.find((item) => item.tamanho === tamanho) ?? variante.tamanhos[0];
  if (!alvo) return;
  alvo.quantidade += quantidade;
  recalcularProduto(produto);
}

function estatisticas(vendas: VendaResumo[]): VendasEstatisticas {
  const faturaveis = vendas.filter((venda) => venda.status !== "cancelada");
  const canceladas = vendas.filter((venda) => venda.status === "cancelada");
  const emPagamento = vendas.filter((venda) => venda.status === "em_pagamento");
  const faturamento = arredondar(
    faturaveis.reduce((total, venda) => total + venda.valorFinal - venda.valorDevolvido, 0),
  );
  return {
    totalVendas: vendas.length,
    faturamento,
    ticketMedio: faturaveis.length ? arredondar(faturamento / faturaveis.length) : 0,
    itensVendidos: faturaveis.reduce((total, venda) => total + venda.totalItens, 0),
    vendasEmPagamento: emPagamento.length,
    valorEmAberto: arredondar(emPagamento.reduce((total, venda) => total + venda.valorPendente, 0)),
    vendasCanceladas: canceladas.length,
    valorCancelado: arredondar(canceladas.reduce((total, venda) => total + venda.valorFinal, 0)),
    descontoConcedido: arredondar(
      faturaveis.reduce((total, venda) => total + venda.descontoTotal, 0),
    ),
  };
}

/** Valores possíveis de cada filtro (fixos como no backend; vendedor/cliente/caixa vêm das próprias vendas). */
function valoresDaFaceta(id: string, vendas: VendaResumo[]): string[] {
  switch (id) {
    case FACETAS_VENDA.status:
      return [...STATUS_VENDA];
    case FACETAS_VENDA.periodo:
      return OPCOES_PERIODO_VENDA.map((opcao) => opcao.valor);
    case FACETAS_VENDA.vendedor:
      return valoresUnicos(vendas.map((venda) => venda.vendedorId));
    case FACETAS_VENDA.cliente:
      return [
        ...(vendas.some((venda) => venda.clienteId === null) ? [CONSUMIDOR_FINAL] : []),
        ...valoresUnicos(vendas.map((venda) => venda.clienteId)),
      ];
    case FACETAS_VENDA.pagamento:
      return [...FORMAS_PAGAMENTO];
    case FACETAS_VENDA.caixa:
      return valoresUnicos(vendas.map((venda) => venda.caixaCodigo));
    case FACETAS_VENDA.valor:
      return FAIXAS_VALOR_VENDA.map((faixa) => faixa.valor);
    case FACETAS_VENDA.condicoes:
      return ["promocao", "desconto", "cheio"];
    case FACETAS_VENDA.financeiro:
      return ["quitada", "pendente", "parcelada", "devolucao"];
    default:
      return [];
  }
}

export function registerVendasMocks(): void {
  /** Estatísticas precisam ser registradas ANTES de /vendas/:id. */
  registerMock("GET", "/vendas/estatisticas", () => ({ data: estatisticas(db.vendas) }));

  // Fase 8.6 (G-06) — como o backend: SEMPRE paginado e filtrado no servidor (`VendasRepository.listarComFacetas`).
  // Cada venda traz as linhas de pagamento e as parcelas do FIADO (documento completo), de onde as telas derivam
  // formas e parcelas; as contagens dos filtros (`facets`) valem para o conjunto completo da consulta, não a página.
  registerMock("GET", "/vendas", ({ query }) => {
    const agora = new Date();
    const todas: VendaResumo[] = db.vendas.map((resumo) => {
      const detalhe = db.vendasDetalhes.find((item) => item.id === resumo.id);
      return detalhe
        ? { ...resumo, pagamentos: detalhe.pagamentos, parcelas: detalhe.parcelas }
        : resumo;
    });
    const buscadas = todas.filter((venda) =>
      vendaCorrespondeBusca(venda, String(query["busca"] ?? "")),
    );
    const facetas: FacetaServidor<VendaResumo>[] = Object.values(FACETAS_VENDA).map((id) => ({
      id,
      valores: (itens) => valoresDaFaceta(id, itens),
      corresponde: (venda, valor) => vendaCorresponde(id, venda, valor, agora),
    }));
    const selecao = lerSelecaoDaQuery(query, facetas);
    const facets = calcularFacetasApi(buscadas, facetas, selecao);
    const ordenarPor = ["data", "valor", "pendente"].includes(String(query["ordenarPor"]))
      ? String(query["ordenarPor"])
      : "data";
    const ordem = query["ordem"] === "asc" ? "asc" : "desc";
    const filtradas = ordenarVendas(
      filtrarPorSelecao(buscadas, facetas, selecao),
      `${ordenarPor}-${ordem}` as OrdenacaoVenda,
    );
    const limit = Math.min(100, Math.max(1, Number(query["limit"]) || 20));
    const page = Math.max(1, Number(query["page"]) || 1);
    return {
      data: clonar(filtradas.slice((page - 1) * limit, page * limit)),
      meta: {
        total: filtradas.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filtradas.length / limit)),
      },
      facets,
    };
  });

  // Fase 8.6 — pendências de vendas. No mock o estoque volta e os efeitos do cancelamento terminam na mesma hora
  // (`efeitosPosteriores: "concluidos"`), então não há pendência; as ações, como no backend, são idempotentes e
  // devolvem a venda sem mudar nada quando não há o que fazer. Registradas ANTES de /vendas/:id.
  registerMock("GET", "/vendas/restauracoes-estoque/pendentes", () => ({
    data: { totalVendas: 0, vendasListadas: 0, itens: [] },
  }));
  registerMock("GET", "/vendas/efeitos-pendentes", () => ({
    data: { totalVendas: 0, vendasListadas: 0, itens: [] },
  }));
  registerMock("POST", "/vendas/:id/restauracao-estoque/reconciliacao", ({ params }) => ({
    data: clonar(encontrar(params["id"]!)),
  }));
  registerMock("POST", "/vendas/:id/efeitos-pendentes/conclusao", ({ params }) => ({
    data: clonar(encontrar(params["id"]!)),
  }));

  registerMock("GET", "/vendas/:id", ({ params }) => ({ data: clonar(encontrar(params["id"]!)) }));

  /** Baixa de parcela: quando o pendente chega a zero, a venda vira CONCLUIDA. */
  registerMock("POST", "/vendas/:id/parcelas/:parcelaId/baixa", ({ params, body }) => {
    const venda = encontrar(params["id"]!);
    if (venda.status === "cancelada")
      throw ApiError.validation("Venda cancelada não aceita novas baixas.");

    const parcela = venda.parcelas.find((item) => item.id === params["parcelaId"]);
    if (!parcela) throw ApiError.notFound("Parcela não encontrada.");

    const payload = (body ?? {}) as Partial<BaixaParcelaPayload>;
    const idempotencyKey = payload.idempotencyKey?.trim() || undefined;
    if (idempotencyKey) {
      const existente = venda.pagamentos.find((item) => item.idempotencyKey === idempotencyKey);
      if (existente) {
        // Correção D2 — replay só se a trilha DESTA parcela tiver a baixa com esse pagamento.
        if (!baixaDestaParcela(parcela, existente.id))
          throw ApiError.conflict(
            "Esta idempotencyKey já foi usada para baixar outra parcela desta venda. Gere uma nova chave para esta operação.",
          );
        return { data: clonar(venda) };
      }
    }

    // Correção D2 — a baixa quita o SALDO da parcela.
    const saldo = saldoDaParcela(parcela);
    if (saldo === 0) throw ApiError.validation("Esta parcela já está quitada.");
    if (saldo > venda.valorPendente)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "valor",
          message: `O saldo da parcela (${saldo.toFixed(2)}) excede o saldo pendente da venda (${venda.valorPendente.toFixed(2)}).`,
        },
      ]);
    if (payload.valor !== undefined && arredondar(Number(payload.valor)) !== saldo) {
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "valor",
          message:
            arredondar(Number(payload.valor)) > saldo
              ? `O valor informado (${Number(payload.valor).toFixed(2)}) é maior que o saldo da parcela ${parcela.numero}/${parcela.total} (${saldo.toFixed(2)}).`
              : `A baixa quita o saldo inteiro da parcela ${parcela.numero}/${parcela.total} (${saldo.toFixed(2)}). Para receber só uma parte, use "Receber pagamento".`,
        },
      ]);
    }

    // Fase 5.1 — forma obrigatória (código recebível), nunca herdada da venda.
    const recebida = validarFormaRecebida(
      {
        forma: payload.formaPagamento,
        adquirenteId: payload.adquirenteId,
        parcelas: payload.parcelas,
        bandeira: payload.bandeira,
        valorCobradoConfirmado: payload.valorCobradoConfirmado,
        valor: saldo,
      },
      "formaPagamento",
    );
    const forma = recebida.forma;

    const dataBaixa = agora();
    const pagamentoId = gerarId("pag");
    aplicarNaParcela(parcela, saldo, { pagamentoId, data: dataBaixa, forma, origem: "baixa" });
    recalcularParcelas(venda);
    venda.pagamentos.push({
      id: pagamentoId,
      forma,
      valor: saldo,
      dataPagamento: dataBaixa,
      parcelas: recebida.parcelas,
      observacao: `Parcela ${parcela.numero}/${parcela.total} (baixa no backoffice)`,
      ...(recebida.adquirenteId ? { adquirenteId: recebida.adquirenteId } : {}),
      ...(recebida.tarifaAplicada ? { tarifaAplicada: recebida.tarifaAplicada } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    venda.valorPago = arredondar(
      venda.pagamentos.reduce((total, pagamento) => total + pagamento.valor, 0),
    );
    venda.valorPendente = arredondar(Math.max(0, venda.valorFinal - venda.valorPago));
    if (venda.valorPendente === 0) venda.status = "concluida";
    venda.historico.push({
      id: gerarId("ev"),
      dataHora: dataBaixa,
      tipo: "baixa_parcela",
      descricao: `Baixa da parcela ${parcela.numero}/${parcela.total} em ${ROTULO_FORMA[forma]} (${saldo.toFixed(2)})`,
      autor: "Backoffice",
    });

    // O valor recebido (o saldo da parcela) entra no caixa aberto (regra financeira do módulo Caixa).
    registrarRecebimentoParcela(venda, parcela, forma, saldo);

    sincronizarResumo(venda);
    return { data: clonar(venda) };
  });

  /**
   * Recebimento posterior (Etapa 18.29) — valor livre contra o saldo
   * pendente, independente de parcela formal. Espelha
   * `VendasService.receberPagamento` do mariela-backend, incluindo a
   * deduplicação por `idempotencyKey`.
   */
  /** Item 4 — prévia (mesmo cálculo da confirmação, sem exigir o total confirmado). Nada é gravado. */
  registerMock("POST", "/vendas/pagamentos/previa", ({ body }) => {
    const payload = (body ?? {}) as Partial<PreviaPagamentoPayload>;
    const valor = arredondar(Number(payload.valor));
    if (!Number.isFinite(valor) || valor <= 0)
      throw ApiError.validation("Dados inválidos.", [
        { field: "valor", message: "Valor do pagamento deve ser maior que zero." },
      ]);
    const recebida = validarFormaRecebida(
      {
        forma: payload.forma,
        adquirenteId: payload.adquirenteId,
        parcelas: payload.parcelas,
        bandeira: payload.bandeira,
        valor,
      },
      "forma",
      false,
    );
    const tarifa = recebida.tarifaAplicada ?? null;
    return {
      data: {
        forma: recebida.forma,
        parcelas: recebida.parcelas,
        adquirenteId: recebida.adquirenteId ?? null,
        valorOriginal: valor,
        acrescimo: tarifa?.acrescimo ?? 0,
        valorCobrado: tarifa?.valorCobrado ?? valor,
        responsavel: tarifa?.responsavel ?? null,
        tarifa,
      },
    };
  });

  registerMock("POST", "/vendas/:id/recebimentos", ({ params, body }) => {
    const venda = encontrar(params["id"]!);
    if (venda.status === "cancelada")
      throw ApiError.validation("Venda cancelada não aceita novos recebimentos.");

    if (!caixaAberto())
      throw ApiError.validation(
        "Nenhum caixa aberto. Abra o caixa antes de registrar o recebimento.",
      );

    const payload = (body ?? {}) as Partial<RegistrarRecebimentoPayload>;
    const valor = Number(payload.valor);

    if (!Number.isFinite(valor) || valor <= 0)
      throw ApiError.validation("Dados inválidos.", [
        { field: "valor", message: "Informe um valor maior que zero." },
      ]);

    if (venda.valorPendente <= 0)
      throw ApiError.validation("Esta venda já está quitada; nenhum recebimento é necessário.");

    if (arredondar(valor) > venda.valorPendente)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "valor",
          message: `Recebimento maior que o saldo pendente (${venda.valorPendente.toFixed(2)}).`,
        },
      ]);

    const idempotencyKey = payload.idempotencyKey?.trim() || undefined;
    if (idempotencyKey) {
      const existente = venda.pagamentos.find((item) => item.idempotencyKey === idempotencyKey);
      if (existente) {
        if (arredondar(existente.valor) !== arredondar(valor))
          throw ApiError.conflict(
            "Esta idempotencyKey já foi usada para um recebimento com valor diferente. Gere uma nova chave para esta operação.",
          );
        return { data: clonar(venda) };
      }
    }

    const { forma, parcelas, adquirenteId, tarifaAplicada } = validarFormaRecebida(
      {
        forma: payload.forma,
        adquirenteId: payload.adquirenteId,
        parcelas: payload.parcelas,
        bandeira: payload.bandeira,
        valorCobradoConfirmado: payload.valorCobradoConfirmado,
        valor,
      },
      "forma",
    );

    const dataHora = agora();
    const observacao = payload.observacao?.trim() || undefined;
    const pagamentoId = gerarId("pag");
    // Correção D2 — distribuído entre as parcelas com saldo (vencimento mais antigo primeiro).
    distribuirRecebimento(venda, arredondar(valor), { pagamentoId, data: dataHora, forma });
    venda.pagamentos.push({
      id: pagamentoId,
      forma,
      valor: arredondar(valor),
      dataPagamento: dataHora,
      parcelas,
      ...(observacao ? { observacao } : {}),
      ...(adquirenteId ? { adquirenteId } : {}),
      ...(tarifaAplicada ? { tarifaAplicada } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    venda.valorPago = arredondar(
      venda.pagamentos.reduce((total, pagamento) => total + pagamento.valor, 0),
    );
    venda.valorPendente = arredondar(Math.max(0, venda.valorFinal - venda.valorPago));
    if (venda.valorPendente === 0) venda.status = "concluida";
    recalcularParcelas(venda);
    venda.historico.push({
      id: gerarId("ev"),
      dataHora,
      tipo: "pagamento",
      descricao: `Recebimento posterior de ${arredondar(valor).toFixed(2)} em ${ROTULO_FORMA[forma]}`,
      autor: "Backoffice",
    });

    registrarRecebimentoPosterior(venda, arredondar(valor), forma, dataHora);

    sincronizarResumo(venda);
    return { data: clonar(venda) };
  });

  /**
   * Cancelamento/devolução — único caminho de correção de uma venda finalizada.
   * `integral` cancela a venda inteira; `parcial` devolve apenas os itens
   * informados e mantém a venda ativa.
   *
   * Item 4 — o mock NÃO simula a política de estorno do backend (`estornos[]`/`rateioRegistrado`: rateio por
   * pagamento, acréscimo devolvido, tarifa não recuperada). O evento gravado aqui tem a forma de um evento sem rateio:
   * o detalhe da venda não mostra o bloco de estornos e o relatório de tarifas do mock conta o acréscimo como retido.
   * Mock só de desenvolvimento (bloqueado em produção); a política real é validada nos testes do backend e na UI de
   * integração com respostas no formato do backend.
   */
  registerMock("POST", "/vendas/:id/cancelamento", (ctx) =>
    comFalhaSimuladaDeCancelamento(() => cancelarNoMock(ctx)),
  );

  function cancelarNoMock({ params, body }: MockContext) {
    const venda = encontrar(params["id"]!);
    const payload = (body ?? {}) as Partial<CancelamentoPayload>;

    // Checagem de idempotência ANTES do status: um cancelamento PARCIAL bem
    // sucedido não muda o status da venda, então o retry precisa ser
    // reconhecido mesmo com a venda continuando ativa.
    const idempotencyKey = payload.idempotencyKey?.trim() || undefined;
    const tipoSolicitado = payload.tipo === "parcial" ? "parcial" : "integral";
    const eventoExistente = idempotencyKey
      ? venda.cancelamentos.find((evento) => evento.idempotencyKey === idempotencyKey)
      : undefined;
    if (eventoExistente) {
      const itensSolicitados = (payload.itens ?? [])
        .map((item) => item.itemId)
        .sort()
        .join(",");
      const itensRegistrados = eventoExistente.itens
        .map((item) => item.itemId)
        .sort()
        .join(",");
      const mesmaOperacao =
        eventoExistente.tipo === tipoSolicitado &&
        (tipoSolicitado === "integral" || itensSolicitados === itensRegistrados);
      if (!mesmaOperacao)
        throw ApiError.conflict(
          "Esta idempotencyKey já foi usada para um cancelamento diferente. Gere uma nova chave para esta operação.",
        );
      return { data: clonar(venda) };
    }

    if (venda.status === "cancelada") throw ApiError.validation("Esta venda já está cancelada.");

    const motivo = (payload.motivo ?? "").trim();
    if (!motivo)
      throw ApiError.validation("Dados inválidos.", [
        { field: "motivo", message: "Informe o motivo do cancelamento." },
      ]);

    const tipo = tipoSolicitado;
    const devolvidos: ItemDevolvido[] = [];

    if (tipo === "integral") {
      venda.itens.forEach((item) => {
        const restante = item.quantidade - item.quantidadeDevolvida;
        if (restante <= 0) return;
        devolverAoEstoque(item.produtoId, item.varianteId, item.tamanho, restante);
        item.quantidadeDevolvida = item.quantidade;
        devolvidos.push({
          itemId: item.id,
          codProduto: item.codProduto,
          nome: item.nome,
          quantidade: restante,
          valor: arredondar(item.precoPraticado * restante),
          // `devolverAoEstoque` acima já rodou de forma síncrona.
          restaurado: true,
        });
      });
    } else {
      const solicitados = payload.itens ?? [];
      if (!solicitados.length)
        throw ApiError.validation("Dados inválidos.", [
          { field: "itens", message: "Selecione ao menos um item para devolver." },
        ]);

      solicitados.forEach((solicitado) => {
        const item = venda.itens.find((registro) => registro.id === solicitado.itemId);
        if (!item) throw ApiError.notFound("Item da venda não encontrado.");
        const restante = item.quantidade - item.quantidadeDevolvida;
        const quantidade = Math.min(Math.max(0, Math.floor(solicitado.quantidade)), restante);
        if (quantidade <= 0) return;
        devolverAoEstoque(item.produtoId, item.varianteId, item.tamanho, quantidade);
        item.quantidadeDevolvida += quantidade;
        devolvidos.push({
          itemId: item.id,
          codProduto: item.codProduto,
          nome: item.nome,
          quantidade,
          valor: arredondar(item.precoPraticado * quantidade),
          // `devolverAoEstoque` acima já rodou de forma síncrona.
          restaurado: true,
        });
      });

      if (!devolvidos.length)
        throw ApiError.validation("Nenhuma quantidade disponível para devolução.");
    }

    const valorDevolvido = arredondar(devolvidos.reduce((total, item) => total + item.valor, 0));
    const dataHora = agora();

    venda.valorDevolvido = arredondar(venda.valorDevolvido + valorDevolvido);
    // Array append-only (Etapa 10.22 do backend): cada cancelamento/devolução
    // parcial é um evento novo, nunca sobrescreve o(s) anterior(es).
    venda.cancelamentos.push({
      id: gerarId("cnc"),
      tipo,
      motivo,
      dataHora,
      autor: "Backoffice",
      valorDevolvido,
      itens: devolvidos,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      // Fase 22.8.9.6 — mesmo contrato do backend desde a Fase 22.6.3: o mock conclui todos os efeitos na mesma
      // chamada; sem chave, o backend não afirma conclusão.
      efeitosPosteriores: idempotencyKey ? "concluidos" : "nao_rastreados",
    });
    venda.historico.push({
      id: gerarId("ev"),
      dataHora,
      tipo: tipo === "integral" ? "cancelamento" : "devolucao",
      descricao:
        tipo === "integral"
          ? `Venda cancelada integralmente · ${motivo}`
          : `Devolução parcial de ${devolvidos.length} item(ns) · ${motivo}`,
      autor: "Backoffice",
    });

    if (tipo === "integral") {
      venda.status = "cancelada";
      venda.valorPendente = 0;
    } else {
      const todosDevolvidos = venda.itens.every(
        (item) => item.quantidadeDevolvida >= item.quantidade,
      );
      if (todosDevolvidos) {
        venda.status = "cancelada";
        venda.valorPendente = 0;
      }
    }

    // Valor devolvido sai do caixa aberto, limitado ao que foi recebido.
    registrarDevolucao(venda, tipo, valorDevolvido, motivo);

    sincronizarResumo(venda);
    return { data: clonar(venda) };
  }
}

/**
 * Fase 22.8.9.6 — simulação de falhas do POST de cancelamento/devolução, SÓ na Mock API (desenvolvimento e ambiente
 * isolado; o build de produção recusa a Mock API). Vale para UMA requisição e é consumida ao ser usada:
 *   `localStorage["mariela.mock.proximoCancelamento"]` =
 *     - `falha-503`             — nada é registrado; responde 503 (resultado incerto, como um gateway);
 *     - `registrar-e-falha-503` — registra o evento e responde 503 (o histórico confirma depois);
 *     - `travar`                — nada é registrado; a requisição nunca responde;
 *     - `registrar-e-travar`    — registra o evento; a requisição nunca responde.
 * Qualquer outro valor é ignorado (e removido).
 */
export const CHAVE_PROXIMO_CANCELAMENTO = "mariela.mock.proximoCancelamento";

function lerFalhaSimulada(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const valor = window.localStorage.getItem(CHAVE_PROXIMO_CANCELAMENTO);
    if (valor !== null) window.localStorage.removeItem(CHAVE_PROXIMO_CANCELAMENTO);
    return valor;
  } catch {
    return null;
  }
}

const erro503 = () =>
  new ApiError({
    statusCode: 503,
    code: "HTTP_ERROR",
    message: "Serviço temporariamente indisponível (simulado).",
  });
const nuncaResponde = () => new Promise<never>(() => undefined);

async function comFalhaSimuladaDeCancelamento<T>(executar: () => T): Promise<T> {
  const falha = lerFalhaSimulada();
  if (falha === "falha-503") throw erro503();
  if (falha === "travar") return nuncaResponde();
  const resultado = executar();
  if (falha === "registrar-e-falha-503") throw erro503();
  if (falha === "registrar-e-travar") return nuncaResponde();
  return resultado;
}
