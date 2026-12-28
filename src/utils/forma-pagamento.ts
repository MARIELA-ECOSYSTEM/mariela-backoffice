import type { Adquirente, Bandeira, ModalidadeTarifa } from "@/types/adquirente";
import { BANDEIRAS } from "@/utils/tarifas";

/**
 * Fase 5.3 — formas de pagamento do Backoffice: os cinco códigos FECHADOS do backend (Fase 5.1,
 * `mariela-backend/src/modules/vendas/formas-pagamento.ts`). Não existe cadastro de formas: a lista é fixa, os contratos
 * usam sempre o código e as telas mostram o rótulo. Nada aqui deduz a forma por texto, nome ou modalidade.
 */
export const FORMAS_PAGAMENTO = [
  "DINHEIRO",
  "PIX",
  "CARTAO_DE_DEBITO",
  "CARTAO_DE_CREDITO",
  "FIADO",
] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];

/**
 * Formas aceitas FORA da venda — recebimento posterior, baixa de parcela e movimentação de caixa. FIADO não entra: ele
 * é o saldo a receber da venda, nunca dinheiro recebido.
 */
export const FORMAS_RECEBIMENTO = [
  "DINHEIRO",
  "PIX",
  "CARTAO_DE_DEBITO",
  "CARTAO_DE_CREDITO",
] as const;
export type FormaRecebimento = (typeof FORMAS_RECEBIMENTO)[number];

/** Forma padrão das operações de caixa. */
export const FORMA_PADRAO_CAIXA: FormaRecebimento = "DINHEIRO";

export const ROTULO_FORMA: Record<FormaPagamento, string> = {
  DINHEIRO: "Dinheiro",
  PIX: "PIX",
  CARTAO_DE_DEBITO: "Cartão de débito",
  CARTAO_DE_CREDITO: "Cartão de crédito",
  FIADO: "Fiado",
};

/** Modalidade da tabela de tarifas da adquirente usada por cada cartão. */
const MODALIDADE_DO_CARTAO: Partial<Record<FormaPagamento, ModalidadeTarifa>> = {
  CARTAO_DE_DEBITO: "debito",
  CARTAO_DE_CREDITO: "credito",
};

export function ehFormaPagamento(valor: unknown): valor is FormaPagamento {
  return typeof valor === "string" && (FORMAS_PAGAMENTO as readonly string[]).includes(valor);
}

export function ehFormaRecebimento(valor: unknown): valor is FormaRecebimento {
  return typeof valor === "string" && (FORMAS_RECEBIMENTO as readonly string[]).includes(valor);
}

/** Só os cartões exigem adquirente (com tarifa configurada). DINHEIRO e FIADO nunca a aceitam. */
export function exigeAdquirente(forma: FormaPagamento): boolean {
  return forma === "CARTAO_DE_DEBITO" || forma === "CARTAO_DE_CREDITO";
}

/** Item 4 — o PIX também identifica a adquirente que o recebeu (para a tarifa PIX dela). */
export function aceitaAdquirente(forma: FormaPagamento): boolean {
  return exigeAdquirente(forma) || forma === "PIX";
}

/** Item 4 — crédito acima de 3x: o cliente paga o acréscimo (gross-up do backend), que precisa ser confirmado. */
export function temRepasseAoCliente(forma: FormaPagamento | "", parcelas: number | null): boolean {
  return forma === "CARTAO_DE_CREDITO" && parcelas !== null && parcelas > 3;
}

/**
 * Rótulo para exibição de uma forma devolvida pela API. O backend sempre devolve o código; um valor que não seja um
 * dos cinco códigos aparece como veio (sem tentar reconhecê-lo).
 */
export function rotuloForma(forma: string | null | undefined): string {
  if (!forma) return "—";
  return ehFormaPagamento(forma) ? ROTULO_FORMA[forma] : forma;
}

/** Uma opção de adquirente para um cartão: o nome e as parcelas que a tabela de tarifas dela permite. */
export interface OpcaoAdquirente {
  id: string;
  nome: string;
  /** Parcelas configuradas, em ordem crescente (débito: sempre [1]). */
  parcelas: number[];
  /** Item 4 — bandeiras aceitas em cada quantidade de parcelas (todas, quando há tarifa padrão). */
  bandeiras: Record<number, Bandeira[]>;
}

/**
 * Adquirentes que podem receber um pagamento no cartão: ativas, não excluídas e com tarifa para a modalidade do cartão
 * (sem a tarifa o backend recusa o pagamento). Ordem por nome.
 */
