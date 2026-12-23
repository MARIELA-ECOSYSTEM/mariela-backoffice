import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownCircle, ArrowUpCircle, Loader2 } from "lucide-react";
import { Page } from "@/components/layout/page";
import { Paginacao } from "@/components/common/data-toolbar";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useEstoque, useMovimentacoesEstoque } from "@/hooks/use-estoque";
import type {
  FiltrosMovimentacoes,
  MovimentacaoEstoque,
  OrigemMovimentacaoEstoque,
  TipoMovimentacaoEstoque,
} from "@/types/estoque";
import { formatarDataHora } from "@/utils/format";

export const Route = createFileRoute("/_backoffice/estoque/movimentacoes")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Histórico de movimentações — MARIELA Backoffice" },
      { name: "description", content: "Histórico das entradas e saídas de estoque." },
    ],
  }),
  component: MovimentacoesEstoquePage,
});

/** Itens por página (o backend aceita até 100). */
const POR_PAGINA = 20;
/** Valor do Select que representa "sem filtro" (o Radix não aceita valor vazio). */
const TODOS = "__todos__";

const ROTULO_ORIGEM: Record<OrigemMovimentacaoEstoque, string> = {
  manual: "Manual",
  venda: "Venda",
  cancelamento: "Cancelamento / devolução",
  abertura: "Abertura de estoque",
  aquisicao: "Aquisição",
  aquisicao_ajuste: "Ajuste de aquisição",
  cadastro: "Abertura de estoque (legado)",
};

const ROTULO_TIPO: Record<TipoMovimentacaoEstoque, string> = {
  entrada: "Entrada",
  saida: "Saída",
};

type Filtros = Omit<FiltrosMovimentacoes, "page" | "limit">;

/** Nomes legíveis a partir do resumo de estoque (`GET /estoque`) — o ledger só guarda os ids. */
interface Catalogo {
  produtos: Map<
    string,
    {
      nome: string;
      codProduto: string;
      cores: Map<string, { cor: string; tamanhos: Map<string, string> }>;
    }
  >;
}

/**
 * Fase 8.3 (F-05) — histórico SOMENTE LEITURA do ledger de estoque (`GET /estoque/movimentacoes`, ADMIN). Mostra só o
 * que a API devolve: data, tipo, quantidade, saldo resultante, origem, motivo e a venda de origem. Produto, cor e
 * tamanho chegam como ids e são nomeados pelo resumo de estoque; um id que não está mais no catálogo (produto
 * excluído) usa o snapshot gravado na movimentação (Aquisições) ou aparece como indisponível — nada é inventado. Não há edição nem exclusão de movimentações.
 */
