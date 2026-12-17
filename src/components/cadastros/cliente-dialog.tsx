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
import { AcoesFormulario, CorpoFormulario, SecaoFormulario } from "@/components/common/form-layout";
import { CodigoBadge } from "@/components/common/codigo-badge";
import { Button } from "@/components/ui/button";
import { aplicarErrosDeCampo } from "@/lib/erros-formulario";
import { formatarTelefone, telefoneValido } from "@/utils/cliente";
import {
  ENDERECO_FORM_VAZIO,
  LIMITES_ENDERECO,
  MENSAGENS_ENDERECO,
  cepValido,
  enderecoPreenchido,
  formatarCep,
  ufValida,
} from "@/utils/endereco-cliente";

/**
 * Campos cujo nome no backend (`ApiFieldError.field`) corresponde exatamente ao campo do formulário. Os campos do
 * endereço usam o MESMO caminho aninhado da API (`endereco.cidade`…), então os erros 400 caem no campo certo.
 */
const CAMPOS_MAPEAVEIS = [
  "nome",
  "foto",
  "telefone",
  "dataNascimento",
  "observacao",
  "endereco.cidade",
  "endereco.estado",
  "endereco.bairro",
  "endereco.logradouro",
  "endereco.numero",
  "endereco.cep",
  "endereco.complemento",
] as const;

/**
 * Etapa 6.1 — endereço opcional. Todos os campos vazios = cliente sem endereço. Basta preencher qualquer campo
 * para cidade e estado passarem a ser obrigatórios (mesma regra da API).
 */
const enderecoSchema = z
  .object({
    cidade: z
      .string()
      .trim()
      .max(LIMITES_ENDERECO.cidade, `Máximo de ${LIMITES_ENDERECO.cidade} caracteres.`),
    estado: z.string().trim(),
    bairro: z
      .string()
      .trim()
      .max(LIMITES_ENDERECO.bairro, `Máximo de ${LIMITES_ENDERECO.bairro} caracteres.`),
    logradouro: z
      .string()
      .trim()
      .max(LIMITES_ENDERECO.logradouro, `Máximo de ${LIMITES_ENDERECO.logradouro} caracteres.`),
    numero: z
      .string()
      .trim()
      .max(LIMITES_ENDERECO.numero, `Máximo de ${LIMITES_ENDERECO.numero} caracteres.`),
    cep: z.string().trim(),
    complemento: z
      .string()
      .trim()
      .max(LIMITES_ENDERECO.complemento, `Máximo de ${LIMITES_ENDERECO.complemento} caracteres.`),
  })
  .superRefine((endereco, ctx) => {
    if (!enderecoPreenchido(endereco)) return;
    if (!endereco.cidade) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cidade"],
        message: MENSAGENS_ENDERECO.cidadeObrigatoria,
      });
    }
    if (!endereco.estado) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["estado"],
        message: MENSAGENS_ENDERECO.estadoObrigatorio,
      });
    } else if (!ufValida(endereco.estado)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["estado"],
        message: MENSAGENS_ENDERECO.ufInvalida,
      });
    }
    if (endereco.cep && !cepValido(endereco.cep)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cep"],
        message: MENSAGENS_ENDERECO.cepInvalido,
      });
    }
  });

const clienteSchema = z.object({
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
  endereco: enderecoSchema,
});

export type ClienteFormValues = z.infer<typeof clienteSchema>;

