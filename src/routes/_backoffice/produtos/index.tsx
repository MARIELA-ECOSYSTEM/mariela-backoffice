import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Page } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { BuscaInput, Paginacao } from "@/components/common/data-toolbar";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, ErrorState } from "@/components/common/states";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { PainelFiltros } from "@/components/filtros/painel-filtros";
import { PromocaoDialog } from "@/components/produtos/promocao-dialog";
import { ProdutoCard, ProdutoCardSkeleton } from "@/components/produtos/produto-card";
import { useExcluirProduto, useExcluirProdutosEmLote, useProdutos } from "@/hooks/use-produtos";
import { useConfiguracoes } from "@/hooks/use-configuracoes";
import { useCampanhas, useColecoes, useFornecedores } from "@/hooks/use-cadastros";
import { useFiltrosFacetados } from "@/hooks/use-filtros-facetados";
import {
  opcoesDe,
  opcoesDeValores,
  type GrupoFacetaDef,
  type SelecaoFacetas,
} from "@/lib/filtros/facetas";
import {
  APTOS_EXCLUSAO,
  COM_ESTOQUE,
  EH_NOVIDADE,
  EM_PROMOCAO,
  FACETAS_PRODUTO,
  SEM_ESTOQUE,
  SEM_NOVIDADE,
  SEM_PROMOCAO,
} from "@/lib/filtros/produtos-facetas";
import { mensagemDeErro } from "@/services/api/client";
import { ApiError } from "@/types/api";
import type {
  OrdenarProdutoPor,
  Ordem,
  Produto,
  ProdutoFiltros,
  ResultadoExclusaoEmLote,
} from "@/types/produto";
import { aptoParaExclusaoEm, situacaoExclusao } from "@/utils/produto";
import { formatarData } from "@/utils/format";

/** Aquisições — `?estoque=aptos_exclusao` (link do Dashboard) pré-seleciona a faceta de estoque. */
const VALORES_ESTOQUE = [COM_ESTOQUE, SEM_ESTOQUE, APTOS_EXCLUSAO] as const;
type BuscaProdutos = { estoque?: (typeof VALORES_ESTOQUE)[number] };

/** O backend aceita no máximo 25 ids por chamada (uma transação por produto). */
const LOTE_EXCLUSAO = 25;

export const Route = createFileRoute("/_backoffice/produtos/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Produtos — MARIELA Backoffice" },
      {
        name: "description",
        content: "Catálogo visual de produtos com fotos, preços, promoções e estoque.",
      },
      { property: "og:title", content: "Produtos — MARIELA Backoffice" },
      {
        property: "og:description",
        content: "Catálogo visual de produtos com fotos, preços, promoções e estoque.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): BuscaProdutos => {
    const estoque = VALORES_ESTOQUE.find((valor) => valor === search["estoque"]);
    return estoque ? { estoque } : {};
  },
  component: ProdutosPage,
});

const POR_PAGINA = 20;

type OrdenacaoValor =
  | "nome-asc"
  | "nome-desc"
  | "recentes"
  | "preco-desc"
  | "preco-asc"
  | "estoque-desc"
  | "estoque-asc";

const ORDENACOES: {
  valor: OrdenacaoValor;
  label: string;
  campo: OrdenarProdutoPor;
  ordem: Ordem;
}[] = [
  { valor: "nome-asc", label: "Nome A-Z", campo: "nome", ordem: "asc" },
  { valor: "nome-desc", label: "Nome Z-A", campo: "nome", ordem: "desc" },
  { valor: "recentes", label: "Mais recentes", campo: "criadoEm", ordem: "desc" },
  { valor: "preco-desc", label: "Maior preço", campo: "precoVenda", ordem: "desc" },
  { valor: "preco-asc", label: "Menor preço", campo: "precoVenda", ordem: "asc" },
  { valor: "estoque-desc", label: "Maior estoque", campo: "quantidadeTotal", ordem: "desc" },
  { valor: "estoque-asc", label: "Menor estoque", campo: "quantidadeTotal", ordem: "asc" },
];

