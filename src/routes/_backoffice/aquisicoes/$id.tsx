import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { CheckCircle2, Image as ImageIcon, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { Page } from "@/components/layout/page";
import { ErrorState, TableSkeleton } from "@/components/common/states";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CabecalhoAquisicaoForm } from "@/components/aquisicoes/cabecalho-aquisicao-form";
import {
  ItemAquisicaoDialog,
  type ProdutoDoItem,
} from "@/components/aquisicoes/item-aquisicao-dialog";
import { AdicionarProdutoDialog } from "@/components/aquisicoes/adicionar-produto-dialog";
import {
  useAquisicao,
  useAtualizarCabecalhoAquisicao,
  useConfirmarAquisicao,
  useDescartarAquisicao,
  useRemoverItemAquisicao,
} from "@/hooks/use-aquisicoes";
import { useDefinirPrecoVenda } from "@/hooks/use-produtos";
import { mensagemDeErro } from "@/services/api/client";
import type { Aquisicao, ItemAquisicao } from "@/types/aquisicao";
import { formatarData, formatarDataHora, formatarMoeda } from "@/utils/format";

export const Route = createFileRoute("/_backoffice/aquisicoes/$id")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Aquisição — MARIELA Backoffice" },
      {
        name: "description",
        content: "Itens, custos, preços sugeridos e quantidades da aquisição.",
      },
    ],
  }),
  component: AquisicaoPage,
});

function Valor({ label, valor, destaque }: { label: string; valor: string; destaque?: boolean }) {
  return (
    <div>
      <p className="text-eyebrow">{label}</p>
      <p
        className={destaque ? "font-display text-2xl tabular-nums" : "mt-0.5 text-sm tabular-nums"}
      >
        {valor}
      </p>
    </div>
  );
}

/**
 * Aquisições (spec v3, seções 9–10) — editor e detalhe da aquisição. Rascunho: inclui/edita/remove itens, confirma
 * (uma transação no backend) ou descarta (A-3: só desvincula os produtos). Confirmada: continua editável pelas
 * quantidades-alvo e pelo custo/preço; o backend ajusta o estoque pela diferença e recusa reduzir abaixo do que saiu.
 */
function AquisicaoPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const consulta = useAquisicao(id);
  const atualizarCabecalho = useAtualizarCabecalhoAquisicao(id);
  const confirmar = useConfirmarAquisicao(id);
  const descartar = useDescartarAquisicao();
  const remover = useRemoverItemAquisicao(id);
  const aplicarPreco = useDefinirPrecoVenda();
  const [editandoCabecalho, setEditandoCabecalho] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const [editor, setEditor] = useState<{
    produto: ProdutoDoItem;
    item: ItemAquisicao | null;
  } | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [removendo, setRemovendo] = useState<ItemAquisicao | null>(null);

  if (consulta.isPending) return <TableSkeleton linhas={6} colunas={5} />;
  if (consulta.isError)
    return <ErrorState error={consulta.error} onRetry={() => void consulta.refetch()} />;
  const aquisicao: Aquisicao = consulta.data;
  const rascunho = aquisicao.situacao === "rascunho";

  async function aoFalhar(erro: unknown, padrao: string): Promise<never> {
    toast.error(mensagemDeErro(erro, padrao));
    await consulta.refetch();
    throw erro;
  }

  async function confirmarAquisicao() {
    try {
      await confirmar.mutateAsync(aquisicao.versao);
      toast.success("Aquisição confirmada: as peças entraram no estoque com o custo real.");
    } catch (erro) {
      await aoFalhar(erro, "Não foi possível confirmar a aquisição.");
    }
  }

  async function descartarRascunho() {
    try {
      await descartar.mutateAsync(aquisicao.id);
      toast.success("Rascunho descartado. Os produtos continuam cadastrados, sem estoque.");
      void navigate({ to: "/aquisicoes" });
    } catch (erro) {
      await aoFalhar(erro, "Não foi possível descartar o rascunho.");
    }
  }

  async function removerItem() {
    if (!removendo) return;
    try {
      await remover.mutateAsync({ produtoId: removendo.produtoId, versao: aquisicao.versao });
      toast.success(
        rascunho ? "Item removido do rascunho." : "Item removido; as peças saíram do estoque.",
      );
    } catch (erro) {
      await aoFalhar(erro, "Não foi possível remover o item.");
    }
  }

  async function aplicarPrecoSugerido(item: ItemAquisicao) {
    try {
      await aplicarPreco.mutateAsync({ id: item.produtoId, precoVenda: item.precoSugerido });
      toast.success(
        `Preço de venda de ${item.codProduto} definido em ${formatarMoeda(item.precoSugerido)}.`,
      );
      await consulta.refetch();
    } catch (erro) {
      toast.error(mensagemDeErro(erro, "Não foi possível aplicar o preço."));
    }
  }

  return (
    <Page
      titulo={`Aquisição ${aquisicao.codAquisicao}`}
      breadcrumbs={[
        { label: "Catálogo" },
        { label: "Aquisições", to: "/aquisicoes" },
        { label: aquisicao.codAquisicao },
      ]}
      descricao={
        rascunho
          ? "Rascunho: nada entrou no estoque. Confirme quando todos os produtos estiverem lançados."
          : `Confirmada em ${formatarDataHora(aquisicao.confirmadaEm)}. Alterações ajustam o estoque pela diferença.`
      }
      acoes={
        <>
          <Button variant="outline" onClick={() => setEditandoCabecalho(true)}>
            <Pencil aria-hidden className="size-4" /> Dados da compra
          </Button>
          {rascunho ? (
            <>
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => setDescartando(true)}
              >
                <Trash2 aria-hidden className="size-4" /> Descartar
              </Button>
              <Button onClick={() => setConfirmando(true)} disabled={aquisicao.itens.length === 0}>
                <CheckCircle2 aria-hidden className="size-4" /> Confirmar
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <div className="space-y-6">
        <Card className="shadow-card">
          <CardContent className="grid gap-5 pt-6 sm:grid-cols-3 lg:grid-cols-6">
            <Valor label="Situação" valor={rascunho ? "Rascunho" : "Confirmada"} />
            <Valor label="Data" valor={formatarData(aquisicao.data)} />
            <Valor
              label="Local"
              valor={`${aquisicao.local} · ${aquisicao.cidade}/${aquisicao.uf}`}
            />
            <Valor
              label="Produtos / peças"
              valor={`${aquisicao.quantidadeProdutos} / ${aquisicao.quantidadeUnidades}`}
            />
            <Valor label="Mercadorias" valor={formatarMoeda(aquisicao.totalMercadorias)} />
            <Valor label="Operacional" valor={formatarMoeda(aquisicao.valorOperacional)} />
            <Valor
              label="Desembolso total"
              valor={formatarMoeda(aquisicao.desembolsoTotal)}
              destaque
            />
            <Valor label="Receita potencial" valor={formatarMoeda(aquisicao.receitaPotencial)} />
            {aquisicao.observacao ? (
              <div className="sm:col-span-3 lg:col-span-4">
                <p className="text-eyebrow">Observação</p>
                <p className="mt-0.5 text-sm">{aquisicao.observacao}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle className="font-display text-xl">Produtos</CardTitle>
            <Button size="sm" onClick={() => setAdicionando(true)}>
              <Plus aria-hidden className="size-4" /> Adicionar produto
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {aquisicao.itens.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum produto lançado ainda.</p>
            ) : (
              aquisicao.itens.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:flex-row"
                  data-item={item.produtoId}
                >
                  <div className="size-20 shrink-0 overflow-hidden rounded-lg border border-border bg-card">
                    {item.foto ? (
                      <img
                        src={item.foto}
                        alt={item.nomeProduto}
                        className="size-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center bg-primary-soft/60 text-primary/60">
                        <ImageIcon aria-hidden className="size-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.produtoExiste === false ? (
                        <span className="font-medium">{item.nomeProduto}</span>
                      ) : (
                        <Link
                          to="/produtos/$id"
                          params={{ id: item.produtoId }}
                          className="font-medium text-primary hover:underline"
                        >
                          {item.nomeProduto}
                        </Link>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {item.codProduto} · {item.categoria}
                      </span>
                      {item.produtoExiste === false ? (
                        <Badge variant="outline">Produto excluído</Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <span>Custo {formatarMoeda(item.custoUnitario)}</span>
                      <span>
                        Sugerido <strong>{formatarMoeda(item.precoSugerido)}</strong>
                        {item.percentualAcrescimo !== null
                          ? ` (+${String(item.percentualAcrescimo).replace(".", ",")}%)`
                          : ""}
                      </span>
                      {item.precoVendaAtual != null ? (
                        <span className="text-muted-foreground">
                          Preço atual {formatarMoeda(item.precoVendaAtual)}
                        </span>
                      ) : null}
                      <span>
                        {item.quantidadeTotal} peça(s) · {formatarMoeda(item.custoTotal)}
                      </span>
                      {!rascunho && item.estoqueAtual != null ? (
                        <span className="text-muted-foreground">
                          Em estoque: {item.estoqueAtual}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {item.combinacoes.map((c) => (
                        <Badge
                          key={`${c.cor}|${c.tamanho}`}
                          variant="outline"
                          className="tabular-nums"
                        >
                          {c.cor} {c.tamanho} — {c.quantidade}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-start gap-2 sm:flex-col">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setEditor({
                          produto: {
                            id: item.produtoId,
                            codProduto: item.codProduto,
                            nome: item.nomeProduto,
                            categoria: item.categoria,
                          },
                          item,
                        })
                      }
                    >
                      <Pencil aria-hidden className="size-4" /> Editar
                    </Button>
                    {item.produtoExiste !== false && item.precoVendaAtual !== item.precoSugerido ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={aplicarPreco.isPending}
                        onClick={() => void aplicarPrecoSugerido(item)}
                      >
                        <Tag aria-hidden className="size-4" /> Aplicar preço sugerido
                      </Button>
                    ) : null}
                    {item.produtoExiste !== false ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => setRemovendo(item)}
                      >
                        <Trash2 aria-hidden className="size-4" /> Remover
                      </Button>
                    ) : null}
                  </div>
                </article>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={editandoCabecalho} onOpenChange={setEditandoCabecalho}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Dados da compra</DialogTitle>
          </DialogHeader>
          <CabecalhoAquisicaoForm
            aquisicao={aquisicao}
            enviando={atualizarCabecalho.isPending}
            rotuloEnviar="Salvar"
            onCancel={() => setEditandoCabecalho(false)}
            onSubmit={async (payload) => {
              try {
                await atualizarCabecalho.mutateAsync({ payload, versao: aquisicao.versao });
                toast.success("Dados da compra atualizados.");
                setEditandoCabecalho(false);
              } catch (erro) {
                await aoFalhar(erro, "Não foi possível salvar os dados da compra.");
              }
            }}
          />
        </DialogContent>
      </Dialog>

      <AdicionarProdutoDialog
        aberto={adicionando}
        onOpenChange={setAdicionando}
        idsNaAquisicao={aquisicao.itens.map((i) => i.produtoId)}
        onEscolhido={(produto) => setEditor({ produto, item: null })}
      />

      {editor ? (
        <ItemAquisicaoDialog
          key={editor.produto.id}
          aquisicao={aquisicao}
          produto={editor.produto}
          item={editor.item}
          aberto
          onOpenChange={(aberto) => {
            if (!aberto) setEditor(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmando}
        onOpenChange={setConfirmando}
        titulo="Confirmar a aquisição?"
        descricao={`${aquisicao.quantidadeUnidades} peça(s) de ${aquisicao.quantidadeProdutos} produto(s) entram no estoque agora, com o custo real informado.`}
        confirmarLabel="Confirmar aquisição"
        onConfirm={confirmarAquisicao}
      />
      <ConfirmDialog
        open={descartando}
        onOpenChange={setDescartando}
        titulo="Descartar o rascunho?"
        descricao="A aquisição é removida. Os produtos lançados continuam cadastrados, sem estoque e sem custo."
        confirmarLabel="Descartar"
        onConfirm={descartarRascunho}
      />
      <ConfirmDialog
        open={Boolean(removendo)}
        onOpenChange={(aberto) => {
          if (!aberto) setRemovendo(null);
        }}
        titulo={`Remover ${removendo?.codProduto ?? ""} da aquisição?`}
        descricao={
          rascunho
            ? "O produto continua cadastrado, sem estoque."
            : "As peças desta aquisição saem do estoque (é preciso que todas ainda estejam em estoque). O produto continua cadastrado."
        }
        confirmarLabel="Remover"
        onConfirm={removerItem}
      />
    </Page>
  );
}
