export function formatarMoeda(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return "—";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatarPercentual(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return "—";
  return `${valor.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
}

/**
 * Reconhece uma data-somente (`YYYY-MM-DD`) ou seu equivalente serializado
 * pelo Mongoose como `Date` (sempre meia-noite UTC, ex.: `2026-01-01T00:00:00.000Z`).
 * Datas/horas reais (`criadoEm`, `dataVenda` etc.) nunca batem nesta meia-noite
 * exata, então continuam pelo caminho de baixo — mesma técnica de extração por
 * string já usada em `utils/cliente.ts` (`diaMesNascimento`), aplicada só aqui
 * porque `formatarData` também recebe datas com hora real.
 */
const DATA_SOMENTE_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z?)?$/;

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dataSomente = DATA_SOMENTE_REGEX.exec(iso);
  if (dataSomente) {
    const [, ano, mes, dia] = dataSomente;
    return `${dia}/${mes}/${ano}`;
  }
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Data + hora curta (usada em históricos de venda). */
export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Iniciais para avatares (no máximo duas letras): a primeira letra do primeiro e do ÚLTIMO nome
 * ("Maria da Silva" → "MS"). Fase 8.6 (D-08) — única implementação do Backoffice (antes havia duas, com regras
 * diferentes: o cabeçalho e os rankings usavam os dois primeiros nomes, o card de pessoa o primeiro e o último).
 */
export function iniciais(texto: string): string {
  const partes = texto
    .trim()
    .split(/\s+/)
    .filter((parte) => parte.length > 0);
  if (partes.length === 0) return "—";
  const primeira = partes[0]![0] ?? "";
  const ultima = partes.length > 1 ? (partes[partes.length - 1]![0] ?? "") : "";
  return (primeira + ultima).toUpperCase();
}

/** Escolhe singular/plural de acordo com a quantidade informada. */
export function pluralizar(quantidade: number, singular: string, plural: string): string {
  return Math.abs(quantidade) === 1 ? singular : plural;
}
