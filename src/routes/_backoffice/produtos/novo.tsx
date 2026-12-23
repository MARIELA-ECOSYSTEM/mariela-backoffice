import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Page } from "@/components/layout/page";
import { ProdutoForm } from "@/components/produtos/produto-form";
import { SeletorVideo, VideoProduto } from "@/components/produtos/video/video-produto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFilaFotos } from "@/hooks/use-fila-fotos";
import { useCadastroProduto } from "@/hooks/use-cadastro-produto";
import { AvisoOperacaoPendente } from "@/components/common/aviso-operacao-pendente";
import type { ProdutoFormValues } from "@/schemas/produto.schema";
import type { Produto } from "@/types/produto";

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
function NovoProdutoPage() {
  const navigate = useNavigate();
  const [criado, setCriado] = useState<Produto | null>(null);
  const filaVideo = useFilaFotos({ imagensNaGaleria: 0, kind: "video" });
  const enviouRef = useRef(false);
  // Aquisições — mesma orquestração do cadastro dentro da aquisição (`useCadastroProduto`).
  const cadastro = useCadastroProduto({
    mensagemSucesso:
      "Produto criado com sucesso. Cadastre as cores para enviar as fotos de cada uma.",
    onCriado: (produto) => {
      if (filaVideo.fila.length === 0) {
        void navigate({ to: "/produtos/$id", params: { id: produto.id } });
        return;
      }
      setCriado(produto);
    },
  });
  const incerta = cadastro.incerta;

  async function enviar(values: ProdutoFormValues) {
    if (criado) return; // nunca cria o mesmo produto duas vezes
    await cadastro.enviar(values);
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
                enviando={cadastro.enviando}
                onTentarNovamente={cadastro.tentarNovamente}
                onDescartar={cadastro.descartarPendente}
              />
            ) : null}
            {/* Escondido (não desmontado) durante a pendência: os dados digitados voltam se a nova tentativa for recusada. */}
            <div hidden={Boolean(incerta)}>
              <ProdutoForm
                onSubmit={enviar}
                enviando={cadastro.enviando}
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
