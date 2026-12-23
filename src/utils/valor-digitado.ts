/** Aquisições — leitura de valores monetários digitados nos formulários (a validação final é do backend). */

/** Converte "12,50" / "12.50" em número; vazio → null. A validação final é do backend. */
export function lerValor(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, "");
  if (!limpo) return null;
  const normalizado = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : Number.NaN;
}

export function textoDeValor(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? "" : String(valor).replace(".", ",");
}
