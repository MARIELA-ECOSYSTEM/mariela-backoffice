import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, RotateCcw, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Page } from "@/components/layout/page";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useConcluirEfeitosPendentes,
  usePendenciasVendas,
  useReconciliarRestauracao,
} from "@/hooks/use-vendas";
import { mensagemDeErro } from "@/services/api/client";
import {
  ROTULO_EFEITO,
  ROTULO_ESTADO_RESTAURACAO,
  type PendenciaRestauracaoEstoque,
} from "@/types/pendencias-venda";
import { formatarDataHora } from "@/utils/format";

/**
 * Fase 8.6 — "Pendências de vendas".
 *
 * Reúne o que um cancelamento ou devolução deixou por terminar:
 *  - estoque que ainda não voltou (o backend tenta sozinho; aqui o operador pode pedir nova tentativa);
 *  - efeitos pós-cancelamento pendentes (caixa, totais, auditoria — C-08), que antes só podiam
 *    ser concluídos repetindo o pedido original com a mesma chave de idempotência.
 * As duas ações são idempotentes no backend: repetir não duplica estoque nem lançamentos.
 */
export const Route = createFileRoute("/_backoffice/vendas/pendencias")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Pendências de vendas — MARIELA Backoffice" },
      {
        name: "description",
        content: "Estoque não devolvido e efeitos de cancelamento pendentes.",
      },
    ],
  }),
  component: PendenciasVendasPage,
});

const ROTULO_EVENTO: Record<string, string> = {
  integral: "Cancelamento",
  parcial: "Devolução",
};

function rotuloEvento(tipo: string | null): string {
  return tipo ? (ROTULO_EVENTO[tipo] ?? tipo) : "—";
}

