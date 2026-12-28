import { Badge } from "@/components/ui/badge";
import type { TarifaAplicada } from "@/types/venda";
import { formatarMoeda } from "@/utils/format";
import {
  ROTULO_BANDEIRA,
  ROTULO_ORIGEM,
  ROTULO_RESPONSAVEL,
  ROTULO_TIPO_PIX,
} from "@/utils/tarifas";

const ROTULO_MODALIDADE = { debito: "Débito", credito: "Crédito", pix: "PIX" } as const;

/**
 * Item 4 — detalhe da tarifa de adquirente de um pagamento, a partir do SNAPSHOT (nunca recalculado). Identifica se a
 * tarifa foi absorvida pela loja ou repassada ao cliente. O líquido é sempre ESTIMADO (nunca o valor recebido).
 * Snapshots anteriores ao Item 4 não têm bandeira, acréscimo nem responsável: mostrados como "não registrado".
 */
export function TarifaPagamento({ tarifa }: { tarifa: TarifaAplicada }) {
  const repassada = tarifa.responsavel === "CLIENTE";
  const original = tarifa.valorOriginal ?? tarifa.valorBruto;
  const acrescimo = tarifa.acrescimo ?? 0;
  const cobrado = tarifa.valorCobrado ?? tarifa.valorBruto;
  const linhas: [string, string][] = [
    // Item 4 — PIX sem adquirente: isento, sem adquirente (nunca uma identificação fictícia).
    ["Adquirente", tarifa.adquirenteNome ?? "Sem adquirente"],
    [
      "Modalidade",
      `${ROTULO_MODALIDADE[tarifa.modalidade] ?? tarifa.modalidade}${tarifa.modalidade === "credito" ? ` · ${tarifa.parcelas}x` : ""}`,
    ],
    ...(tarifa.modalidade !== "pix"
      ? ([["Bandeira", tarifa.bandeira ? ROTULO_BANDEIRA[tarifa.bandeira] : "Não registrada"]] as [
          string,
          string,
        ][])
      : []),
    ["Valor original", formatarMoeda(original)],
    ...(acrescimo > 0
      ? ([["Acréscimo repassado", formatarMoeda(acrescimo)]] as [string, string][])
      : []),
    ["Total cobrado", formatarMoeda(cobrado)],
    [
      "Tarifa",
      `${formatarMoeda(tarifa.valorTarifa)}${
        tarifa.tipoTarifa === "FIXO"
          ? " (valor fixo)"
          : tarifa.tipoTarifa === "ISENTO"
            ? " (isento)"
            : tarifa.percentual !== null && tarifa.percentual !== undefined
              ? ` (${String(tarifa.percentual).replace(".", ",")}%)`
              : ""
      }`,
    ],
    ["Líquido estimado", formatarMoeda(tarifa.valorLiquido)],
  ];
  return (
    <div
      className="mt-2 space-y-1.5 rounded-md border border-border/70 bg-card px-3 py-2"
      data-testid="tarifa-pagamento"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={repassada ? "default" : "outline"} className="px-1.5 py-0 text-[0.7rem]">
          {tarifa.responsavel
            ? ROTULO_RESPONSAVEL[tarifa.responsavel]
            : "Absorvida pela loja (registro anterior)"}
        </Badge>
        {tarifa.origemConfiguracao ? (
          <span className="text-[0.7rem] text-muted-foreground">
            {tarifa.origemConfiguracao === "PIX" && tarifa.tipoTarifa
              ? `Tarifa PIX: ${ROTULO_TIPO_PIX[tarifa.tipoTarifa].toLowerCase()}`
              : ROTULO_ORIGEM[tarifa.origemConfiguracao]}
            {tarifa.versaoTabela ? ` · tabela v${tarifa.versaoTabela}` : ""}
          </span>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="contents">
            <dt className="text-muted-foreground">{rotulo}</dt>
            <dd className="text-right tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[0.68rem] text-muted-foreground">
        O líquido é uma estimativa a partir da tarifa configurada; não é o valor efetivamente
        recebido da adquirente.
      </p>
    </div>
  );
}
