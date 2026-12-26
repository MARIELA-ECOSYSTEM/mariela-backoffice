import { useRef, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ExternalLink, Link2, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Field } from "@/components/common/field";
import { CodigoBadge } from "@/components/common/codigo-badge";
import { CODIGO_AUTOMATICO } from "@/lib/codigos";
import { produtoSchema, type ProdutoFormValues } from "@/schemas/produto.schema";
import { SeletorComCriacao } from "@/components/common/seletor-com-criacao";
import { useCampanhas, useColecoes, useFornecedores } from "@/hooks/use-cadastros";
import { aplicarErrosDeCampo } from "@/lib/erros-formulario";
import type { Produto } from "@/types/produto";
import {
  INSTAGRAM_STATUS,
  INSTAGRAM_STATUS_PADRAO,
  linkInstagramSeguro,
  resumoDoLink,
  ROTULO_INSTAGRAM_STATUS,
  statusInstagramDoProduto,
  type InstagramStatus,
} from "@/utils/instagram";

const SEM_VINCULO = "__nenhum__";

/**
 * Campos cujo nome no backend (`ApiFieldError.field`) corresponde exatamente
 * ao campo do formulário — `CriarProdutoDto`/`AtualizarProdutoDto` são
 * flat, sem aninhamento, então todos os 10 campos do DTO batem 1:1 aqui
 * (Item 2 do backlog: `instagramUrl` e `instagramStatus`).
 * Aquisições — o custo do lote NÃO é campo do produto (vem da aquisição ou da abertura).
 * `precoVenda` cobre inclusive a regra de negócio "preço de venda não pode
 * ficar ≤ preço promocional ativo" (só existe na edição, ver
 * `ProdutosService.atualizar`).
 */
const CAMPOS_MAPEAVEIS = [
  "nome",
  "descricao",
  "categoria",
  "colecaoId",
  "campanhaId",
  "fornecedorId",
  "precoVenda",
  "ehNovidade",
  "instagramUrl",
  "instagramStatus",
] as const;