function MovimentacoesEstoquePage() {
  const [filtros, setFiltros] = useState<Filtros>({});
  const [pagina, setPagina] = useState(1);
  const consulta = useMovimentacoesEstoque({ ...filtros, page: pagina, limit: POR_PAGINA });
  const catalogoConsulta = useEstoque({});

  const catalogo = useMemo<Catalogo>(() => {
    const produtos: Catalogo["produtos"] = new Map();
    for (const item of catalogoConsulta.data ?? []) {
      produtos.set(item.produtoId, {
        nome: item.nome,
        codProduto: item.codProduto,
        cores: new Map(
          item.cores.map((cor) => [
            cor.varianteId,
            { cor: cor.cor, tamanhos: new Map(cor.tamanhos.map((t) => [t.id, t.tamanho])) },
          ]),
        ),
      });
    }
    return { produtos };
  }, [catalogoConsulta.data]);

  const produtoSelecionado = filtros.produtoId
    ? catalogo.produtos.get(filtros.produtoId)
    : undefined;
  const corSelecionada =
    produtoSelecionado && filtros.varianteId
      ? produtoSelecionado.cores.get(filtros.varianteId)
      : undefined;

  /** Qualquer mudança de filtro volta à primeira página. */
  function alterar(parcial: Filtros) {
    setFiltros((atual) => {
      const novo: Filtros = { ...atual, ...parcial };
      for (const chave of Object.keys(novo) as (keyof Filtros)[]) {
        if (!novo[chave]) delete novo[chave];
      }
      return novo;
    });
    setPagina(1);
  }

  const temFiltros = Object.keys(filtros).length > 0;
  const dados = consulta.data;

  return (
    <Page
      titulo="Histórico de movimentações"
      breadcrumbs={[
        { label: "Catálogo" },
        { label: "Estoque", to: "/estoque" },
        { label: "Movimentações" },
      ]}
      descricao="Entradas e saídas de estoque registradas, das mais recentes para as mais antigas. Somente leitura."
    >
      <Card className="mb-4 p-4 shadow-card">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1.5 lg:col-span-2">
            <Label htmlFor="filtro-produto">Produto</Label>
            <Select
              value={filtros.produtoId ?? TODOS}
              onValueChange={(valor) =>
                alterar({
                  produtoId: valor === TODOS ? undefined : valor,
                  varianteId: undefined,
                  tamanhoId: undefined,
                })
              }
            >
              <SelectTrigger id="filtro-produto" aria-label="Filtrar por produto">
                <SelectValue placeholder="Todos os produtos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos os produtos</SelectItem>
                {Array.from(catalogo.produtos.entries())
                  .sort(([, a], [, b]) => a.nome.localeCompare(b.nome, "pt-BR"))
                  .map(([id, produto]) => (
                    <SelectItem key={id} value={id}>
                      {produto.nome} ({produto.codProduto})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="filtro-variante">Cor</Label>
            <Select
              value={filtros.varianteId ?? TODOS}
              disabled={!produtoSelecionado}
              onValueChange={(valor) =>
                alterar({ varianteId: valor === TODOS ? undefined : valor, tamanhoId: undefined })
              }
            >
              <SelectTrigger id="filtro-variante" aria-label="Filtrar por cor">
                <SelectValue placeholder="Todas as cores" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todas as cores</SelectItem>
                {Array.from(produtoSelecionado?.cores.entries() ?? []).map(([id, cor]) => (
                  <SelectItem key={id} value={id}>
                    {cor.cor}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="filtro-tamanho">Tamanho</Label>
            <Select
              value={filtros.tamanhoId ?? TODOS}
              disabled={!corSelecionada}
              onValueChange={(valor) => alterar({ tamanhoId: valor === TODOS ? undefined : valor })}
            >
              <SelectTrigger id="filtro-tamanho" aria-label="Filtrar por tamanho">
                <SelectValue placeholder="Todos os tamanhos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos os tamanhos</SelectItem>
                {Array.from(corSelecionada?.tamanhos.entries() ?? []).map(([id, tamanho]) => (
                  <SelectItem key={id} value={id}>
                    {tamanho}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="filtro-tipo">Tipo</Label>
            <Select
              value={filtros.tipo ?? TODOS}
              onValueChange={(valor) =>
                alterar({ tipo: valor === TODOS ? undefined : (valor as TipoMovimentacaoEstoque) })
              }
            >
              <SelectTrigger id="filtro-tipo" aria-label="Filtrar por tipo">
                <SelectValue placeholder="Entradas e saídas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Entradas e saídas</SelectItem>
                <SelectItem value="entrada">Entradas</SelectItem>
                <SelectItem value="saida">Saídas</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-1 lg:grid-cols-1">
            <div className="space-y-1.5">
              <Label htmlFor="filtro-de">De</Label>
              <Input
                id="filtro-de"
                type="date"
                value={filtros.de ?? ""}
                onChange={(evento) => alterar({ de: evento.target.value || undefined })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="filtro-ate">Até</Label>
              <Input
                id="filtro-ate"
                type="date"
                value={filtros.ate ?? ""}
                onChange={(evento) => alterar({ ate: evento.target.value || undefined })}
              />
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span aria-live="polite">
            {consulta.isFetching && !consulta.isPending ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 aria-hidden className="size-3.5 animate-spin" /> Atualizando…
              </span>
            ) : dados ? (
              `${dados.total} movimentação(ões) no filtro`
            ) : null}
          </span>
          {temFiltros ? (
            <Button variant="outline" size="sm" onClick={() => alterar({ ...VAZIO })}>
              Limpar filtros
            </Button>
          ) : null}
        </div>
      </Card>

      {consulta.isPending ? (
        <TableSkeleton linhas={8} colunas={6} />
      ) : consulta.isError ? (
        <ErrorState error={consulta.error} onRetry={() => void consulta.refetch()} />
      ) : !dados || dados.movimentacoes.length === 0 ? (
        <EmptyState
          titulo="Nenhuma movimentação encontrada"
          descricao={
            temFiltros
              ? "Não há movimentações para os filtros selecionados."
              : "Ainda não há entradas ou saídas de estoque registradas."
          }
        />
      ) : (
        <>
          <Card className="mb-4 overflow-hidden shadow-card">
            <div className="overflow-x-auto">
              <Table className="min-w-[56rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-40">Data</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead>Cor / tamanho</TableHead>
                    <TableHead className="w-28">Tipo</TableHead>
                    <TableHead className="w-24 text-right">Qtd.</TableHead>
                    <TableHead className="w-24 text-right">Saldo</TableHead>
                    <TableHead>Origem</TableHead>
                    <TableHead>Motivo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.movimentacoes.map((movimentacao) => (
                    <LinhaMovimentacao
                      key={movimentacao.id}
                      movimentacao={movimentacao}
                      catalogo={catalogo}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
          <Paginacao
            pagina={dados.page}
            totalPaginas={dados.totalPages}
            total={dados.total}
            rotulo="movimentação(ões)"
            onPaginaChange={setPagina}
          />
        </>
      )}
    </Page>
  );
}

const VAZIO: Filtros = {
  produtoId: undefined,
  varianteId: undefined,
  tamanhoId: undefined,
  tipo: undefined,
  de: undefined,
  ate: undefined,
};

function LinhaMovimentacao({
  movimentacao,
  catalogo,
}: {
  movimentacao: MovimentacaoEstoque;
  catalogo: Catalogo;
}) {
  // Aquisições — o catálogo atual tem prioridade; sem ele (produto excluído), vale o SNAPSHOT gravado no ledger.
  const atual = catalogo.produtos.get(movimentacao.produtoId);
  const produto =
    atual ??
    (movimentacao.nomeProduto
      ? { nome: movimentacao.nomeProduto, codProduto: movimentacao.codProduto ?? "" }
      : undefined);
  const corAtual = atual?.cores.get(movimentacao.varianteId);
  const cor = corAtual ?? (movimentacao.cor ? { cor: movimentacao.cor } : undefined);
  const tamanho =
    corAtual?.tamanhos.get(movimentacao.tamanhoId) ?? movimentacao.tamanho ?? undefined;
  const entrada = movimentacao.tipo === "entrada";
  const origem = movimentacao.origem ? ROTULO_ORIGEM[movimentacao.origem] : null;

  return (
    <TableRow data-movimentacao={movimentacao.id}>
      <TableCell className="whitespace-nowrap">{formatarDataHora(movimentacao.criadoEm)}</TableCell>
      <TableCell>
        {produto ? (
          <span className="flex flex-col">
            <span className="font-medium">{produto.nome}</span>
            <span className="text-xs text-muted-foreground">
              {produto.codProduto}
              {atual ? null : " · excluído"}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">Produto indisponível</span>
        )}
      </TableCell>
      <TableCell>
        {cor ? cor.cor : <span className="text-muted-foreground">Cor indisponível</span>}
        {" · "}
        {tamanho ?? <span className="text-muted-foreground">tamanho indisponível</span>}
      </TableCell>
      <TableCell>
        <Badge variant={entrada ? "secondary" : "outline"} className="gap-1">
          {entrada ? (
            <ArrowDownCircle aria-hidden className="size-3.5" />
          ) : (
            <ArrowUpCircle aria-hidden className="size-3.5" />
          )}
          {ROTULO_TIPO[movimentacao.tipo]}
        </Badge>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {entrada ? "+" : "−"}
        {movimentacao.quantidade}
      </TableCell>
      <TableCell className="text-right tabular-nums">{movimentacao.saldoResultante}</TableCell>
      <TableCell>
        {origem ?? <span className="text-muted-foreground">Não informada</span>}
        {movimentacao.vendaId ? (
          <>
            {" · "}
            <Link
              to="/vendas/$id"
              params={{ id: movimentacao.vendaId }}
              className="text-primary underline-offset-2 hover:underline"
            >
              ver venda
            </Link>
          </>
        ) : null}
        {movimentacao.aquisicaoId ? (
          <>
            {" · "}
            <Link
              to="/aquisicoes/$id"
              params={{ id: movimentacao.aquisicaoId }}
              className="text-primary underline-offset-2 hover:underline"
            >
              ver aquisição
            </Link>
          </>
        ) : null}
      </TableCell>
      <TableCell className="max-w-56 truncate" title={movimentacao.motivo ?? undefined}>
        {movimentacao.motivo ?? "—"}
      </TableCell>
    </TableRow>
  );
}
