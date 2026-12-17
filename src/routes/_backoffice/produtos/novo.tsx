import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Page } from "@/components/layout/page";
import { ProdutoForm } from "@/components/produtos/produto-form";
import { SeletorVideo, VideoProduto } from "@/components/produtos/video/video-produto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFilaFotos } from "@/hooks/use-fila-fotos";
import { useCriarProduto } from "@/hooks/use-produtos";
import { AvisoOperacaoPendente } from "@/components/common/aviso-operacao-pendente";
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

export const Route = createFileRoute("/_backoffice/produtos/novo")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Novo produto — MARIELA Backoffice" },
      { name: "description", content: "Cadastro de um novo produto no catálogo Mariela." },
      { property: "og:title", content: "Novo produto — MARIELA Backoffice" },
      { property: "og:description", content: "Cadastro de um novo produto no catálogo Mariela." },
    ],
  }),
  component: NovoProdutoPage,
});

/**
 * Cadastro do produto. Fase 7 — as FOTOS pertencem às cores (variantes), que só existem depois do cadastro: elas são
 * enviadas na galeria de cada cor, na edição do produto. O VÍDEO (do produto) pode ser escolhido ANTES de salvar (só
 * seleção): ao criar, 1) o produto é criado UMA vez; 2) com o id confirmado, o vídeo escolhido é enviado. Se o
 * cadastro falhar, nada é enviado (a seleção continua). Se o vídeo falhar, o produto NÃO é criado de novo: a tela
 * passa a ser o vídeo do produto já criado, onde ele pode ser reenviado.
 */
/**
 * Fase 8.3 (DT-02) — UMA `idempotencyKey` por OPERAÇÃO de cadastro (mesmo registro de `operacao-pendente.ts` usado no
 * estoque e no caixa):
 *   - a chave nasce no primeiro envio e é reutilizada em toda nova tentativa da MESMA operação;
 *   - resultado incerto (timeout, rede, 502/503/504): a operação fica pendente com a chave e o payload FIXADOS — o
 *     formulário dá lugar ao aviso, e só "Tentar novamente" (mesma chave e mesmo corpo: o backend devolve o produto já
 *     criado, sem duplicar) ou o descarte explícito seguem; a pendência sobrevive a sair e voltar a esta tela;
 *   - erro definitivo (400, 409, 500…): nada foi criado; a operação é encerrada e o próximo envio é uma operação nova;
 *   - sucesso: a operação é encerrada; um novo cadastro independente usa chave nova.
 * Duplo clique e envios simultâneos não geram segunda requisição: `iniciarOperacao` devolve `null` enquanto a operação
 * está em andamento (além da guarda síncrona do `ProdutoForm`). A chave nunca aparece na interface.
 */
const CONTEXTO_CRIACAO = contextoOperacao.criarProduto();

function mensagemDeFalhaDoCadastro(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_CONFLICT") {
    return "Este cadastro já tinha sido registrado com outros dados, ou o produto criado foi excluído. Confira a lista de produtos antes de cadastrar de novo.";
  }
  return mensagemDeErro(error, "Não foi possível criar o produto.");
}

