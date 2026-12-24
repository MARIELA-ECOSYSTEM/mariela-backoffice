import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/common/field";
import {
  AcoesFormulario,
  AlternadorCampo,
  CorpoFormulario,
  SecaoFormulario,
} from "@/components/common/form-layout";
import { CodigoBadge } from "@/components/common/codigo-badge";
import { aplicarErrosDeCampo } from "@/lib/erros-formulario";
import { SENHA_VENDEDOR_MINIMA } from "@/types/vendedor";
import { formatarTelefone, telefoneValido } from "@/utils/cliente";

/**
 * Campos cujo nome no backend (`ApiFieldError.field`) corresponde exatamente
 * ao campo do formulário. `confirmacaoSenha` fica de fora de propósito: não
 * existe no payload enviado à API, é validação só do cliente (zod).
 */
const CAMPOS_CADASTRAIS = ["nome", "foto", "telefone", "dataNascimento", "observacao"] as const;
const CAMPOS_MAPEAVEIS_CRIACAO = [...CAMPOS_CADASTRAIS, "senha"] as const;

/**
 * Schema base. `senha`/`confirmacaoSenha` existem no formulário só para a CRIAÇÃO (senha inicial): na edição os
 * campos não são exibidos, não têm regra e nunca são enviados — a troca de senha é o fluxo próprio de redefinição
 * (`SenhaDialog` → `PATCH /vendedores/:id/senha`).
 */
const vendedorEdicaoSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório.").max(120),
  foto: z.string().trim().max(400),
  telefone: z
    .string()
    .trim()
    .min(1, "Telefone é obrigatório.")
    .max(20)
    .refine(telefoneValido, "Informe DDD + número, ex.: (83) 99999-9999."),
  dataNascimento: z.string().trim(),
  observacao: z.string().trim().max(400),
  senha: z.string(),
  confirmacaoSenha: z.string(),
  ativo: z.boolean(),
});

/** Criação: as mesmas regras de senha de antes (mínimo e confirmação); a obrigatoriedade é conferida no envio. */
const vendedorCriacaoSchema = vendedorEdicaoSchema.superRefine((valores, ctx) => {
  if (valores.senha && valores.senha.length < SENHA_VENDEDOR_MINIMA) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["senha"],
      message: `A senha deve ter ao menos ${SENHA_VENDEDOR_MINIMA} caracteres.`,
    });
  }
  if (valores.senha !== valores.confirmacaoSenha) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["confirmacaoSenha"],
      message: "As senhas não conferem.",
    });
  }
});

const resolverCriacao = zodResolver(vendedorCriacaoSchema);
const resolverEdicao = zodResolver(vendedorEdicaoSchema);

export type VendedorFormValues = z.infer<typeof vendedorCriacaoSchema>;
/** Dados cadastrais (sem senha) — o que a edição entrega. */
export type VendedorDadosValues = Omit<VendedorFormValues, "senha" | "confirmacaoSenha">;

