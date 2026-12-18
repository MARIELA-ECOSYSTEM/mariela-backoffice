import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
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
import { Field } from "@/components/common/field";
import { AcoesFormulario, CorpoFormulario } from "@/components/common/form-layout";
import { aplicarErrosDeCampo } from "@/lib/erros-formulario";
import { authApi } from "@/services/api/auth.api";
import { mensagemDeErro } from "@/services/api/client";
import { SENHA_ADMIN_MAXIMA, SENHA_ADMIN_MINIMA } from "@/types/auth";

/** Campos cujo nome no backend (`ApiFieldError.field`) é o mesmo do formulário. */
const CAMPOS_MAPEAVEIS = ["senhaAtual", "novaSenha"] as const;

const alterarSenhaSchema = z
  .object({
    senhaAtual: z.string().min(1, "Informe a senha atual."),
    novaSenha: z
      .string()
      .min(SENHA_ADMIN_MINIMA, `A nova senha deve ter ao menos ${SENHA_ADMIN_MINIMA} caracteres.`)
      .max(SENHA_ADMIN_MAXIMA, `A nova senha deve ter no máximo ${SENHA_ADMIN_MAXIMA} caracteres.`),
    confirmacao: z.string(),
  })
  .refine((valores) => valores.novaSenha === valores.confirmacao, {
    path: ["confirmacao"],
    message: "As senhas não conferem.",
  })
  .refine((valores) => valores.novaSenha !== valores.senhaAtual, {
    path: ["novaSenha"],
    message: "A nova senha precisa ser diferente da atual.",
  });

type AlterarSenhaValores = z.infer<typeof alterarSenhaSchema>;

const VAZIO: AlterarSenhaValores = { senhaAtual: "", novaSenha: "", confirmacao: "" };

/**
 * Fase 8.6 (D-10) — o ADMIN troca a própria senha. O backend revoga TODAS as sessões do usuário (inclusive esta e as
 * de outros computadores); por isso, depois do sucesso, a sessão local é encerrada e o login é pedido de novo.
 * As senhas nunca são guardadas fora do formulário.
 */
export function AlterarSenhaDialog({
  open,
  onOpenChange,
  onSenhaAlterada,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Chamado após o sucesso — encerra a sessão local (as sessões já foram revogadas no servidor). */
  onSenhaAlterada: () => Promise<void> | void;
}) {
  const form = useForm<AlterarSenhaValores>({
    resolver: zodResolver(alterarSenhaSchema),
    defaultValues: VAZIO,
  });
  const errors = form.formState.errors;
  const [salvando, setSalvando] = useState(false);
  // Guarda síncrona contra duplo clique (o estado só muda no próximo render).
  const enviandoRef = useRef(false);

  useEffect(() => {
    if (open) form.reset(VAZIO);
  }, [open, form]);

  async function enviar(valores: AlterarSenhaValores) {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    setSalvando(true);
    try {
      await authApi.alterarSenha({ senhaAtual: valores.senhaAtual, novaSenha: valores.novaSenha });
      form.reset(VAZIO);
      onOpenChange(false);
      toast.success("Senha alterada. Entre novamente com a nova senha.");
      await onSenhaAlterada();
    } catch (error) {
      aplicarErrosDeCampo(error, form, CAMPOS_MAPEAVEIS);
      toast.error(mensagemDeErro(error, "Não foi possível alterar a senha."));
    } finally {
      enviandoRef.current = false;
      setSalvando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Alterar minha senha</DialogTitle>
          <DialogDescription>
            Depois de alterar, todas as sessões abertas com este usuário — neste e em outros
            computadores — são encerradas, e será preciso entrar de novo.
          </DialogDescription>
        </DialogHeader>
        <CorpoFormulario id="alterar-senha-form" onSubmit={form.handleSubmit(enviar)}>
          <Field id="senha-atual" label="Senha atual" obrigatorio erro={errors.senhaAtual?.message}>
            <Input
              id="senha-atual"
              type="password"
              autoComplete="current-password"
              {...form.register("senhaAtual")}
            />
          </Field>
          <Field
            id="senha-nova"
            label="Nova senha"
            obrigatorio
            hint={`Ao menos ${SENHA_ADMIN_MINIMA} caracteres.`}
            erro={errors.novaSenha?.message}
          >
            <Input
              id="senha-nova"
              type="password"
              autoComplete="new-password"
              {...form.register("novaSenha")}
            />
          </Field>
          <Field
            id="senha-nova-confirmacao"
            label="Confirmar nova senha"
            obrigatorio
            erro={errors.confirmacao?.message}
          >
            <Input
              id="senha-nova-confirmacao"
              type="password"
              autoComplete="new-password"
              {...form.register("confirmacao")}
            />
          </Field>
        </CorpoFormulario>
        <DialogFooter>
          <AcoesFormulario
            formId="alterar-senha-form"
            salvando={salvando}
            onCancelar={() => onOpenChange(false)}
            rotuloSalvar="Alterar senha"
            rotuloSalvando="Alterando…"
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
