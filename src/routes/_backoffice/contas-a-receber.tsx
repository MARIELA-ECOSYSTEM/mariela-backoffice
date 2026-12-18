import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { Page } from "@/components/layout/page";
import { CardsSkeleton } from "@/components/common/data-toolbar";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useContasAReceber } from "@/hooks/use-relatorios";
import type { ClienteAReceber } from "@/types/relatorio";
import { formatarData, formatarMoeda } from "@/utils/format";

/**
 * Fase 8.6 (C-13) — "Contas a receber": o fiado em aberto, por cliente, com o que já venceu.
 * Só leitura: a baixa continua na tela da venda (link em cada venda).
 */
export const Route = createFileRoute("/_backoffice/contas-a-receber")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Contas a receber — MARIELA Backoffice" },
      { name: "description", content: "Fiado em aberto por cliente, com as parcelas vencidas." },
    ],
  }),
  component: ContasAReceberPage,
});

function ContasAReceberPage() {
  const { data, isPending, isError, error, refetch, isFetching } = useContasAReceber();
  const [soVencidos, setSoVencidos] = useState(false);
  const clientes = (data?.clientes ?? []).filter((c) => !soVencidos || c.totalVencido > 0);

  return (
    <Page
      titulo="Contas a receber"
      breadcrumbs={[{ label: "Operação" }, { label: "Contas a receber" }]}
      descricao="Vendas no fiado com saldo em aberto, por cliente. Uma parcela fica vencida a partir do dia seguinte ao vencimento."
      acoes={
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw aria-hidden className={`size-4 ${isFetching ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      }
    >
      {isPending ? (
        <CardsSkeleton itens={4} altura={110} />
      ) : isError || !data ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Resumo a receber"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Indicador
              rotulo="Total em aberto"
              valor={formatarMoeda(data.resumo.totalEmAberto)}
              detalhe={`${data.resumo.parcelasEmAberto} parcela(s)`}
            />
            <Indicador
              rotulo="Vencido"
              valor={formatarMoeda(data.resumo.totalVencido)}
              detalhe={`${data.resumo.parcelasVencidas} parcela(s) vencida(s)`}
              alerta={data.resumo.totalVencido > 0}
            />
            <Indicador rotulo="Clientes" valor={String(data.resumo.clientes)} />
            <Indicador
              rotulo="A vencer"
              valor={formatarMoeda(
                Math.round((data.resumo.totalEmAberto - data.resumo.totalVencido) * 100) / 100,
              )}
            />
          </section>

          <div className="flex items-center gap-2">
            <Checkbox
              id="so-vencidos"
              checked={soVencidos}
              onCheckedChange={(valor) => setSoVencidos(valor === true)}
            />
            <Label htmlFor="so-vencidos">Só clientes com parcelas vencidas</Label>
          </div>

          {clientes.length === 0 ? (
            <EmptyState
              titulo={soVencidos ? "Nenhuma parcela vencida" : "Nada a receber"}
              descricao={
                soVencidos
                  ? "Nenhum cliente tem parcela vencida."
                  : "Não há vendas no fiado com saldo em aberto."
              }
            />
          ) : (
            <ul aria-label="Clientes com valores a receber" className="space-y-4">
              {clientes.map((cliente) => (
                <CartaoCliente key={cliente.clienteId ?? cliente.clienteNome} cliente={cliente} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Page>
  );
}

function Indicador({
  rotulo,
  valor,
  detalhe,
  alerta = false,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string;
  alerta?: boolean;
}) {
  return (
    <Card className="shadow-card">
      <CardContent className="space-y-1 p-5">
        <p className="text-eyebrow">{rotulo}</p>
        <p className={`font-display text-2xl leading-none ${alerta ? "text-destructive" : ""}`}>
          {valor}
        </p>
        {detalhe ? <p className="text-xs text-muted-foreground">{detalhe}</p> : null}
      </CardContent>
    </Card>
  );
}

function CartaoCliente({ cliente }: { cliente: ClienteAReceber }) {
  return (
    <li aria-label={cliente.clienteNome} data-cliente={cliente.clienteNome}>
      <Card className="overflow-hidden shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-5 py-3">
          <h2 className="font-display text-lg font-medium">{cliente.clienteNome}</h2>
          <p className="text-sm">
            Em aberto <strong>{formatarMoeda(cliente.totalEmAberto)}</strong>
            {cliente.totalVencido > 0 ? (
              <>
                {" · "}
                <span className="text-destructive">
                  vencido <strong>{formatarMoeda(cliente.totalVencido)}</strong>
                </span>
              </>
            ) : null}
          </p>
        </div>
        <div className="overflow-x-auto">
          <Table className="min-w-[40rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Venda</TableHead>
                <TableHead>Parcela</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cliente.vendas.flatMap((venda) =>
                venda.parcelas.map((parcela) => (
                  <TableRow key={`${venda.vendaId}:${parcela.numero}`}>
                    <TableCell className="font-medium">
                      <Link
                        to="/vendas/$id"
                        params={{ id: venda.vendaId }}
                        className="hover:underline"
                      >
                        {venda.codigo}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {parcela.numero}/{parcela.total}
                    </TableCell>
                    <TableCell>{formatarData(parcela.vencimento)}</TableCell>
                    <TableCell className="text-right">{formatarMoeda(parcela.valor)}</TableCell>
                    <TableCell className="text-right">{formatarMoeda(parcela.saldo)}</TableCell>
                    <TableCell>
                      {parcela.vencida ? (
                        <Badge variant="destructive">
                          Vencida há {parcela.diasEmAtraso} dia(s)
                        </Badge>
                      ) : (
                        <Badge variant="secondary">A vencer</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                )),
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </li>
  );
}