export function adquirentesParaCartao(
  adquirentes: readonly Adquirente[],
  forma: FormaPagamento,
): OpcaoAdquirente[] {
  const modalidade = MODALIDADE_DO_CARTAO[forma];
  if (!modalidade) return [];
  return adquirentes
    .filter((adquirente) => adquirente.ativo && !adquirente.excluidoEm)
    .map((adquirente) => {
      const linhas = adquirente.tabelaTarifas.filter(
        (tarifa) =>
          tarifa.modalidade === modalidade && (modalidade === "credito" || tarifa.parcelas === 1),
      );
      const parcelas = [...new Set(linhas.map((tarifa) => tarifa.parcelas))].sort((a, b) => a - b);
      const bandeiras: Record<number, Bandeira[]> = {};
      for (const n of parcelas) {
        const daParcela = linhas.filter((tarifa) => tarifa.parcelas === n);
        bandeiras[n] = daParcela.some((tarifa) => !tarifa.bandeira)
          ? [...BANDEIRAS]
          : BANDEIRAS.filter((b) => daParcela.some((tarifa) => tarifa.bandeira === b));
      }
      return { id: adquirente.id, nome: adquirente.nome, parcelas, bandeiras };
    })
    .filter((opcao) => opcao.parcelas.length > 0)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Item 4 — adquirentes que recebem PIX: todas as ativas (a tarifa PIX, se houver, é da loja). */
export function adquirentesParaPix(
  adquirentes: readonly Adquirente[],
): { id: string; nome: string }[] {
  return adquirentes
    .filter((adquirente) => adquirente.ativo && !adquirente.excluidoEm)
    .map((adquirente) => ({ id: adquirente.id, nome: adquirente.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** O que o operador escolhe ao receber: a forma e, só nos cartões, a adquirente e as parcelas. */
export interface EscolhaFormaRecebimento {
  forma: FormaRecebimento | "";
  adquirenteId: string;
  parcelas: number | null;
  /** Item 4 — só nos cartões. */
  bandeira?: Bandeira | "";
}

/** Motivo pelo qual a escolha ainda não pode ser enviada (`null` = completa). */
export function pendenciaDaEscolha(
  escolha: EscolhaFormaRecebimento,
  opcoes: readonly OpcaoAdquirente[],
): string | null {
  if (!ehFormaRecebimento(escolha.forma)) return "Escolha a forma de pagamento.";
  if (escolha.forma === "PIX") {
    // Item 4 — a adquirente do PIX é OPCIONAL: sem ela, o PIX é isento (ex.: PIX direto na conta da loja). Só uma
    // adquirente que não está mais disponível impede seguir.
    if (escolha.adquirenteId && !opcoes.some((opcao) => opcao.id === escolha.adquirenteId))
      return "A adquirente escolhida no PIX não está mais disponível.";
    return null;
  }
  if (!exigeAdquirente(escolha.forma)) return null;
  const adquirente = opcoes.find((opcao) => opcao.id === escolha.adquirenteId);
  if (!adquirente) return "Escolha a adquirente do cartão.";
  if (
    escolha.forma === "CARTAO_DE_CREDITO" &&
    (escolha.parcelas === null || !adquirente.parcelas.includes(escolha.parcelas))
  )
    return "Escolha o número de parcelas do cartão.";
  const parcelas = escolha.forma === "CARTAO_DE_DEBITO" ? 1 : escolha.parcelas!;
  if (!escolha.bandeira || !(adquirente.bandeiras?.[parcelas] ?? []).includes(escolha.bandeira))
    return "Escolha a bandeira do cartão.";
  return null;
}

/**
 * Campos de forma do payload (recebimento e baixa usam os mesmos): o código e, só nos cartões, a adquirente e as
 * parcelas (débito: sempre 1). Nunca envia `modalidade` — o backend a deriva da forma.
 */
export function camposDaForma(escolha: EscolhaFormaRecebimento & { forma: FormaRecebimento }): {
  adquirenteId?: string;
  parcelas?: number;
  bandeira?: Bandeira;
} {
  if (escolha.forma === "PIX")
    return escolha.adquirenteId ? { adquirenteId: escolha.adquirenteId } : {};
  if (!exigeAdquirente(escolha.forma)) return {};
  return {
    adquirenteId: escolha.adquirenteId,
    parcelas: escolha.forma === "CARTAO_DE_DEBITO" ? 1 : (escolha.parcelas ?? 1),
    ...(escolha.bandeira ? { bandeira: escolha.bandeira } : {}),
  };
}