function ProdutosPage() {
  const navigate = useNavigate();
  const { estoque: estoqueInicial } = Route.useSearch();
  const [busca, setBusca] = useState("");
  const [ordenacao, setOrdenacao] = useState<OrdenacaoValor>("nome-asc");
  const [pagina, setPagina] = useState(1);

  const [produtoPromocao, setProdutoPromocao] = useState<Produto | null>(null);
  const [produtoExclusao, setProdutoExclusao] = useState<Produto | null>(null);

  const { data: configuracoes } = useConfiguracoes();
  const { data: colecoes } = useColecoes();
  const { data: campanhas } = useCampanhas();
  const { data: fornecedores } = useFornecedores();
  const excluir = useExcluirProduto();
  const excluirEmLote = useExcluirProdutosEmLote();
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [confirmandoLote, setConfirmandoLote] = useState(false);
  const [relatorioLote, setRelatorioLote] = useState<ResultadoExclusaoEmLote | null>(null);

  // Seleção das facetas é enviada à camada de dados: os counts NÃO são
  // calculados sobre a página atual, e sim devolvidos em `facets`.
  const [selecao, setSelecao] = useState<SelecaoFacetas>(() =>
    estoqueInicial ? { [FACETAS_PRODUTO.estoque]: [estoqueInicial] } : {},
  );

  const filtros = useMemo<ProdutoFiltros>(() => {
    const opcao = ORDENACOES.find((item) => item.valor === ordenacao) ?? ORDENACOES[0]!;
    return {
      busca: busca || undefined,
      ordenarPor: opcao.campo,
      ordem: opcao.ordem,
      facetas: selecao,
    };
  }, [busca, ordenacao, selecao]);

  const { data, isPending, isError, error, refetch, isFetching } = useProdutos(filtros);
  const produtos = useMemo(() => data?.produtos ?? [], [data?.produtos]);

  const grupos = useMemo<GrupoFacetaDef<Produto>[]>(
    () => [
      {
        id: FACETAS_PRODUTO.categorias,
        label: "Categoria",
        opcoes: opcoesDeValores(configuracoes?.categorias),
        corresponde: (produto, valor) => produto.categoria === valor,
        placeholderBusca: "Buscar categoria…",
      },
      {
        id: FACETAS_PRODUTO.colecoes,
        label: "Coleção",
        opcoes: opcoesDe(colecoes),
        corresponde: (produto, valor) => produto.colecaoId === valor,
        placeholderBusca: "Buscar coleção…",
      },
      {
        id: FACETAS_PRODUTO.campanhas,
        label: "Campanha",
        opcoes: opcoesDe(campanhas),
        corresponde: (produto, valor) => produto.campanhaId === valor,
        placeholderBusca: "Buscar campanha…",
      },
      {
        id: FACETAS_PRODUTO.fornecedores,
        label: "Fornecedor",
        opcoes: opcoesDe(fornecedores),
        corresponde: (produto, valor) => produto.fornecedorId === valor,
        placeholderBusca: "Buscar fornecedor…",
      },
      {
        id: FACETAS_PRODUTO.estoque,
        label: "Estoque",
        opcoes: [
          { valor: COM_ESTOQUE, label: "Com estoque" },
          { valor: SEM_ESTOQUE, label: "Sem estoque" },
          { valor: APTOS_EXCLUSAO, label: "Aptos à exclusão" },
        ],
        corresponde: (produto, valor) => {
          if (valor === COM_ESTOQUE) return produto.quantidadeTotal > 0;
          if (valor === APTOS_EXCLUSAO) {
            const apto = aptoParaExclusaoEm(produto);
            return apto !== null && apto.getTime() <= Date.now();
          }
          return produto.quantidadeTotal === 0;
        },
      },
      {
        id: FACETAS_PRODUTO.promocao,
        label: "Promoção",
        opcoes: [
          { valor: EM_PROMOCAO, label: "Em promoção" },
          { valor: SEM_PROMOCAO, label: "Sem promoção" },
        ],
        corresponde: (produto, valor) =>
          valor === EM_PROMOCAO ? produto.ehPromocao : !produto.ehPromocao,
      },
      {
        id: FACETAS_PRODUTO.novidade,
        label: "Novidade",
        opcoes: [
          { valor: EH_NOVIDADE, label: "Novidades" },
          { valor: SEM_NOVIDADE, label: "Não novidades" },
        ],
        corresponde: (produto, valor) =>
          valor === EH_NOVIDADE ? produto.ehNovidade : !produto.ehNovidade,
      },
    ],
    [configuracoes?.categorias, colecoes, campanhas, fornecedores],
  );

  const filtragem = useFiltrosFacetados({
    itens: produtos,
    grupos,
    facetasExternas: data?.facets,
    selecao,
    onSelecaoChange: setSelecao,
  });
  // A lista já vem filtrada pela camada de dados.
  const visiveisTotal = produtos;

  // Busca, ordenação ou filtros mudaram: volta para a primeira página.
  useEffect(() => {
    setPagina(1);
  }, [filtros]);

  const total = visiveisTotal.length;
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * POR_PAGINA;
  // Recorte local por página; ao conectar a API real basta enviar page/limit.
  const visiveis = visiveisTotal.slice(inicio, inicio + POR_PAGINA);

  const temFiltros = Boolean(busca) || filtragem.temSelecao;

  function limparFiltros() {
    setBusca("");
    filtragem.limparTudo();
  }

  async function confirmarExclusao() {
    if (!produtoExclusao) return;
    try {
      await excluir.mutateAsync(produtoExclusao.id);
      toast.success("Produto excluído. O histórico de vendas continua com a foto preservada.");
    } catch (err) {
      toast.error(mensagemDeBloqueio(err));
      throw err;
    }
  }

  function alternarSelecao(produto: Produto, marcado: boolean) {
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (marcado) novo.add(produto.id);
      else novo.delete(produto.id);
      return novo;
    });
  }

  const aptosNaLista = visiveisTotal.filter((produto) => situacaoExclusao(produto)?.apto);

  /** Exclui em blocos de 25 (sequenciais); o relatório soma os blocos com os motivos de cada bloqueio. */
  async function excluirSelecionados() {
    const ids = [...selecionados];
    const total: ResultadoExclusaoEmLote = {
      solicitados: ids.length,
      excluidos: 0,
      bloqueados: [],
    };
    try {
      for (let i = 0; i < ids.length; i += LOTE_EXCLUSAO) {
        const parcial = await excluirEmLote.mutateAsync(ids.slice(i, i + LOTE_EXCLUSAO));
        total.excluidos += parcial.excluidos;
        total.bloqueados.push(...parcial.bloqueados);
      }
    } catch (err) {
      toast.error(
        mensagemDeErro(err, "A exclusão em lote foi interrompida. Confira o relatório e a lista."),
      );
    }
    setSelecionados(new Set(total.bloqueados.map((b) => b.id)));
    setRelatorioLote(total);
  }

  return (
    <Page
      titulo="Produtos"
      breadcrumbs={[{ label: "Catálogo" }, { label: "Produtos" }]}
      descricao="Catálogo visual do acervo: fotos, preços vigentes, promoções e disponibilidade."
      acoes={
        <Button onClick={() => void navigate({ to: "/produtos/novo" })}>
          <Plus aria-hidden className="size-4" /> Novo produto
        </Button>
      }
    >
      <PainelFiltros
        grupos={filtragem.grupos}
        totalSelecionados={filtragem.totalSelecionados}
        onAlternar={filtragem.alternar}
        onLimparGrupo={filtragem.limparGrupo}
        onLimparTudo={limparFiltros}
        resultado={
          <span className="text-sm text-muted-foreground">{total} produto(s) encontrado(s)</span>
        }
        cabecalho={
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <BuscaInput
              valor={busca}
              onValorChange={setBusca}
              placeholder="Buscar por código (PROD-0001), nome ou categoria…"
              ariaLabel="Buscar por código, nome ou categoria"
            />
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:justify-end">
              {selecionados.size > 0 ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setSelecionados(new Set())}>
                    Limpar seleção
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => setConfirmandoLote(true)}>
                    <Trash2 aria-hidden className="size-4" /> Excluir {selecionados.size}{" "}
                    selecionado(s)
                  </Button>
                </>
              ) : aptosNaLista.length > 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSelecionados(new Set(aptosNaLista.map((produto) => produto.id)))
                  }
                >
                  Selecionar {aptosNaLista.length} apto(s) à exclusão
                </Button>
              ) : null}
              <Select
                value={ordenacao}
                onValueChange={(valor) => setOrdenacao(valor as OrdenacaoValor)}
              >
                <SelectTrigger aria-label="Ordenar por" className="h-10 w-52">
                  <SelectValue placeholder="Ordenar" />
                </SelectTrigger>
                <SelectContent>
                  {ORDENACOES.map((opcao) => (
                    <SelectItem key={opcao.valor} value={opcao.valor}>
                      {opcao.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        }
      />

      {isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 10 }).map((_, indice) => (
            <ProdutoCardSkeleton key={indice} />
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : total === 0 ? (
        <EmptyState
          titulo="Nenhum produto encontrado"
          descricao={
            temFiltros
              ? "Não encontramos produtos para os filtros selecionados."
              : "Cadastre o primeiro produto do catálogo Mariela."
          }
          acao={
            temFiltros ? (
              <Button variant="outline" onClick={limparFiltros}>
                Limpar filtros
              </Button>
            ) : (
              <Button onClick={() => void navigate({ to: "/produtos/novo" })}>Novo produto</Button>
            )
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {visiveis.map((produto) => (
              <ProdutoCard
                key={produto.id}
                produto={produto}
                onExcluir={setProdutoExclusao}
                onPromocao={setProdutoPromocao}
                selecionado={selecionados.has(produto.id)}
                onSelecionar={alternarSelecao}
              />
            ))}
          </div>

          <Paginacao
            pagina={paginaAtual}
            totalPaginas={totalPaginas}
            total={total}
            rotulo="produto(s)"
            onPaginaChange={setPagina}
            extra={isFetching ? <Badge variant="outline">Atualizando…</Badge> : null}
          />
        </div>
      )}

      {produtoPromocao ? (
        <PromocaoDialog
          produto={produtoPromocao}
          open={produtoPromocao !== null}
          onOpenChange={(aberto) => {
            if (!aberto) setProdutoPromocao(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={produtoExclusao !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setProdutoExclusao(null);
        }}
        titulo="Excluir produto"
        descricao={`Excluir definitivamente "${produtoExclusao?.nome ?? ""}"? Só é permitido com o estoque zerado há 7 dias. As vendas e movimentações antigas continuam com o nome e a foto preservados.`}
        confirmarLabel="Excluir"
        onConfirm={() => confirmarExclusao()}
      />

      <ConfirmDialog
        open={confirmandoLote}
        onOpenChange={setConfirmandoLote}
        titulo={`Excluir ${selecionados.size} produto(s)?`}
        descricao="Cada produto é verificado no servidor (estoque zerado há 7 dias, fora de rascunho de aquisição). Os que não puderem ser excluídos aparecem no relatório com o motivo."
        confirmarLabel="Excluir selecionados"
        onConfirm={excluirSelecionados}
      />

      <Dialog
        open={relatorioLote !== null}
        onOpenChange={(aberto) => (aberto ? null : setRelatorioLote(null))}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Resultado da exclusão</DialogTitle>
            <DialogDescription>
              {relatorioLote
                ? `${relatorioLote.excluidos} de ${relatorioLote.solicitados} produto(s) excluído(s); ${relatorioLote.bloqueados.length} bloqueado(s).`
                : null}
            </DialogDescription>
          </DialogHeader>
          {relatorioLote?.bloqueados.length ? (
            <ul className="divide-y divide-border rounded-md border border-border text-sm">
              {relatorioLote.bloqueados.map((bloqueio) => (
                <li key={bloqueio.id} className="p-3">
                  <p className="font-medium">
                    {bloqueio.codProduto ?? bloqueio.id} {bloqueio.nome ? `— ${bloqueio.nome}` : ""}
                  </p>
                  <p className="text-muted-foreground">{bloqueio.mensagem}</p>
                </li>
              ))}
            </ul>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setRelatorioLote(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

/** Mensagem do bloqueio de exclusão vinda do backend, com a data em que fica apto (prazo dos 7 dias). */
function mensagemDeBloqueio(err: unknown): string {
  const base = mensagemDeErro(err, "Não foi possível excluir o produto.");
  if (
    err instanceof ApiError &&
    err.detalhes?.["motivo"] === "PRAZO_NAO_CUMPRIDO" &&
    typeof err.detalhes["aptoEm"] === "string"
  ) {
    return `${base} Poderá ser excluído a partir de ${formatarData(err.detalhes["aptoEm"])}.`;
  }
  return base;
}