export function ClienteDialog({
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
  /** Código gerado pela API — somente leitura. */
  codigo?: string | undefined;
  valoresIniciais: ClienteFormValues;
  salvando: boolean;
  onSubmit: (valores: ClienteFormValues) => Promise<void>;
}) {
  const form = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteSchema),
    defaultValues: valoresIniciais,
  });
  const errors = form.formState.errors;
  const errosEndereco = errors.endereco;
  const temEndereco = enderecoPreenchido(form.watch("endereco"));

  function removerEndereco() {
    form.setValue("endereco", { ...ENDERECO_FORM_VAZIO }, { shouldDirty: true });
    form.clearErrors("endereco");
  }
  // Guarda síncrona via ref: `salvando` (mutation.isPending do chamador) só
  // reflete a submissão em andamento após o próximo render, o que não é
  // rápido o suficiente para barrar um duplo clique real no botão de submit
  // (o segundo evento de submit do <form> pode disparar antes do botão ser
  // desabilitado) — comprovado na Etapa 20.16.
  const enviandoRef = useRef(false);

  useEffect(() => {
    if (open) form.reset(valoresIniciais);
  }, [open, valoresIniciais, form]);

  async function enviar(valores: ClienteFormValues) {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    try {
      await onSubmit(valores);
    } catch (error) {
      aplicarErrosDeCampo(error, form, CAMPOS_MAPEAVEIS);
    } finally {
      enviandoRef.current = false;
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {edicao ? "Editar cliente" : "Nova cliente"}
            {edicao && codigo ? <CodigoBadge codigo={codigo} /> : null}
          </DialogTitle>
          <DialogDescription>
            Nome, telefone (usado também no WhatsApp), data de nascimento, endereço e observações. O
            código é gerado automaticamente pelo sistema.
          </DialogDescription>
        </DialogHeader>
        <CorpoFormulario id="cliente-form" onSubmit={form.handleSubmit(enviar)}>
          <SecaoFormulario titulo="Dados pessoais">
            <Field id="nome" label="Nome" obrigatorio erro={errors.nome?.message}>
              <Input id="nome" autoComplete="name" {...form.register("nome")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="telefone"
                label="Telefone (WhatsApp)"
                obrigatorio
                hint="DDD + número."
                erro={errors.telefone?.message}
              >
                <Input
                  id="telefone"
                  inputMode="tel"
                  placeholder="(83) 99999-9999"
                  {...form.register("telefone")}
                  onChange={(evento) =>
                    form.setValue("telefone", formatarTelefone(evento.target.value), {
                      shouldValidate: form.formState.isSubmitted,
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
          </SecaoFormulario>

          <SecaoFormulario
            titulo="Endereço"
            descricao="Opcional. Se preencher qualquer campo, cidade e estado passam a ser obrigatórios."
          >
            <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
              <Field id="endereco-cidade" label="Cidade" erro={errosEndereco?.cidade?.message}>
                <Input
                  id="endereco-cidade"
                  autoComplete="address-level2"
                  {...form.register("endereco.cidade")}
                />
              </Field>
              <Field id="endereco-estado" label="UF" erro={errosEndereco?.estado?.message}>
                <Input
                  id="endereco-estado"
                  placeholder="PB"
                  maxLength={2}
                  autoComplete="address-level1"
                  className="uppercase"
                  {...form.register("endereco.estado")}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
              <Field
                id="endereco-logradouro"
                label="Logradouro"
                erro={errosEndereco?.logradouro?.message}
              >
                <Input
                  id="endereco-logradouro"
                  autoComplete="address-line1"
                  {...form.register("endereco.logradouro")}
                />
              </Field>
              <Field id="endereco-numero" label="Número" erro={errosEndereco?.numero?.message}>
                <Input id="endereco-numero" {...form.register("endereco.numero")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="endereco-bairro" label="Bairro" erro={errosEndereco?.bairro?.message}>
                <Input id="endereco-bairro" {...form.register("endereco.bairro")} />
              </Field>
              <Field id="endereco-cep" label="CEP" erro={errosEndereco?.cep?.message}>
                <Input
                  id="endereco-cep"
                  inputMode="numeric"
                  placeholder="00000-000"
                  autoComplete="postal-code"
                  {...form.register("endereco.cep")}
                  onChange={(evento) =>
                    form.setValue("endereco.cep", formatarCep(evento.target.value), {
                      shouldValidate: form.formState.isSubmitted,
                    })
                  }
                />
              </Field>
            </div>
            <Field
              id="endereco-complemento"
              label="Complemento"
              erro={errosEndereco?.complemento?.message}
            >
              <Input id="endereco-complemento" {...form.register("endereco.complemento")} />
            </Field>
            {temEndereco ? (
              <div>
                <Button type="button" variant="outline" size="sm" onClick={removerEndereco}>
                  Remover endereço
                </Button>
              </div>
            ) : null}
          </SecaoFormulario>

          <SecaoFormulario titulo="Complementos">
            <Field id="foto" label="Foto (URL)" erro={errors.foto?.message}>
              <Input id="foto" placeholder="https://…" {...form.register("foto")} />
            </Field>
            <Field id="observacao" label="Observação" erro={errors.observacao?.message}>
              <Textarea id="observacao" rows={3} {...form.register("observacao")} />
            </Field>
          </SecaoFormulario>
        </CorpoFormulario>
        <DialogFooter>
          <AcoesFormulario
            formId="cliente-form"
            salvando={salvando}
            onCancelar={() => onOpenChange(false)}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
