import { useState } from "react";
import { toast } from "sonner";
import { useCriarProduto } from "@/hooks/use-produtos";
import { mensagemDeErro } from "@/services/api/client";
import type { ProdutoFormValues } from "@/schemas/produto.schema";
import { ApiError } from "@/types/api";
import type { Produto } from "@/types/produto";
import {
  concluirOperacao,
  contextoOperacao,
  descartarOperacao,
  iniciarOperacao,
  operacaoPendente,
  type OperacaoPendente,
} from "@/utils/operacao-pendente";

/**
 * Fase 8.3 (DT-02) — UMA `idempotencyKey` por OPERAÇÃO de cadastro (mesmo registro de `operacao-pendente.ts`):
 *   - a chave nasce no primeiro envio e é reutilizada em toda nova tentativa da MESMA operação;
 *   - resultado incerto (timeout, rede, 502/503/504): a operação fica pendente com a chave e o payload FIXADOS — só
 *     "Tentar novamente" (o backend devolve o produto já criado, sem duplicar) ou o descarte explícito seguem;
 *   - erro definitivo (400, 409, 500…): nada foi criado; a operação é encerrada e o erro é relançado (o `ProdutoForm`
 *     aplica os erros de campo);
 *   - sucesso: a operação é encerrada; um novo cadastro independente usa chave nova.
 */
const CONTEXTO_CRIACAO = contextoOperacao.criarProduto();

function mensagemDeFalhaDoCadastro(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_CONFLICT") {
    return "Este cadastro já tinha sido registrado com outros dados, ou o produto criado foi excluído. Confira a lista de produtos antes de cadastrar de novo.";
  }
  return mensagemDeErro(error, "Não foi possível criar o produto.");
}

/**
 * Aquisições (spec v3, seção 9.1) — a orquestração ÚNICA do cadastro de produto, usada pela página Produtos e pelo
 * cadastro dentro da aquisição (mesmo `ProdutoForm`, mesmas validações, mesmo serviço). Quem usa decide só o destino
 * (`onCriado`) e a mensagem de sucesso.
 */
export function useCadastroProduto({
  onCriado,
  mensagemSucesso,
}: {
  onCriado: (produto: Produto) => void;
  mensagemSucesso: string;
}) {
  const criar = useCriarProduto();
  const [pendente, setPendente] = useState<OperacaoPendente<ProdutoFormValues> | null>(() =>
    operacaoPendente<ProdutoFormValues>(CONTEXTO_CRIACAO),
  );
  const incerta = pendente?.estado === "incerta" ? pendente : null;

  /** Envia a operação de cadastro. Em erro definitivo, relança (o `ProdutoForm` aplica os erros de campo). */
  async function enviar(values: ProdutoFormValues): Promise<void> {
    const operacao = iniciarOperacao(CONTEXTO_CRIACAO, values);
    if (!operacao) return; // envio desta operação ainda em andamento (duplo clique / simultâneo)
    try {
      const produto = await criar.mutateAsync({
        payload: operacao.payload,
        idempotencyKey: operacao.chave,
      });
      concluirOperacao(CONTEXTO_CRIACAO);
      setPendente(null);
      toast.success(mensagemSucesso);
      onCriado(produto);
    } catch (error) {
      if (concluirOperacao(CONTEXTO_CRIACAO, error) === "incerta") {
        setPendente(operacaoPendente<ProdutoFormValues>(CONTEXTO_CRIACAO));
        toast.error(
          "O servidor não confirmou o cadastro. Use “Tentar novamente” — não cadastre o produto de novo.",
        );
        return;
      }
      setPendente(null);
      toast.error(mensagemDeFalhaDoCadastro(error));
      throw error;
    }
  }

  function tentarNovamente(): void {
    if (!incerta) return;
    // Reenvia a MESMA operação (mesma chave, mesmo corpo). Erro definitivo já foi avisado por toast.
    enviar(incerta.payload).catch(() => undefined);
  }

  function descartarPendente(): void {
    descartarOperacao(CONTEXTO_CRIACAO);
    setPendente(null);
  }

  return { enviar, tentarNovamente, descartarPendente, incerta, enviando: criar.isPending };
}
