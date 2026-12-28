/**
 * Item 4 — espelho, SÓ para o modo de demonstração, do cálculo de tarifas do backend
 * (`mariela-backend/src/modules/adquirentes/tarifas/*`): centavos inteiros, meio para cima, tarifa específica da
 * bandeira → padrão → recusa, PIX isento/percentual/fixo e gross-up mínimo no crédito acima de 3x. Nunca usado contra
 * a API real (lá o backend é a autoridade).
 */
import { ApiError } from "@/types/api";
import type { Adquirente, Bandeira } from "@/types/adquirente";
import type { TarifaAplicada } from "@/types/venda";
import { BANDEIRAS } from "@/utils/tarifas";

const dividirMeioParaCima = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d));
const tarifaPercentual = (baseC: number, pb: number) =>
  baseC <= 0 || pb <= 0 ? 0 : dividirMeioParaCima(baseC * pb, 10000);

function totalComRepasse(originalC: number, pb: number): number {
  if (pb <= 0) return originalC;
  if (pb >= 10000)
    throw ApiError.validation("Dados inválidos.", [
      {
        field: "pagamentos",
        message:
          "Uma tarifa de 100% não permite repassar o custo ao cliente: nenhum acréscimo cobre a tarifa.",
      },
    ]);
  const liquido = (x: number) => x - tarifaPercentual(x, pb);
  let baixo = originalC;
  let alto = Math.ceil(((2 * originalC + 1) * 10000) / (2 * (10000 - pb)));
  while (baixo < alto) {
    const meio = Math.floor((baixo + alto) / 2);
    if (liquido(meio) >= originalC) alto = meio;
    else baixo = meio + 1;
  }
  return baixo;
}

const invalido = (message: string) =>
  ApiError.validation("Dados inválidos.", [{ field: "pagamentos", message }]);

export function calcularTarifaMock(
  adquirente: Adquirente,
  modalidade: "debito" | "credito" | "pix",
  bandeira: string | null | undefined,
  parcelas: number,
  valor: number,
): TarifaAplicada {
  const originalC = Math.round(valor * 100);
  const base = {
    adquirenteId: adquirente.id,
    adquirenteNome: adquirente.nome,
    parcelas,
    versaoTabela: adquirente.versaoTabela ?? 1,
    valorOriginal: originalC / 100,
  };
  if (modalidade === "pix") {
    if (bandeira) throw invalido("Bandeira não se aplica ao PIX.");
    const tipo = adquirente.pix?.tipo ?? "ISENTO";
    const tarifaC =
      tipo === "PERCENTUAL"
        ? tarifaPercentual(originalC, Math.round((adquirente.pix.percentual ?? 0) * 100))
        : tipo === "FIXO"
          ? Math.min(Math.round((adquirente.pix.valorFixo ?? 0) * 100), originalC)
          : 0;
    return {
      ...base,
      modalidade,
      bandeira: null,
      origemConfiguracao: "PIX",
      tipoTarifa: tipo,
      percentual: tipo === "PERCENTUAL" ? adquirente.pix.percentual : null,
      valorFixo: tipo === "FIXO" ? adquirente.pix.valorFixo : null,
      acrescimo: 0,
      valorCobrado: originalC / 100,
      valorBruto: originalC / 100,
      valorTarifa: tarifaC / 100,
      valorLiquido: (originalC - tarifaC) / 100,
      responsavel: "LOJA",
    };
  }
  if (bandeira && !(BANDEIRAS as readonly string[]).includes(bandeira))
    throw invalido("Bandeira inválida.");
  const daCombinacao = adquirente.tabelaTarifas.filter(
    (t) => t.modalidade === modalidade && t.parcelas === parcelas,
  );
  const especifica = bandeira ? daCombinacao.find((t) => t.bandeira === bandeira) : undefined;
  const padrao = daCombinacao.find((t) => !t.bandeira);
  const escolhida = especifica ?? padrao;
  if (!escolhida)
    throw invalido(
      `${modalidade === "credito" ? `Crédito em ${parcelas}x` : "Pagamento no débito"} não está configurado para esta adquirente.`,
    );
  const pb = Math.round(escolhida.percentual * 100);
  const repasse = modalidade === "credito" && parcelas > 3;
  const totalC = repasse ? totalComRepasse(originalC, pb) : originalC;
  const tarifaC = tarifaPercentual(totalC, pb);
  return {
    ...base,
    modalidade,
    bandeira: (bandeira as Bandeira | undefined) ?? null,
    origemConfiguracao: especifica ? "ESPECIFICA" : "PADRAO",
    tipoTarifa: "PERCENTUAL",
    percentual: escolhida.percentual,
    valorFixo: null,
    acrescimo: (totalC - originalC) / 100,
    valorCobrado: totalC / 100,
    valorBruto: totalC / 100,
    valorTarifa: tarifaC / 100,
    valorLiquido: (totalC - tarifaC) / 100,
    responsavel: repasse ? "CLIENTE" : "LOJA",
  };
}

/** 409 `ACRESCIMO_NAO_CONFIRMADO` quando há acréscimo e o total confirmado não é o vigente (como o backend). */
export function conferirConfirmacaoMock(
  tarifa: TarifaAplicada | undefined,
  confirmado: number | undefined,
  valor: number,
): void {
  const acrescimo = tarifa?.acrescimo ?? 0;
  if (acrescimo > 0) {
    if (
      confirmado === undefined ||
      Math.round(confirmado * 100) !== Math.round((tarifa!.valorCobrado ?? 0) * 100)
    ) {
      const message = `O crédito em ${tarifa!.parcelas}x tem acréscimo de parcelamento: o total para o cliente é ${tarifa!.valorCobrado!.toFixed(2)}. Confirme esse total com o cliente antes de concluir.`;
      throw new ApiError({
        statusCode: 409,
        code: "ACRESCIMO_NAO_CONFIRMADO",
        message,
        errors: [{ field: "pagamentos", message }],
        detalhes: {
          valorOriginal: tarifa!.valorOriginal,
          acrescimo,
          valorCobrado: tarifa!.valorCobrado,
          valorCobradoConfirmado: confirmado ?? null,
        },
      });
    }
    return;
  }
  if (confirmado !== undefined && Math.round(confirmado * 100) !== Math.round(valor * 100)) {
    throw invalido("Este pagamento não tem acréscimo: o total cobrado é o próprio valor da linha.");
  }
}