function PendenciasVendasPage() {
  const { restauracoes, efeitos } = usePendenciasVendas();
  const reconciliar = useReconciliarRestauracao();
  const concluir = useConcluirEfeitosPendentes();

  const tentarDeNovo = (vendaId: string, codigo: string) => {
    reconciliar.mutate(vendaId, {
      onSuccess: () =>
        toast.success(`Nova tentativa de devolver o estoque da venda ${codigo} concluída.`),
      onError: (erro) =>
        toast.error(mensagemDeErro(erro, "Não foi possível tentar de novo. Tente mais tarde.")),
    });
  };

  const concluirEfeitos = (vendaId: string, codigo: string) => {
    concluir.mutate(vendaId, {
      onSuccess: () => toast.success(`Pendências da venda ${codigo} concluídas.`),
      onError: (erro) =>
        toast.error(mensagemDeErro(erro, "Não foi possível concluir as pendências.")),
    });
  };

  // Uma linha por venda: as ações valem para a venda inteira.
  const efeitosPorVenda = agruparPorVenda(efeitos.data?.itens ?? []);
  const restauracoesPorVenda = agruparPorVenda(restauracoes.data?.itens ?? []);

  return (
    <Page
      titulo="Pendências de vendas"
      breadcrumbs={[
        { label: "Operação" },
        { label: "Vendas", to: "/vendas" },
        { label: "Pendências" },
      ]}
      descricao="O que um cancelamento ou devolução deixou por terminar. Repetir uma ação é seguro: o sistema não devolve estoque nem lança no caixa duas vezes."
    >
      <section aria-label="Estoque não devolvido" className="mb-8">
        <h2 className="mb-1 font-display text-lg font-semibold">Estoque não devolvido</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Peças canceladas ou devolvidas que ainda não voltaram ao estoque. O sistema tenta de novo
          sozinho; use “Tentar de novo” depois de corrigir a causa indicada.
        </p>
        {restauracoes.isPending ? (
          <TableSkeleton linhas={3} colunas={6} />
        ) : restauracoes.isError ? (
          <ErrorState error={restauracoes.error} onRetry={() => void restauracoes.refetch()} />
        ) : restauracoesPorVenda.length === 0 ? (
          <EmptyState
            titulo="Nenhuma devolução de estoque pendente"
            descricao="Todo o estoque de vendas canceladas ou devolvidas já voltou."
          />
        ) : (
          <Card className="overflow-hidden shadow-card">
            <div className="overflow-x-auto">
              <Table className="min-w-[52rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Venda</TableHead>
                    <TableHead>Peça</TableHead>
                    <TableHead className="text-right">Qtd.</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Motivo</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {restauracoesPorVenda.map(({ vendaId, vendaCodigo, itens }) =>
                    itens.map((item, indice) => (
                      <LinhaRestauracao
                        key={`${item.eventoId}:${item.itemId}`}
                        item={item}
                        primeira={indice === 0}
                        linhasDaVenda={itens.length}
                        ocupado={reconciliar.isPending && reconciliar.variables === vendaId}
                        onTentar={() => tentarDeNovo(vendaId, vendaCodigo)}
                      />
                    )),
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
        {restauracoes.data && restauracoes.data.totalVendas > restauracoes.data.vendasListadas ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Mostrando {restauracoes.data.vendasListadas} de {restauracoes.data.totalVendas} vendas
            com pendência. Resolva estas para ver as demais.
          </p>
        ) : null}
      </section>

      <section aria-label="Cancelamentos com efeitos pendentes">
        <h2 className="mb-1 font-display text-lg font-semibold">
          Cancelamentos com efeitos pendentes
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          O cancelamento ou devolução foi gravado, mas algum efeito posterior (lançamento no caixa,
          totais de cliente e vendedor ou registro de auditoria) não terminou.
        </p>
        {efeitos.isPending ? (
          <TableSkeleton linhas={3} colunas={5} />
        ) : efeitos.isError ? (
          <ErrorState error={efeitos.error} onRetry={() => void efeitos.refetch()} />
        ) : efeitosPorVenda.length === 0 ? (
          <EmptyState
            titulo="Nenhum efeito pendente"
            descricao="Todos os cancelamentos e devoluções foram concluídos."
          />
        ) : (
          <Card className="overflow-hidden shadow-card">
            <div className="overflow-x-auto">
              <Table className="min-w-[48rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Venda</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Operação</TableHead>
                    <TableHead>Pendente</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {efeitosPorVenda.map(({ vendaId, vendaCodigo, itens }) => (
                    <TableRow key={vendaId} data-venda={vendaCodigo}>
                      <TableCell className="font-medium">
                        <Link to="/vendas/$id" params={{ id: vendaId }} className="hover:underline">
                          {vendaCodigo}
                        </Link>
                      </TableCell>
                      <TableCell>{itens[0]?.clienteNome || "—"}</TableCell>
                      <TableCell>
                        {[...new Set(itens.map((item) => rotuloEvento(item.eventoTipo)))].join(
                          ", ",
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {formatarDataHora(itens[0]?.registradoEm ?? "")}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {[...new Set(itens.map((item) => item.efeito))].map((efeito) => (
                            <Badge key={efeito} variant="outline">
                              {ROTULO_EFEITO[efeito] ?? efeito}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={concluir.isPending}
                          aria-label={`Concluir pendências da venda ${vendaCodigo}`}
                          onClick={() => concluirEfeitos(vendaId, vendaCodigo)}
                        >
                          {concluir.isPending && concluir.variables === vendaId ? (
                            <Loader2 aria-hidden className="size-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 aria-hidden className="size-3.5" />
                          )}
                          Concluir
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
        {efeitos.data && efeitos.data.totalVendas > efeitos.data.vendasListadas ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Mostrando {efeitos.data.vendasListadas} de {efeitos.data.totalVendas} vendas com
            pendência. Resolva estas para ver as demais.
          </p>
        ) : null}
      </section>
    </Page>
  );
}

function LinhaRestauracao({
  item,
  primeira,
  linhasDaVenda,
  ocupado,
  onTentar,
}: {
  item: PendenciaRestauracaoEstoque;
  primeira: boolean;
  linhasDaVenda: number;
  ocupado: boolean;
  onTentar: () => void;
}) {
  const intervencao = item.estado === "requer_intervencao" || item.estado === "indeterminado";
  return (
    <TableRow data-venda={item.vendaCodigo}>
      {primeira ? (
        <TableCell rowSpan={linhasDaVenda} className="align-top font-medium">
          <Link to="/vendas/$id" params={{ id: item.vendaId }} className="hover:underline">
            {item.vendaCodigo}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {rotuloEvento(item.eventoTipo)} · {formatarDataHora(item.eventoDataHora)}
          </span>
        </TableCell>
      ) : null}
      <TableCell>
        {item.nome}
        <span className="block text-xs text-muted-foreground">{item.codProduto}</span>
      </TableCell>
      <TableCell className="text-right">{item.quantidade}</TableCell>
      <TableCell>
        <Badge variant={intervencao ? "destructive" : "secondary"}>
          {ROTULO_ESTADO_RESTAURACAO[item.estado] ?? item.estado}
        </Badge>
        <span className="block text-xs text-muted-foreground">{item.tentativas} tentativa(s)</span>
      </TableCell>
      <TableCell className="max-w-[18rem] text-sm">{item.ultimaFalha?.mensagem ?? "—"}</TableCell>
      {primeira ? (
        <TableCell rowSpan={linhasDaVenda} className="text-right align-top">
          <Button
            size="sm"
            variant="outline"
            disabled={ocupado}
            aria-label={`Tentar de novo devolver o estoque da venda ${item.vendaCodigo}`}
            onClick={onTentar}
          >
            {ocupado ? (
              <Loader2 aria-hidden className="size-3.5 animate-spin" />
            ) : (
              <RotateCcw aria-hidden className="size-3.5" />
            )}
            Tentar de novo
          </Button>
        </TableCell>
      ) : null}
    </TableRow>
  );
}

function agruparPorVenda<T extends { vendaId: string; vendaCodigo: string }>(
  itens: T[],
): Array<{ vendaId: string; vendaCodigo: string; itens: T[] }> {
  const grupos = new Map<string, { vendaId: string; vendaCodigo: string; itens: T[] }>();
  for (const item of itens) {
    const grupo = grupos.get(item.vendaId);
    if (grupo) grupo.itens.push(item);
    else
      grupos.set(item.vendaId, {
        vendaId: item.vendaId,
        vendaCodigo: item.vendaCodigo,
        itens: [item],
      });
  }
  return [...grupos.values()];
}