function NovoProdutoPage() {
  const navigate = useNavigate();
  const criar = useCriarProduto();
  const [criado, setCriado] = useState<Produto | null>(null);
  const filaVideo = useFilaFotos({ imagensNaGaleria: 0, kind: "video" });
  const enviouRef = useRef(false);
  const [pendente, setPendente] = useState<OperacaoPendente<ProdutoFormValues> | null>(() =>
    operacaoPendente<ProdutoFormValues>(CONTEXTO_CRIACAO),
  );
  const incerta = pendente?.estado === "incerta" ? pendente : null;

  /** Envia a operação de cadastro. Em erro definitivo, relança (o `ProdutoForm` aplica os erros de campo). */
  async function enviar(values: ProdutoFormValues) {
    if (criado) return; // nunca cria o mesmo produto duas vezes
    const operacao = iniciarOperacao(CONTEXTO_CRIACAO, values);
    if (!operacao) return; // envio desta operação ainda em andamento (duplo clique / simultâneo)
    try {
      const produto = await criar.mutateAsync({
        payload: operacao.payload,
        idempotencyKey: operacao.chave,
      });
      concluirOperacao(CONTEXTO_CRIACAO);
      setPendente(null);
      toast.success(
        "Produto criado com sucesso. Cadastre as cores para enviar as fotos de cada uma.",
      );
      if (filaVideo.fila.length === 0) {
        void navigate({ to: "/produtos/$id", params: { id: produto.id } });
        return;
      }
      setCriado(produto);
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

  function tentarNovamente() {
    if (!incerta) return;
    // Reenvia a MESMA operação (mesma chave, mesmo corpo). Erro definitivo já foi avisado por toast.
    enviar(incerta.payload).catch(() => undefined);
  }

  function descartarPendente() {
    descartarOperacao(CONTEXTO_CRIACAO);
    setPendente(null);
  }

  // Produto confirmado pelo backend: só agora o vídeo escolhido é enviado (uma vez, por decisão do operador).
  useEffect(() => {
    if (criado && !enviouRef.current) {
      enviouRef.current = true;
      void filaVideo.enviarTodos(criado.id);
    }
  }, [criado, filaVideo]);

  return (
    <Page
      titulo="Novo produto"
      breadcrumbs={[
        { label: "Catálogo" },
        { label: "Produtos", to: "/produtos" },
        { label: "Novo" },
      ]}
      descricao="O cadastro inicial não cria estoque. Depois de salvar, adicione as variantes por cor, os tamanhos e as fotos de cada cor."
    >
      <div className="max-w-4xl space-y-6">
        {criado ? (
          <>
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
            >
              <p className="flex items-center gap-2 text-sm">
                <CheckCircle2 aria-hidden className="size-4 text-success" />
                Produto <strong>{criado.nome}</strong> criado. O vídeo escolhido está sendo enviado.
              </p>
              <Button asChild size="sm">
                <Link to="/produtos/$id" params={{ id: criado.id }}>
                  Ver produto <ArrowRight aria-hidden className="size-4" />
                </Link>
              </Button>
            </div>
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="font-display text-xl">Vídeo</CardTitle>
              </CardHeader>
              <CardContent>
                <VideoProduto produto={criado} fila={filaVideo} />
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            {incerta ? (
              <AvisoOperacaoPendente
                resumo={`Cadastro do produto “${incerta.payload.nome}”`}
                enviando={criar.isPending}
                onTentarNovamente={tentarNovamente}
                onDescartar={descartarPendente}
              />
            ) : null}
            {/* Escondido (não desmontado) durante a pendência: os dados digitados voltam se a nova tentativa for recusada. */}
            <div hidden={Boolean(incerta)}>
              <ProdutoForm
                onSubmit={enviar}
                enviando={criar.isPending}
                onCancel={() => void navigate({ to: "/produtos" })}
                secaoExtra={
                  <>
                    <Card className="shadow-card">
                      <CardHeader>
                        <CardTitle className="font-display text-xl">Fotos</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <p className="text-sm text-muted-foreground">
                          Cada cor do produto tem a sua galeria de fotos. Depois de criar o produto,
                          cadastre as cores e envie as fotos de cada uma na edição do produto.
                        </p>
                      </CardContent>
                    </Card>
                    <Card className="shadow-card">
                      <CardHeader>
                        <CardTitle className="font-display text-xl">Vídeo</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        <p className="text-xs text-muted-foreground">
                          O vídeo escolhido aqui é enviado depois que o produto for criado.
                        </p>
                        <SeletorVideo
                          fila={filaVideo}
                          produtoId={null}
                          substituiMidiaId={null}
                          rotulo="Selecionar vídeo"
                        />
                      </CardContent>
                    </Card>
                  </>
                }
              />
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
