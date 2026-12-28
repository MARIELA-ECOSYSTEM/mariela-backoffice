import type {
  Adquirente,
  Bandeira,
  ModalidadeTarifa,
  TarifaConfigPayload,
  TarifaPixPayload,
  TipoTarifaPix,
} from "@/types/adquirente";

/**
 * Item 4 — regras de TELA das tarifas (o cálculo oficial é sempre do backend; nada aqui calcula tarifa de venda).
 * Espelha as constantes de `mariela-backend/src/modules/adquirentes/adquirentes.constants.ts`.
 */

export const BANDEIRAS: readonly Bandeira[] = [
  "VISA",
  "MASTERCARD",
  "ELO",
  "HIPERCARD",
  "AMERICAN_EXPRESS",
];

export const ROTULO_BANDEIRA: Record<Bandeira, string> = {
  VISA: "Visa",
  MASTERCARD: "Mastercard",
  ELO: "Elo",
  HIPERCARD: "Hipercard",
  AMERICAN_EXPRESS: "American Express",
};

export const TIPOS_TARIFA_PIX: readonly TipoTarifaPix[] = ["ISENTO", "PERCENTUAL", "FIXO"];
export const ROTULO_TIPO_PIX: Record<TipoTarifaPix, string> = {
  ISENTO: "Isento",
  PERCENTUAL: "Percentual",
  FIXO: "Valor fixo",
};

/** Crédito: 1x (à vista) a 12x. Débito: só 1x. */
export const PARCELAS_CREDITO = Array.from({ length: 12 }, (_, i) => i + 1);
/** Até 3x a loja absorve a tarifa; de 4x a 12x o cliente paga o acréscimo (gross-up, calculado pelo backend). */
export const PARCELAS_MAXIMAS_SEM_REPASSE = 3;

/** Teto do percentual (0 a 100%). */
export const PERCENTUAL_MAXIMO = 100;

/** Linha da grade: a tarifa padrão da modalidade/parcelas ou a específica de uma bandeira. */
export type LinhaGrade = Bandeira | "PADRAO";
export const LINHAS_GRADE: readonly LinhaGrade[] = ["PADRAO", ...BANDEIRAS];

export function rotuloLinha(linha: LinhaGrade): string {
  return linha === "PADRAO" ? "Padrão (todas as bandeiras)" : ROTULO_BANDEIRA[linha];
}

/** Chave de uma célula da grade: `modalidade|linha|parcelas`. */
export function chaveCelula(
  modalidade: ModalidadeTarifa,
  linha: LinhaGrade,
  parcelas: number,
): string {
  return `${modalidade}|${linha}|${parcelas}`;
}

/** Valores digitados na grade (texto, vírgula ou ponto). Célula vazia = não configurada. */
export type CelulasTarifa = Record<string, string>;

function paraTexto(percentual: number): string {
  return String(percentual).replace(".", ",");
}

/** Tabela gravada → células da grade. */
export function celulasDaTabela(
  tabela: readonly Pick<
    TarifaConfigPayload,
    "modalidade" | "bandeira" | "parcelas" | "percentual"
  >[],
): CelulasTarifa {
  const celulas: CelulasTarifa = {};
  for (const tarifa of tabela) {
    celulas[chaveCelula(tarifa.modalidade, tarifa.bandeira ?? "PADRAO", tarifa.parcelas)] =
      paraTexto(tarifa.percentual);
  }
  return celulas;
}

/** Texto da célula → número (`null` = vazio; `NaN` = inválido). */
export function lerPercentual(texto: string | undefined): number | null {
  const limpo = (texto ?? "").trim().replace(",", ".");
  if (!limpo) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return Number.NaN;
  return Number(limpo);
}

/** Mensagem de erro de uma célula (`null` = válida ou vazia). Mesmas regras do backend: 0 a 100, até 2 casas. */
export function erroDaCelula(texto: string | undefined): string | null {
  const valor = lerPercentual(texto);
  if (valor === null) return null;
  if (Number.isNaN(valor)) return "Use um número com até 2 casas (ex.: 3,49).";
  if (valor > 100) return "Máximo de 100%.";
  return null;
}

/** Só as células válidas e preenchidas, nas combinações permitidas (débito 1x; crédito 1x–12x). */
export function tabelaDasCelulas(celulas: CelulasTarifa): TarifaConfigPayload[] {
  const tabela: TarifaConfigPayload[] = [];
  const combinacoes: [ModalidadeTarifa, number[]][] = [
    ["debito", [1]],
    ["credito", PARCELAS_CREDITO],
  ];
  for (const [modalidade, parcelasPermitidas] of combinacoes) {
    for (const linha of LINHAS_GRADE) {
      for (const parcelas of parcelasPermitidas) {
        const valor = lerPercentual(celulas[chaveCelula(modalidade, linha, parcelas)]);
        if (valor === null || Number.isNaN(valor) || valor > 100) continue;
        tabela.push({
          modalidade,
          bandeira: linha === "PADRAO" ? null : linha,
          parcelas,
          percentual: valor,
        });
      }
    }
  }
  return tabela;
}

/** Percentual efetivo de uma bandeira numa combinação: o específico, senão o padrão herdado (`null` = não aceita). */
export function percentualEfetivo(
  celulas: CelulasTarifa,
  modalidade: ModalidadeTarifa,
  linha: LinhaGrade,
  parcelas: number,
): { percentual: number; herdado: boolean } | null {
  const proprio = lerPercentual(celulas[chaveCelula(modalidade, linha, parcelas)]);
  if (proprio !== null && !Number.isNaN(proprio)) return { percentual: proprio, herdado: false };
  if (linha === "PADRAO") return null;
  const padrao = lerPercentual(celulas[chaveCelula(modalidade, "PADRAO", parcelas)]);
  return padrao !== null && !Number.isNaN(padrao) ? { percentual: padrao, herdado: true } : null;
}

