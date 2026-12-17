/**
 * Contratos do módulo VENDAS do MARIELA BACKOFFICE.
 *
 * As REGRAS de venda pertencem ao MARIELA PDV: aqui o Backoffice apenas
 * CONSULTA e ADMINISTRA (baixa de parcela e cancelamento/devolução).
 * Toda venda finalizada é IMUTÁVEL — nenhuma edição de itens/valores existe.
 *
 * Estes tipos espelham o contrato previsto para a API NestJS:
 *   GET    /vendas                      → sem parâmetros: ApiResponse<VendaResumo[]>
 *                                          com parâmetros: PaginatedResponse<VendaResumo> (facetada, desde a Etapa 18.25)
 *   GET    /vendas/estatisticas         → ApiResponse<VendasEstatisticas>
 *   GET    /vendas/:id                  → ApiResponse<VendaDetalhe>
 *   POST   /vendas/:id/parcelas/:pid/baixa
 *   POST   /vendas/:id/recebimentos     (Etapa 18.29 — recebimento posterior)
 *   POST   /vendas/:id/cancelamento
 */
import type { ModalidadeTarifa } from "./adquirente";
import type { FormaPagamento, FormaRecebimento } from "@/utils/forma-pagamento";

/**
 * EM_PAGAMENTO → estoque já baixado no PDV, valor pendente > 0.
 * CONCLUIDA    → valor pendente = 0.
 * CANCELADA    → venda cancelada integralmente (com devolução ao estoque).
 */
export type StatusVenda = "em_pagamento" | "concluida" | "cancelada";

