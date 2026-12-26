import { z } from "@/lib/zod";
import {
  INSTAGRAM_STATUS,
  INSTAGRAM_URL_MAXIMO,
  linkInstagramSeguro,
  MENSAGEM_LINK_INVALIDO,
} from "@/utils/instagram";

/** Espelha `@IsNumber({ maxDecimalPlaces: 2 })` do backend (class-validator). */
function temAteDuasCasasDecimais(valor: number): boolean {
  const partes = valor.toString().split(".");
  return partes.length === 1 || partes[1]!.length <= 2;
}

/**
 * Fase 8.2 (zod 4) — equivalente ao antigo `{ invalid_type_error: "Informe um valor." }`: a mensagem vale SÓ para o
 * erro de tipo (ex.: texto que não vira número); as demais regras mantêm as mensagens próprias.
 */
const ERRO_DE_TIPO_NUMERICO = {
  error: (issue: { code?: string }) =>
    issue.code === "invalid_type" ? "Informe um valor." : undefined,
};

/**
 * Fase 8.2 (zod 4) — `z.coerce.number<number>()` mantém o tipo de ENTRADA como `number` (no zod 4 o padrão passou a
 * ser `unknown`), exatamente como no zod 3: os formulários continuam tipados como antes.
 */
const numeroCoagido = () => z.coerce.number<number>(ERRO_DE_TIPO_NUMERICO);

const precoComDuasCasas = numeroCoagido().refine(
  temAteDuasCasasDecimais,
  "Informe um valor com até 2 casas decimais.",
);

export const produtoSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório.").max(120, "Máximo de 120 caracteres."),
  descricao: z.string().trim().max(1000, "Máximo de 1000 caracteres.").optional(),
  categoria: z.string().trim().min(1, "Categoria é obrigatória."),
  colecaoId: z.string().optional(),
  campanhaId: z.string().optional(),
  fornecedorId: z.string().optional(),
  precoVenda: precoComDuasCasas.refine(
    (valor) => valor > 0,
    "Preço de venda deve ser maior que zero.",
  ),
  ehNovidade: z.boolean(),
  /**
   * Item 2 do backlog — link opcional: vazio = sem link (o envio converte em `null`); preenchido, só http/https válido
   * (`linkInstagramSeguro`, mesma regra do backend, que continua sendo a autoridade).
   */
  instagramUrl: z
    .string()
    .trim()
    .max(INSTAGRAM_URL_MAXIMO, `Máximo de ${INSTAGRAM_URL_MAXIMO} caracteres.`)
    .refine(
      // Acima do limite só a mensagem de tamanho aparece (o `max` acima já recusou).
      (valor) =>
        valor === "" || valor.length > INSTAGRAM_URL_MAXIMO || linkInstagramSeguro(valor) !== null,
      MENSAGEM_LINK_INVALIDO,
    ),
  instagramStatus: z.enum(INSTAGRAM_STATUS, "Status de publicação inválido."),
});

export type ProdutoFormValues = z.infer<typeof produtoSchema>;

/** Fase 7 — a variante é só a cor: as fotos ficam na galeria da variante (upload confirmado no R2). */
export const varianteSchema = z.object({
  cor: z.string().trim().min(1, "Cor é obrigatória."),
});

export type VarianteFormValues = z.infer<typeof varianteSchema>;

export const tamanhoSchema = z.object({
  tamanho: z.string().trim().min(1, "Tamanho é obrigatório."),
  quantidade: numeroCoagido()
    .int("Use números inteiros.")
    .min(0, "Quantidade deve ser maior ou igual a zero."),
});

export type TamanhoFormValues = z.infer<typeof tamanhoSchema>;

export const entradaSchema = z.object({
  tamanhoId: z.string().min(1, "Selecione o tamanho."),
  quantidade: numeroCoagido()
    .int("Use números inteiros.")
    .positive("Quantidade deve ser maior que zero."),
});

export type EntradaFormValues = z.infer<typeof entradaSchema>;

/** Usado por entrada e saída; o motivo é exigido apenas na saída (validado no formulário). */
export const movimentacaoSchema = entradaSchema.extend({
  motivo: z.string().trim().max(200, "Máximo de 200 caracteres."),
});

export type MovimentacaoFormValues = z.infer<typeof movimentacaoSchema>;

/**
 * Fase 11.2 (Achado F11-02) — função em vez de objeto fixo porque a regra
 * `precoPromocional < precoVenda` depende do produto em edição; mensagem
 * idêntica à do backend real (`ProdutosService.definirPromocao`) para o
 * usuário ver o mesmo texto seja o bloqueio antecipado aqui ou tardio no
 * servidor. Só há um call site (`promocao-dialog.tsx`), então a mudança de
 * assinatura não afeta mais nada.
 */
export function criarPromocaoSchema(precoVenda: number) {
  return z.object({
    precoPromocional: precoComDuasCasas
      .refine((valor) => valor > 0, "Preço promocional deve ser maior que zero.")
      .refine(
        (valor) => valor < precoVenda,
        "Preço promocional deve ser menor que o preço de venda.",
      ),
  });
}

export type PromocaoFormValues = z.infer<ReturnType<typeof criarPromocaoSchema>>;
