import type { Produto } from "@/types/produto";

export const ESTOQUE_BAIXO = 5;

export function precoFinal(
  produto: Pick<Produto, "ehPromocao" | "precoPromocional" | "precoVenda">,
): number {
  if (produto.ehPromocao && produto.precoPromocional) return produto.precoPromocional;
  return produto.precoVenda;
}

export type StatusEstoque = "disponivel" | "baixo" | "sem-estoque";

export function statusEstoque(quantidadeTotal: number): StatusEstoque {
  if (quantidadeTotal <= 0) return "sem-estoque";
  if (quantidadeTotal <= ESTOQUE_BAIXO) return "baixo";
  return "disponivel";
}

export const LABEL_STATUS: Record<StatusEstoque, string> = {
  disponivel: "Disponível",
  baixo: "Estoque baixo",
  "sem-estoque": "Sem estoque",
};

/** Aquisições — rótulo do custo do lote (real, estimado = preço ÷ 2,4 na abertura, ou desconhecido). */
export function rotuloCustoDoLote(produto: Pick<Produto, "custo">): {
  texto: string;
  classificacao: "real" | "estimado" | "desconhecido";
} {
  const custo = produto.custo;
  if (!custo || custo.unitario === null || custo.classificacao === "desconhecido")
    return { texto: "Custo desconhecido", classificacao: "desconhecido" };
  const valor = custo.unitario.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return custo.classificacao === "real"
    ? { texto: `Custo ${valor}`, classificacao: "real" }
    : { texto: `Custo estimado ${valor}`, classificacao: "estimado" };
}

/** Dias consecutivos com o produto zerado antes de poder ser excluído (regra do backend). */
export const DIAS_ZERADO_PARA_EXCLUSAO = 7;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Aquisições — quando o produto fica apto à exclusão física (só para EXIBIÇÃO; o backend revalida). Mesma regra do
 * backend: 7 dias depois de `estoqueZeradoEm`; nunca estocado e sem aquisição: 7 dias depois do cadastro.
 */
export function aptoParaExclusaoEm(
  produto: Pick<Produto, "quantidadeTotal" | "estoqueZeradoEm" | "aquisicaoId" | "criadoEm">,
): Date | null {
  if (produto.quantidadeTotal !== 0) return null;
  if (produto.estoqueZeradoEm)
    return new Date(
      new Date(produto.estoqueZeradoEm).getTime() + DIAS_ZERADO_PARA_EXCLUSAO * DIA_MS,
    );
  if (!produto.aquisicaoId)
    return new Date(new Date(produto.criadoEm).getTime() + DIAS_ZERADO_PARA_EXCLUSAO * DIA_MS);
  return null;
}

/** Texto curto da contagem: "Apto à exclusão" ou "Zerado — apto em N dia(s)". `null` quando não está zerado. */
export function situacaoExclusao(
  produto: Pick<Produto, "quantidadeTotal" | "estoqueZeradoEm" | "aquisicaoId" | "criadoEm">,
  agora = new Date(),
): { apto: boolean; texto: string } | null {
  const apto = aptoParaExclusaoEm(produto);
  if (!apto) return null;
  const restante = Math.ceil((apto.getTime() - agora.getTime()) / DIA_MS);
  if (restante <= 0) return { apto: true, texto: "Apto à exclusão" };
  return { apto: false, texto: `Zerado — apto em ${restante} ${restante === 1 ? "dia" : "dias"}` };
}
