import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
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
import { useAquisicoes } from "@/hooks/use-aquisicoes";
import type { SituacaoAquisicao } from "@/types/aquisicao";
import { formatarData, formatarMoeda } from "@/utils/format";

export const Route = createFileRoute("/_backoffice/aquisicoes/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Aquisições — MARIELA Backoffice" },
      {
        name: "description",
        content: "Compras de mercadoria: rascunhos e aquisições confirmadas.",
      },
    ],
  }),
  component: AquisicoesPage,
});

const TODAS = "__todas__";
const POR_PAGINA = 20;

/** Aquisições (spec v3, seção 9) — lista das compras, mais recentes primeiro. */
function AquisicoesPage() {
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<SituacaoAquisicao | undefined>();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [pagina, setPagina] = useState(1);
  const consulta = useAquisicoes({
    busca: busca.trim() || undefined,
    situacao,
    de: de || undefined,
    ate: ate || undefined,
    page: pagina,
    limit: POR_PAGINA,
  });
  const dados = consulta.data;
  const meta = dados?.meta;

  return (
    <Page
      titulo="Aquisições"
      breadcrumbs={[{ label: "Catálogo" }, { label: "Aquisições" }]}
      descricao="Cada compra registra custo real, preço sugerido e as quantidades por cor e tamanho de cada produto (lote)."
      acoes={
        <Button asChild>
          <Link to="/aquisicoes/nova">
            <Plus aria-hidden className="size-4" /> Nova aquisição
          </Link>
        </Button>
      }
    >
      <Card className="mb-4 p-4 shadow-card">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="aq-busca">Buscar</Label>
            <Input
              id="aq-busca"
              placeholder="Código, local ou cidade"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setPagina(1);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aq-situacao">Situação</Label>
            <Select
              value={situacao ?? TODAS}
              onValueChange={(v) => {
                setSituacao(v === TODAS ? undefined : (v as SituacaoAquisicao));
                setPagina(1);
              }}
            >
              <SelectTrigger id="aq-situacao" aria-label="Situação">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas</SelectItem>
                <SelectItem value="rascunho">Rascunhos</SelectItem>
                <SelectItem value="confirmada">Confirmadas</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aq-de">De</Label>
            <Input
              id="aq-de"
              type="date"
              value={de}
              onChange={(e) => (setDe(e.target.value), setPagina(1))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aq-ate">Até</Label>
            <Input
              id="aq-ate"
              type="date"
              value={ate}
              onChange={(e) => (setAte(e.target.value), setPagina(1))}
            />
          </div>
        </div>
      </Card>

      {consulta.isPending ? (
        <TableSkeleton linhas={6} colunas={7} />
      ) : consulta.isError ? (
        <ErrorState error={consulta.error} onRetry={() => void consulta.refetch()} />
      ) : !dados || dados.aquisicoes.length === 0 ? (
        <EmptyState
          titulo="Nenhuma aquisição encontrada"
          descricao="Registre uma compra em “Nova aquisição”."
        />
      ) : (
        <>
          <Card className="mb-4 overflow-hidden shadow-card">
            <div className="overflow-x-auto">
              <Table className="min-w-[52rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Código</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Local</TableHead>
                    <TableHead className="text-right">Produtos</TableHead>
                    <TableHead className="text-right">Peças</TableHead>
                    <TableHead className="text-right">Desembolso</TableHead>
                    <TableHead>Situação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.aquisicoes.map((a) => (
                    <TableRow
                      key={a.id}
                      className="cursor-pointer"
                      onClick={() => void navigate({ to: "/aquisicoes/$id", params: { id: a.id } })}
                    >
                      <TableCell>
                        <Link
                          to="/aquisicoes/$id"
                          params={{ id: a.id }}
                          className="font-medium text-primary hover:underline"
                        >
                          {a.codAquisicao}
                        </Link>
                      </TableCell>
                      <TableCell>{formatarData(a.data)}</TableCell>
                      <TableCell>
                        {a.local}{" "}
                        <span className="text-muted-foreground">
                          · {a.cidade}/{a.uf}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {a.quantidadeProdutos}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {a.quantidadeUnidades}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatarMoeda(a.desembolsoTotal)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={a.situacao === "confirmada" ? "success" : "outline"}>
                          {a.situacao === "confirmada" ? "Confirmada" : "Rascunho"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
          <Paginacao
            pagina={meta?.page ?? pagina}
            totalPaginas={meta?.totalPages ?? 1}
            total={meta?.total ?? dados.aquisicoes.length}
            rotulo="aquisição(ões)"
            onPaginaChange={setPagina}
          />
        </>
      )}
    </Page>
  );
}