export function ProdutoForm({
  produto,
  onSubmit,
  enviando,
  onCancel,
  secaoExtra,
}: {
  produto?: Produto;
  onSubmit: (values: ProdutoFormValues) => Promise<void>;
  enviando: boolean;
  onCancel: () => void;
  /** Fase 22.8.9.9.4 (M3) — conteúdo extra antes dos botões (no cadastro: a seleção de fotos). */
  secaoExtra?: ReactNode;
}) {
  const { data: colecoes } = useColecoes();
  const { data: campanhas } = useCampanhas();
  const { data: fornecedores } = useFornecedores();

  const form = useForm<ProdutoFormValues>({
    resolver: zodResolver(produtoSchema),
    defaultValues: {
      nome: produto?.nome ?? "",
      descricao: produto?.descricao ?? "",
      categoria: produto?.categoria ?? "",
      colecaoId: produto?.colecaoId ?? SEM_VINCULO,
      campanhaId: produto?.campanhaId ?? SEM_VINCULO,
      fornecedorId: produto?.fornecedorId ?? SEM_VINCULO,
      precoVenda: produto?.precoVenda ?? 0,
      ehNovidade: produto?.ehNovidade ?? false,
      // Item 2 do backlog — produto novo ou antigo sem os campos: sem link e "Não publicado".
      instagramUrl: produto?.instagramUrl ?? "",
      instagramStatus: produto ? statusInstagramDoProduto(produto) : INSTAGRAM_STATUS_PADRAO,
    },
  });

  const errors = form.formState.errors;
  const linkDigitado = form.watch("instagramUrl") ?? "";
  const linkValido = linkInstagramSeguro(linkDigitado);
  // Guarda síncrona via ref: `enviando` (mutation.isPending do chamador) só
  // reflete a submissão em andamento após o próximo render, tarde demais
  // para barrar um duplo clique real no submit — comprovado na Etapa 20.17
  // (2 POSTs reais aceitos, 2 produtos criados). Compartilhado por
  // criar/editar produto.
  const enviandoRef = useRef(false);
  async function handleSubmit(values: ProdutoFormValues) {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    try {
      await onSubmit({
        ...values,
        colecaoId: values.colecaoId === SEM_VINCULO ? undefined : values.colecaoId,
        campanhaId: values.campanhaId === SEM_VINCULO ? undefined : values.campanhaId,
        fornecedorId: values.fornecedorId === SEM_VINCULO ? undefined : values.fornecedorId,
      });
    } catch (error) {
      aplicarErrosDeCampo(error, form, CAMPOS_MAPEAVEIS);
    } finally {
      enviandoRef.current = false;
    }
  }

  return (
    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6" noValidate>
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="font-display text-xl">Informações gerais</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Código do produto</Label>
            <div className="flex h-9 items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm">
              {produto ? (
                <CodigoBadge codigo={produto.codProduto} />
              ) : (
                <span className="text-muted-foreground">{CODIGO_AUTOMATICO}</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Gerado automaticamente pelo sistema e não editável.
            </p>
          </div>

          <Field id="nome" label="Nome" erro={errors.nome?.message}>
            <Input id="nome" placeholder="Vestido Midi Amalfi" {...form.register("nome")} />
          </Field>

          <Field
            id="categoria"
            label="Categoria"
            erro={errors.categoria?.message}
            className="md:col-span-1"
          >
            <SeletorComCriacao
              id="categoria"
              lista="categorias"
              ariaLabel="Categoria"
              valor={form.watch("categoria")}
              onChange={(valor) => form.setValue("categoria", valor, { shouldValidate: true })}
            />
          </Field>

          <Field id="fornecedorId" label="Fornecedor" erro={errors.fornecedorId?.message}>
            <Select
              value={form.watch("fornecedorId") ?? SEM_VINCULO}
              onValueChange={(valor) => form.setValue("fornecedorId", valor)}
            >
              <SelectTrigger id="fornecedorId" aria-label="Fornecedor">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_VINCULO}>Sem fornecedor</SelectItem>
                {(fornecedores ?? []).map((fornecedor) => (
                  <SelectItem key={fornecedor.id} value={fornecedor.id}>
                    {fornecedor.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="colecaoId" label="Coleção" erro={errors.colecaoId?.message}>
            <Select
              value={form.watch("colecaoId") ?? SEM_VINCULO}
              onValueChange={(valor) => form.setValue("colecaoId", valor)}
            >
              <SelectTrigger id="colecaoId" aria-label="Coleção">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_VINCULO}>Sem coleção</SelectItem>
                {(colecoes ?? []).map((colecao) => (
                  <SelectItem key={colecao.id} value={colecao.id}>
                    {colecao.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="campanhaId" label="Campanha" erro={errors.campanhaId?.message}>
            <Select
              value={form.watch("campanhaId") ?? SEM_VINCULO}
              onValueChange={(valor) => form.setValue("campanhaId", valor)}
            >
              <SelectTrigger id="campanhaId" aria-label="Campanha">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_VINCULO}>Sem campanha</SelectItem>
                {(campanhas ?? []).map((campanha) => (
                  <SelectItem key={campanha.id} value={campanha.id}>
                    {campanha.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field
            id="descricao"
            label="Descrição"
            erro={errors.descricao?.message}
            className="md:col-span-2"
          >
            <Textarea id="descricao" rows={3} {...form.register("descricao")} />
          </Field>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="font-display text-xl">Preços</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-5 md:grid-cols-3">
            <Field id="precoVenda" label="Preço de venda (R$)" erro={errors.precoVenda?.message}>
              <Input
                id="precoVenda"
                type="number"
                step="0.01"
                min="0"
                {...form.register("precoVenda")}
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            O custo pertence ao lote: é informado na aquisição (ou na abertura do estoque), nunca
            aqui. O preço sugerido de uma aquisição só é aplicado ao produto por ação explícita.
          </p>
          <p className="text-xs text-muted-foreground">
            A promoção é ativada na tela do produto e não altera estes valores.
          </p>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="font-display text-xl">Instagram</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-5 md:grid-cols-3">
            <Field
              id="instagramStatus"
              label="Status de publicação"
              erro={errors.instagramStatus?.message}
            >
              <Select
                value={form.watch("instagramStatus")}
                onValueChange={(valor) =>
                  form.setValue("instagramStatus", valor as InstagramStatus, { shouldDirty: true })
                }
              >
                <SelectTrigger id="instagramStatus" aria-label="Status de publicação no Instagram">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INSTAGRAM_STATUS.map((status) => (
                    <SelectItem key={status} value={status}>
                      {ROTULO_INSTAGRAM_STATUS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              id="instagramUrl"
              label="Link da publicação (opcional)"
              erro={errors.instagramUrl?.message}
              className="md:col-span-2"
            >
              <div className="flex gap-2">
                <Input
                  id="instagramUrl"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://www.instagram.com/p/..."
                  {...form.register("instagramUrl")}
                />
                {linkDigitado.trim() ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      form.setValue("instagramUrl", "", { shouldDirty: true, shouldValidate: true })
                    }
                  >
                    <X aria-hidden className="size-4" /> Limpar link
                  </Button>
                ) : null}
              </div>
            </Field>
          </div>
          {linkValido ? (
            // Pré-visualização SIMPLES e segura: só texto e um link http(s) — nada é incorporado nem carregado do
            // Instagram. `href` só existe para URL já conferida por `linkInstagramSeguro`.
            <div
              data-testid="instagram-previa"
              className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
            >
              <Link2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={linkValido.href}>
                {resumoDoLink(linkValido)}
              </span>
              <a
                href={linkValido.href}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                <ExternalLink aria-hidden className="size-3.5" /> Abrir em nova aba
              </a>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Controle manual: o status é só um registro e independe do link. Nada é publicado
            automaticamente.
          </p>
        </CardContent>
      </Card>

      {secaoExtra}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={enviando}>
          {enviando ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
          {produto ? "Salvar alterações" : "Criar produto"}
        </Button>
      </div>
    </form>
  );
}