export const LABEL_STATUS_VENDA: Record<StatusVenda, string> = {
  em_pagamento: "Em pagamento",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

export const STATUS_VENDA: StatusVenda[] = ["em_pagamento", "concluida", "cancelada"];

/** Linha da listagem — já traz os números calculados pela API. */
export interface VendaResumo {
  id: string;
  /** Código da venda gerado pela API (`VENDA-2026-08-23-0001`). */
  codigo: string;
  /** Número sequencial exibido ao operador (ex.: "000123"). */
  numero: string;
  /** Data/hora da venda em ISO. */
  dataVenda: string;
  clienteId: string | null;
  clienteNome: string;
  vendedorId: string | null;
  vendedorNome: string;
  /** Caixa/turno em que a venda foi registrada no PDV. */
  caixaId: string | null;
  caixaCodigo: string | null;
  totalItens: number;
  /** Σ preço de tabela × quantidade (antes de promoções e descontos). */
  valorBruto: number;
  /** Desconto originado de promoção do produto. */
  descontoPromocional: number;
  /** Desconto concedido na venda pelo operador. */
  descontoVenda: number;
  descontoTotal: number;
  /** Valor efetivamente cobrado (bruto − descontos). */
  valorFinal: number;
  valorPago: number;
  valorPendente: number;
  /** Valor já devolvido por devolução parcial/integral. */
  valorDevolvido: number;
  temPromocao: boolean;
  temDesconto: boolean;
  /**
   * Fase 5.3 — forma PRINCIPAL da venda, sempre um código (`utils/forma-pagamento.ts`): a primeira forma recebida;
   * FIADO só quando a venda é inteiramente fiada. Exibir com `rotuloForma`.
   */
  formaPagamento: FormaPagamento;
  /**
   * Fase 8.3 (F-09/F-12) — o `GET /vendas` devolve o documento completo da venda: TODAS as linhas de pagamento (na venda
   * e depois) e as parcelas do FIADO. As telas derivam formas e parcelas daqui (`utils/formas-venda.ts`). Opcionais: a
   * forma principal continua sendo o único dado garantido em qualquer resposta. `totalParcelas`/`parcelasPagas` não são
   * mais lidos (o contrato de novas vendas não os usa).
   */
  pagamentos?: PagamentoVenda[];
  parcelas?: ParcelaVenda[];
  status: StatusVenda;
}

/**
 * Fase 7.1 — cópia reduzida (WebP, até 640×640) da foto da variante vendida, preservada com a venda no R2
 * (`sales-snapshots/`), independente da galeria. `url`/dimensões só existem com `estado: "gerada"` (o arquivo existe).
 * `pendente`: a cópia ainda está sendo gerada (ou aguarda retentativa); `falhou`: definitivo — a tela usa o fallback.
 */
export interface FotoSnapshotItem {
  estado: "pendente" | "gerada" | "falhou";
  origemMidiaId: string | null;
  url: string | null;
  largura: number | null;
  altura: number | null;
  tamanho: number | null;
  contentType: string | null;
  tentativas: number;
  ultimoErro: string | null;
  geradaEm: string | null;
  atualizadoEm: string;
}

/** Item da venda — SNAPSHOT histórico: preços da época, nunca recalculados. */
export interface ItemVenda {
  id: string;
  produtoId: string;
  codProduto: string;
  nome: string;
  categoria: string;
  varianteId: string | null;
  codVariante: string | null;
  cor: string | null;
  tamanho: string | null;
  /** URL da foto da GALERIA no momento da venda (Fase 7) — pode deixar de existir se a foto for excluída. */
  foto: string | null;
  /**
   * Fase 7.1 — cópia preservada da foto vendida. `null`/ausente: item sem foto ou venda anterior à Fase 7.1.
   * Opcional só por compatibilidade com respostas antigas em cache; o backend sempre envia (padrão `null`).
   */
  fotoSnapshot?: FotoSnapshotItem | null;
  quantidade: number;
  /** Preço de tabela vigente no momento da venda. */
  precoOriginal: number;
  /** Preço efetivamente praticado (promoção da época já aplicada). */
  precoPraticado: number;
  emPromocao: boolean;
  /** Valor monetário efetivamente descontado nesta linha (já ×quantidade). `0` quando não houve desconto de item. */
  descontoItem: number;
  subtotal: number;
  /** Quantidade já devolvida deste item. */
  quantidadeDevolvida: number;
}

/** Snapshot da tarifa de adquirente aplicada a um pagamento no débito/crédito — nunca recalculado depois. */
export interface TarifaAplicada {
  adquirenteId: string;
  adquirenteNome: string;
  modalidade: ModalidadeTarifa;
  parcelas: number;
  percentual: number;
  valorBruto: number;
  valorTarifa: number;
  valorLiquido: number;
}

/**
 * Um pagamento RECEBIDO (na venda, num recebimento posterior ou numa baixa). Fase 5.3: `forma` é sempre um dos códigos
 * recebíveis — o FIADO nunca vira pagamento: ele é o `valorPendente` e as `parcelas` da venda.
 */
export interface PagamentoVenda {
  id: string;
  forma: FormaRecebimento;
  valor: number;
  dataPagamento: string;
  /** Nº de parcelas do meio de pagamento (1 = à vista). */
  parcelas: number;
  observacao?: string;
  /** Só nos cartões. */
  adquirenteId?: string | null;
  /** Snapshot da tarifa — só existe nos cartões. */
  tarifaAplicada?: TarifaAplicada;
  /** Chave enviada pelo cliente ao registrar o recebimento (dedupe). */
  idempotencyKey?: string;
}

/**
 * Correção D2 — situação da parcela do FIADO, calculada pelo backend: `aberta` (nada recebido), `parcial` (parte
 * recebida), `quitada` (saldo zero) ou `cancelada` (venda cancelada com a parcela ainda em aberto).
 */
export type SituacaoParcela = "aberta" | "parcial" | "quitada" | "cancelada";

/** Correção D2 — uma aplicação de dinheiro na parcela (trilha de auditoria devolvida pelo backend). */
export interface RecebimentoParcela {
  /** `id` do pagamento da venda que originou a aplicação. */
  pagamentoId: string;
  valor: number;
  /** ISO. */
  data: string;
  forma: FormaRecebimento;
  /** `recebimento` posterior distribuído nas parcelas ou `baixa` desta parcela. */
  origem: "recebimento" | "baixa";
}

export interface ParcelaVenda {
  id: string;
  numero: number;
  total: number;
  /** Valor ORIGINAL da parcela. */
  valor: number;
  /** Vencimento em ISO. */
  vencimento: string;
  /** Data em que a parcela foi QUITADA; nulo enquanto houver saldo. */
  pagoEm: string | null;
  /** Forma do pagamento que quitou a parcela (código recebível); `null` enquanto houver saldo. */
  formaPagamento: FormaRecebimento | null;
  /** Correção D2 — quanto já foi aplicado à parcela (recebimentos distribuídos e baixa). */
  valorRecebido: number;
  /** Correção D2 — quanto ainda falta (valor − recebido; 0 quando quitada). */
  saldo: number;
  situacao: SituacaoParcela;
  /** Correção D2 — trilha de cada aplicação. */
  recebimentos: RecebimentoParcela[];
}

export type TipoEventoVenda =
  "criacao" | "pagamento" | "baixa_parcela" | "devolucao" | "cancelamento";

export interface EventoVenda {
  /**
   * Etapa 18.31 — o backend real (`GET /vendas/:id`) NUNCA envia `id` nos
   * itens de `historico`; o campo era assumido incorretamente como sempre
   * presente. Mantido opcional para refletir o contrato real — use uma
   * chave derivada (`dataHora`+`tipo`) ao renderizar lista, nunca `evento.id`.
   */
  id?: string;
  dataHora: string;
  tipo: TipoEventoVenda;
  descricao: string;
  autor: string;
}

export interface ItemDevolvido {
  itemId: string;
  codProduto: string;
  nome: string;
  quantidade: number;
  valor: number;
  /**
   * `true` quando o estoque desta linha já foi fisicamente devolvido. Pode vir AUSENTE em eventos antigos — ausência
   * nunca significa "devolvido" (Fase 60.4.3.4.18).
   */
  restaurado?: boolean;
  /** Fase 60.4.3.4.18 — estado da devolução de estoque desta linha (ausente em eventos antigos). */
  estadoRestauracao?: EstadoRestauracaoEstoque;
  tentativas?: number;
  proximaTentativaEm?: string | null;
}

/** Fase 60.4.3.4.18 — espelha `ESTADOS_RESTAURACAO` do mariela-backend. */
export type EstadoRestauracaoEstoque =
  "pendente" | "falha_recuperavel" | "requer_intervencao" | "concluida";

/**
 * Fase 60.4.3.4.18 — resumo da devolução de estoque da venda (`restauracaoEstoque`, campo derivado no backend):
 *   - `nao_aplicavel`: nenhum item devolvido;
 *   - `concluida`: todo o estoque devolvido;
 *   - `pendente`: devolução registrada, estoque ainda sendo devolvido (a API tenta de novo automaticamente);
 *   - `requer_intervencao`: as tentativas automáticas se esgotaram — precisa de um operador;
 *   - `indeterminado` (Fase 22.6.1, já existente no backend): ao menos uma linha histórica sem prova do estado do
 *     estoque — nada é devolvido automaticamente; nunca é sucesso.
 * Cobre a venda INTEIRA. O estado de UMA operação vem de `resumoRestauracaoDoEvento` (`utils/operacao-cancelamento`).
 */
export interface RestauracaoEstoqueResumo {
  status: "nao_aplicavel" | "concluida" | "pendente" | "requer_intervencao" | "indeterminado";
  totalItens: number;
  concluidos: number;
  pendentes: number;
  emFalhaRecuperavel: number;
  requerIntervencao: number;
  /** Fase 22.6.1 — opcional: ausente em versões da API anteriores ao estado `indeterminado`. */
  indeterminados?: number;
  proximaTentativaEm: string | null;
}

export interface CancelamentoVenda {
  id: string;
  tipo: "integral" | "parcial";
  motivo: string;
  dataHora: string;
  autor: string;
  valorDevolvido: number;
  itens: ItemDevolvido[];
  /**
   * idempotencyKey da requisição que gerou este cancelamento; `null` em eventos legados sem chave (o backend serializa
   * `null`). Fase 22.6.1 — é por ela, e só por ela, que o Backoffice reconcilia uma operação de resultado incerto.
   */
  idempotencyKey?: string | null;
  /**
   * Fase 22.6.3 — situação dos efeitos OBRIGATÓRIOS posteriores à gravação deste evento (caixa, agregados de
   * vendedor/cliente, auditoria), calculada pelo backend. A devolução de estoque NÃO entra (estado próprio por linha).
   *   - `pendentes`: o evento existe, mas o processamento não terminou — repetir a MESMA operação (mesma chave) conclui;
   *   - `concluidos`: todos os efeitos obrigatórios concluídos;
   *   - `nao_rastreados`: evento anterior ao acompanhamento (ou sem chave) — o backend não afirma conclusão.
   * Ausente = backend anterior à Fase 22.6.3: NUNCA tratar como concluído.
   */
  efeitosPosteriores?: SituacaoEfeitosPosteriores;
}

export type SituacaoEfeitosPosteriores = "pendentes" | "concluidos" | "nao_rastreados";

export interface VendaDetalhe extends VendaResumo {
  observacao: string;
  itens: ItemVenda[];
  pagamentos: PagamentoVenda[];
  parcelas: ParcelaVenda[];
  historico: EventoVenda[];
  /** Histórico de cancelamentos/devoluções (append-only; pode haver mais de um parcial). */
  cancelamentos: CancelamentoVenda[];
  /** Fase 60.4.3.4.18 — opcional: ausente em respostas de versões anteriores da API (e no mock). */
  restauracaoEstoque?: RestauracaoEstoqueResumo;
}

export interface VendasEstatisticas {
  totalVendas: number;
  faturamento: number;
  ticketMedio: number;
  itensVendidos: number;
  vendasEmPagamento: number;
  valorEmAberto: number;
  vendasCanceladas: number;
  valorCancelado: number;
  descontoConcedido: number;
}

/**
 * `POST /vendas/:id/parcelas/:parcelaId/baixa` — espelha `BaixarParcelaDto` (Fase 5.1). A forma é OBRIGATÓRIA (nunca
 * herdada da venda) e nunca FIADO; nos cartões, `adquirenteId` e `parcelas` (débito: 1). Não existe `modalidade`.
 */
export interface BaixaParcelaPayload {
  formaPagamento: FormaRecebimento;
  adquirenteId?: string;
  parcelas?: number;
  /**
   * Correção D2 — o SALDO da parcela exibido na tela (confirmação defensiva): o backend recusa se o saldo atual for
   * diferente, em vez de cobrar um valor que a operadora não viu.
   */
  valor?: number;
  /**
   * Uma por OPERAÇÃO (Fase 2, `utils/operacao-pendente.ts`), reusada em toda nova tentativa, para o backend deduplicar retries.
   * Obrigatória no backend real (`BaixarParcelaDto.idempotencyKey`, `@IsNotEmpty()`).
   */
  idempotencyKey: string;
}

/**
 * Recebimento posterior contra o saldo pendente de uma venda EM_PAGAMENTO —
 * espelha `RegistrarRecebimentoDto` do mariela-backend (`POST
 * /vendas/:id/recebimentos`). Independe de parcela: cobre tanto valor total
 * quanto parcial, e não exige que a venda tenha parcelas formais.
 */
export interface RegistrarRecebimentoPayload {
  /** Fase 5.1 — código recebível; nunca FIADO. Não existe `modalidade`: o backend a deriva da forma. */
  forma: FormaRecebimento;
  valor: number;
  /** Só nos cartões: crédito = parcelas configuradas na adquirente; débito = 1. */
  parcelas?: number;
  observacao?: string;
  /** Obrigatório nos cartões; proibido em DINHEIRO e PIX. */
  adquirenteId?: string;
  /**
   * Uma por OPERAÇÃO (Fase 2, `utils/operacao-pendente.ts`), reusada em toda nova tentativa, para o backend deduplicar retries.
   * Obrigatória no backend real (`RegistrarRecebimentoDto.idempotencyKey`, `@IsNotEmpty()`).
   */
  idempotencyKey: string;
}

export interface DevolucaoItemPayload {
  itemId: string;
  quantidade: number;
}

export interface CancelamentoPayload {
  tipo: "integral" | "parcial";
  motivo: string;
  /** Obrigatório na devolução parcial. */
  itens?: DevolucaoItemPayload[];
  /**
   * Fase 60.4.3.4.18 — gerada no cliente UMA vez por operação e REUSADA em toda nova tentativa da mesma operação
   * (anexada em `routes/_backoffice/vendas.$id.tsx`, `chaveDaOperacaoDeCancelamento` — Fase 22.5.1; mantida fixa
   * enquanto um timeout/falha de rede deixar o resultado incerto): é o que permite ao backend reconhecer a repetição
   * e concluir o que faltou, em vez de rejeitar com "venda já cancelada" ou registrar uma segunda devolução.
   */
  idempotencyKey?: string;
}