/** Copia as tarifas de uma linha para outra (na modalidade indicada), substituindo o que havia na de destino. */
export function copiarLinha(
  celulas: CelulasTarifa,
  modalidade: ModalidadeTarifa,
  origem: LinhaGrade,
  destino: LinhaGrade,
): CelulasTarifa {
  const novas = { ...celulas };
  const parcelas = modalidade === "debito" ? [1] : PARCELAS_CREDITO;
  for (const n of parcelas) {
    const valor = celulas[chaveCelula(modalidade, origem, n)];
    if (valor && valor.trim()) novas[chaveCelula(modalidade, destino, n)] = valor;
    else delete novas[chaveCelula(modalidade, destino, n)];
  }
  return novas;
}

/** Esvazia uma linha da grade na modalidade indicada. */
export function limparLinha(
  celulas: CelulasTarifa,
  modalidade: ModalidadeTarifa,
  linha: LinhaGrade,
): CelulasTarifa {
  const novas = { ...celulas };
  for (const n of modalidade === "debito" ? [1] : PARCELAS_CREDITO)
    delete novas[chaveCelula(modalidade, linha, n)];
  return novas;
}

/** Valores do formulário PIX (texto) — só o campo do tipo escolhido vai para o payload. */
export interface PixFormulario {
  tipo: TipoTarifaPix;
  percentual: string;
  valorFixo: string;
}

export function pixDoFormulario(pix: PixFormulario): TarifaPixPayload {
  if (pix.tipo === "PERCENTUAL")
    return { tipo: "PERCENTUAL", percentual: Number(pix.percentual.trim().replace(",", ".")) };
  if (pix.tipo === "FIXO")
    return { tipo: "FIXO", valorFixo: Number(pix.valorFixo.trim().replace(",", ".")) };
  return { tipo: "ISENTO" };
}

export function pixParaFormulario(pix: Adquirente["pix"] | undefined | null): PixFormulario {
  return {
    tipo: pix?.tipo ?? "ISENTO",
    percentual:
      pix?.percentual !== null && pix?.percentual !== undefined ? paraTexto(pix.percentual) : "",
    valorFixo:
      pix?.valorFixo !== null && pix?.valorFixo !== undefined ? paraTexto(pix.valorFixo) : "",
  };
}

/** Resumo curto da configuração para a listagem. */
export function resumoTarifas(adquirente: Pick<Adquirente, "tabelaTarifas" | "pix">): {
  debito: string | null;
  credito: string | null;
  pix: string;
} {
  const debito = adquirente.tabelaTarifas.filter((t) => t.modalidade === "debito");
  const credito = adquirente.tabelaTarifas.filter((t) => t.modalidade === "credito");
  const bandeirasEspecificas = (linhas: typeof debito) =>
    new Set(linhas.filter((t) => t.bandeira).map((t) => t.bandeira)).size;
  const temPadrao = (linhas: typeof debito) => linhas.some((t) => !t.bandeira);
  const descrever = (linhas: typeof debito) =>
    [
      temPadrao(linhas) ? "padrão" : null,
      bandeirasEspecificas(linhas) > 0 ? `${bandeirasEspecificas(linhas)} bandeira(s)` : null,
    ]
      .filter(Boolean)
      .join(" + ");
  const parcelasCredito = [...new Set(credito.map((t) => t.parcelas))].sort((a, b) => a - b);
  const pix = adquirente.pix;
  return {
    debito: debito.length ? `Débito: ${descrever(debito)}` : null,
    credito: credito.length
      ? `Crédito ${parcelasCredito[0]}x–${parcelasCredito[parcelasCredito.length - 1]}x: ${descrever(credito)}`
      : null,
    pix:
      !pix || pix.tipo === "ISENTO"
        ? "PIX: isento"
        : pix.tipo === "PERCENTUAL"
          ? `PIX: ${paraTexto(pix.percentual ?? 0)}%`
          : `PIX: R$ ${(pix.valorFixo ?? 0).toFixed(2).replace(".", ",")} por transação`,
  };
}

export const ROTULO_RESPONSAVEL = {
  LOJA: "Absorvida pela loja",
  CLIENTE: "Repassada ao cliente",
} as const;

export const ROTULO_ORIGEM = {
  ESPECIFICA: "Tarifa específica da bandeira",
  PADRAO: "Tarifa padrão",
  PIX: "Tarifa PIX",
  SEM_ADQUIRENTE: "PIX sem adquirente (isento)",
} as const;

/**
 * Complemento do rótulo de um pagamento no detalhe da venda, a partir do snapshot: " · <adquirente>[ · Nx]". PIX sem
 * adquirente tem snapshot com `adquirenteNome: null` → " · Sem adquirente" (nunca "null" nem adquirente inventada).
 * Sem snapshot (dinheiro, fiado): vazio.
 */
export function complementoAdquirenteDoPagamento(pagamento: {
  tarifaAplicada?: { adquirenteNome: string | null } | null | undefined;
  parcelas: number;
}): string {
  if (!pagamento.tarifaAplicada) return "";
  const adquirente = pagamento.tarifaAplicada.adquirenteNome ?? "Sem adquirente";
  return ` · ${adquirente}${pagamento.parcelas > 1 ? ` · ${pagamento.parcelas}x` : ""}`;
}
