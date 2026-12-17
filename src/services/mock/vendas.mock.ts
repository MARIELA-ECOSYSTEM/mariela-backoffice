import { registerMock, type MockContext } from "./mock-transport";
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
  ROTULO_FORMA,
  ehFormaRecebimento,
  exigeAdquirente,
  type FormaRecebimento,
} from "@/utils/forma-pagamento";
import {
  type BaixaParcelaPayload,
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
 * Fase 5.3 — espelho de `VendasService.validarPagamentoEstruturado` (backend, Fase 5.1): a forma é um código recebível
 * (FIADO recusado); DINHEIRO/PIX sem adquirente e em 1 parcela; cartões com adquirente ativa e tarifa para a modalidade e
 * as parcelas (débito: 1). Devolve o que o pagamento grava.
 */
function validarFormaRecebida(
  dados: {
    forma: unknown;
    adquirenteId?: string | undefined;
    parcelas?: number | undefined;
    valor: number;
  },
  campoForma: string,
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
  if (!exigeAdquirente(forma)) {
    if (dados.adquirenteId)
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
  const adquirente = db.adquirentes.find((item) => item.id === dados.adquirenteId);
  if (!adquirente) throw ApiError.notFound("Adquirente não encontrada.");
  if (!adquirente.ativo)
    throw ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: "A adquirente informada está inativa." },
    ]);
  const entradaTarifa = adquirente.tabelaTarifas.find(
    (tarifa) => tarifa.modalidade === modalidade && tarifa.parcelas === parcelas,
  );
  if (!entradaTarifa) {
    const rotulo = modalidade === "credito" ? `Crédito em ${parcelas}x` : "Pagamento no débito";
    throw ApiError.validation("Dados inválidos.", [
      { field: "pagamentos", message: `${rotulo} não está configurado para esta adquirente.` },
    ]);
  }
  const valorBruto = arredondar(dados.valor);
  const valorTarifa = arredondar((valorBruto * entradaTarifa.percentual) / 100);
  return {
    forma,
    parcelas,
    adquirenteId: adquirente.id,
    tarifaAplicada: {
      adquirenteId: adquirente.id,
      adquirenteNome: adquirente.nome,
      modalidade,
      parcelas,
      percentual: entradaTarifa.percentual,
      valorBruto,
      valorTarifa,
      valorLiquido: arredondar(valorBruto - valorTarifa),
    },
  };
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

export function registerVendasMocks(): void {
  /** Estatísticas precisam ser registradas ANTES de /vendas/:id. */
  registerMock("GET", "/vendas/estatisticas", () => ({ data: estatisticas(db.vendas) }));

  // Fase 8.3 (F-09/F-12) — como o backend (`GET /vendas` devolve o documento completo): cada venda da lista traz
  // as linhas de pagamento e as parcelas do FIADO, de onde as telas derivam formas e parcelas.
  registerMock("GET", "/vendas", () => ({
    data: clonar(
      db.vendas.map((resumo) => {
        const detalhe = db.vendasDetalhes.find((item) => item.id === resumo.id);
        return detalhe
          ? { ...resumo, pagamentos: detalhe.pagamentos, parcelas: detalhe.parcelas }
          : resumo;
      }),
    ),
    meta: { total: db.vendas.length },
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
