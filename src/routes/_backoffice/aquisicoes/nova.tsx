import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Page } from "@/components/layout/page";
import { Card, CardContent } from "@/components/ui/card";
import { AvisoOperacaoPendente } from "@/components/common/aviso-operacao-pendente";
import { CabecalhoAquisicaoForm } from "@/components/aquisicoes/cabecalho-aquisicao-form";
import { useCriarAquisicao } from "@/hooks/use-aquisicoes";
import { mensagemDeErro } from "@/services/api/client";
import type { CabecalhoAquisicaoPayload } from "@/types/aquisicao";
import {
  concluirOperacao,
  contextoOperacao,
  descartarOperacao,
  iniciarOperacao,
  operacaoPendente,
  type OperacaoPendente,
} from "@/utils/operacao-pendente";

export const Route = createFileRoute("/_backoffice/aquisicoes/nova")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Nova aquisição — MARIELA Backoffice" },
      { name: "description", content: "Registro de uma nova compra de mercadoria." },
    ],
  }),
  component: NovaAquisicaoPage,
});

const CONTEXTO = contextoOperacao.criarAquisicao();

/**
 * Aquisições — cria o RASCUNHO (nenhum estoque). Mesma disciplina de idempotência do cadastro de produto: uma chave
 * por operação, reutilizada em toda nova tentativa; resultado incerto fica pendente até "Tentar novamente" ou descarte.
 */
function NovaAquisicaoPage() {
  const navigate = useNavigate();
  const criar = useCriarAquisicao();
  const [pendente, setPendente] = useState<OperacaoPendente<CabecalhoAquisicaoPayload> | null>(() =>
    operacaoPendente<CabecalhoAquisicaoPayload>(CONTEXTO),
  );
  const incerta = pendente?.estado === "incerta" ? pendente : null;

  async function enviar(payload: CabecalhoAquisicaoPayload) {
    const operacao = iniciarOperacao(CONTEXTO, payload);
    if (!operacao) return;
    try {
      const aquisicao = await criar.mutateAsync({
        payload: operacao.payload,
        idempotencyKey: operacao.chave,
      });
      concluirOperacao(CONTEXTO);
      setPendente(null);
      toast.success(`Rascunho ${aquisicao.codAquisicao} criado. Adicione os produtos.`);
      void navigate({ to: "/aquisicoes/$id", params: { id: aquisicao.id } });
    } catch (erro) {
      if (concluirOperacao(CONTEXTO, erro) === "incerta") {
        setPendente(operacaoPendente<CabecalhoAquisicaoPayload>(CONTEXTO));
        toast.error(
          "O servidor não confirmou a criação. Use “Tentar novamente” — não crie a aquisição de novo.",
        );
        return;
      }
      setPendente(null);
      toast.error(mensagemDeErro(erro, "Não foi possível criar a aquisição."));
      throw erro;
    }
  }

  return (
    <Page
      titulo="Nova aquisição"
      breadcrumbs={[
        { label: "Catálogo" },
        { label: "Aquisições", to: "/aquisicoes" },
        { label: "Nova" },
      ]}
      descricao="Informe os dados da compra. Os produtos entram no estoque só quando a aquisição for confirmada."
    >
      <div className="max-w-3xl space-y-4">
        {incerta ? (
          <AvisoOperacaoPendente
            resumo={`Aquisição em ${incerta.payload.local} (${incerta.payload.data})`}
            enviando={criar.isPending}
            onTentarNovamente={() => void enviar(incerta.payload).catch(() => undefined)}
            onDescartar={() => {
              descartarOperacao(CONTEXTO);
              setPendente(null);
            }}
          />
        ) : null}
        <Card className="shadow-card" hidden={Boolean(incerta)}>
          <CardContent className="pt-6">
            <CabecalhoAquisicaoForm
              enviando={criar.isPending}
              rotuloEnviar="Criar rascunho"
              onSubmit={enviar}
              onCancel={() => void navigate({ to: "/aquisicoes" })}
            />
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}
