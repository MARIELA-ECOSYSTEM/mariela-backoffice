/**
 * Fase 8.3 (DT-03) — datas CIVIS (ano/mês/dia) no fuso da loja, independentes do fuso do navegador ou do processo.
 * Espelho de `src/common/utils/data-brasilia.util.ts` do backend (Fase 8.1): "hoje" é obtido por
 * `Intl.DateTimeFormat` com o fuso EXPLÍCITO e a aritmética de dias é feita sobre a data civil (meio-dia UTC, imune a
 * horário de verão), nunca somando milissegundos a um instante local.
 */
export const FUSO_DA_LOJA = "America/Sao_Paulo";

export interface DataCivil {
  ano: number;
  /** 1–12 */
  mes: number;
  /** 1–31 */
  dia: number;
}

const formatadores = new Map<string, Intl.DateTimeFormat>();

function formatador(fuso: string): Intl.DateTimeFormat {
  let existente = formatadores.get(fuso);
  if (!existente) {
    existente = new Intl.DateTimeFormat("en-US", {
      timeZone: fuso,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    formatadores.set(fuso, existente);
  }
  return existente;
}

/** Data civil de `instante` no fuso informado (padrão: o da loja). */
export function dataCivilNoFuso(instante: Date, fuso: string = FUSO_DA_LOJA): DataCivil {
  const valores: Record<string, number> = {};
  for (const parte of formatador(fuso).formatToParts(instante)) {
    if (parte.type !== "literal") valores[parte.type] = Number(parte.value);
  }
  return { ano: valores["year"]!, mes: valores["month"]!, dia: valores["day"]! };
}

/** `data` deslocada de `dias` dias de calendário (atravessa mês e ano). */
export function somarDias(data: DataCivil, dias: number): DataCivil {
  const meioDia = new Date(Date.UTC(data.ano, data.mes - 1, data.dia, 12) + dias * 86_400_000);
  return {
    ano: meioDia.getUTCFullYear(),
    mes: meioDia.getUTCMonth() + 1,
    dia: meioDia.getUTCDate(),
  };
}

/** Diferença em dias de calendário (`b` − `a`). */
export function diasEntre(a: DataCivil, b: DataCivil): number {
  return Math.round(
    (Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / 86_400_000,
  );
}

export function ehAnoBissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}
