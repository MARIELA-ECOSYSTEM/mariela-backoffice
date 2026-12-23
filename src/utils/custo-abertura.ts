import { lerValor } from "@/utils/valor-digitado";
import type { CustoAbertura, Produto } from "@/types/produto";

export interface EstadoCustoAbertura {
  modo: CustoAbertura["modo"];
  custoReal: string;
}

export const CUSTO_ABERTURA_PADRAO: EstadoCustoAbertura = { modo: "estimado", custoReal: "" };

/** A escolha só aparece na 1ª entrada de um produto SEM aquisição (depois o custo fica congelado no backend). */
export function pedeCustoAbertura(
  produto: Pick<Produto, "aquisicaoId" | "custo"> | undefined,
): boolean {
  return Boolean(produto) && !produto?.aquisicaoId && !produto?.custo?.definidoEm;
}

/** Converte a escolha no payload; `string` = mensagem de erro (custo real inválido). */
export function custoAberturaDoEstado(estado: EstadoCustoAbertura): CustoAbertura | string {
  if (estado.modo !== "real") return { modo: estado.modo };
  const unitario = lerValor(estado.custoReal);
  if (unitario === null || Number.isNaN(unitario) || unitario <= 0)
    return "Informe o custo unitário real da abertura.";
  return { modo: "real", unitario };
}