export function VendedorDialog({
  open,
  onOpenChange,
  edicao,
  codigo,
  valoresIniciais,
  salvando,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edicao: boolean;
  /** Código gerado pela API (`VEN-0001`), somente leitura. */
  codigo?: string | undefined;
  valoresIniciais: VendedorFormValues;
  salvando: boolean;
  /**
   * `senhaInicial` só na criação; na edição é sempre `null` (os dados cadastrais vão sem senha nem confirmação).
   */
  onSubmit: (dados: VendedorDadosValues, senhaInicial: string | null) => Promise<void>;
}) {
  const form = useForm<VendedorFormValues>({
    // O `react-hook-form` relê as opções a cada render: o resolver acompanha o modo do diálogo.
    resolver: edicao ? resolverEdicao : resolverCriacao,
    defaultValues: valoresIniciais,
  });
  const errors = form.formState.errors;
  // Guarda síncrona via ref: `salvando` só reflete a submissão em andamento
  // após o próximo render, tarde demais para barrar um duplo clique real no
  // submit — comprovado na Etapa 20.17 (2 POSTs reais).
  const enviandoRef = useRef(false);

  useEffect(() => {
    if (open) form.reset(valoresIniciais);
  }, [open, valoresIniciais, form]);

  async function submeter(valores: VendedorFormValues) {
    if (!edicao && !valores.senha) {
      form.setError("senha", { message: "Senha é obrigatória para novos vendedores." });
      return;
    }
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    const { senha, confirmacaoSenha: _confirmacao, ...dados } = valores;
    try {
      await onSubmit(dados, edicao ? null : senha);
    } catch (error) {
      aplicarErrosDeCampo(error, form, edicao ? CAMPOS_CADASTRAIS : CAMPOS_MAPEAVEIS_CRIACAO);
    } finally {
      enviandoRef.current = false;
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-3">
            {edicao ? "Editar vendedor(a)" : "Novo vendedor(a)"}
            {codigo ? <CodigoBadge codigo={codigo} /> : null}
          </DialogTitle>
          <DialogDescription>
            {edicao
              ? "Dados cadastrais do usuário do MARIELA PDV."
              : "Usuário do MARIELA PDV. A senha é enviada à API, que gera o hash — o backoffice nunca exibe senhas."}
          </DialogDescription>
        </DialogHeader>
        <CorpoFormulario id="vendedor-form" onSubmit={form.handleSubmit(submeter)}>
          <SecaoFormulario titulo="Dados pessoais">
            <Field id="nome" label="Nome" obrigatorio erro={errors.nome?.message}>
              <Input id="nome" autoComplete="name" {...form.register("nome")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="telefone"
                label="Telefone / WhatsApp"
                erro={errors.telefone?.message}
                hint="Mesmo número usado para mensagens."
              >
                <Input
                  id="telefone"
                  inputMode="tel"
                  placeholder="(00) 00000-0000"
                  value={form.watch("telefone")}
                  onChange={(evento) =>
                    form.setValue("telefone", formatarTelefone(evento.target.value), {
                      shouldDirty: true,
                    })
                  }
                />
              </Field>
              <Field
                id="dataNascimento"
                label="Data de nascimento"
                erro={errors.dataNascimento?.message}
              >
                <Input id="dataNascimento" type="date" {...form.register("dataNascimento")} />
              </Field>
            </div>
            <Field id="foto" label="Foto (URL)" erro={errors.foto?.message}>
              <Input id="foto" placeholder="https://…" {...form.register("foto")} />
            </Field>
          </SecaoFormulario>

          {/* Senha só na criação. Na edição, trocar a senha é o fluxo "Redefinir senha" (SenhaDialog). */}
          {edicao ? null : (
            <SecaoFormulario
              titulo="Acesso ao PDV"
              descricao={`Defina a senha inicial de acesso — ao menos ${SENHA_VENDEDOR_MINIMA} caracteres.`}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="senha" label="Senha" obrigatorio erro={errors.senha?.message}>
                  <Input
                    id="senha"
                    type="password"
                    autoComplete="new-password"
                    {...form.register("senha")}
                  />
                </Field>
                <Field
                  id="confirmacaoSenha"
                  label="Confirmar senha"
                  erro={errors.confirmacaoSenha?.message}
                >
                  <Input
                    id="confirmacaoSenha"
                    type="password"
                    autoComplete="new-password"
                    {...form.register("confirmacaoSenha")}
                  />
                </Field>
              </div>
            </SecaoFormulario>
          )}

          <SecaoFormulario titulo="Situação">
            <AlternadorCampo
              id="ativo"
              titulo="Vendedor(a) ativo(a)"
              descricao="Vendedores inativos não podem registrar vendas no PDV."
              checked={form.watch("ativo")}
              onChange={(valor) => form.setValue("ativo", valor)}
            />
            <Field id="observacao" label="Observação" erro={errors.observacao?.message}>
              <Textarea id="observacao" rows={3} {...form.register("observacao")} />
            </Field>
          </SecaoFormulario>
        </CorpoFormulario>
        <DialogFooter>
          <AcoesFormulario
            formId="vendedor-form"
            salvando={salvando}
            onCancelar={() => onOpenChange(false)}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
