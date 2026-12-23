import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarDays,
  Coins,
  PackageOpen,
  ReceiptText,
  ShoppingBag,
  Trash2,
  Truck,
  Warehouse,
} from "lucide-react";
import { Page } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ErrorState } from "@/components/common/states";
import { Skeleton } from "@/components/ui/skeleton";
import { Metrica } from "@/components/dashboard/metrica";
import { GraficoVendas } from "@/components/dashboard/grafico-vendas";
import { useResumoDashboard } from "@/hooks/use-dashboard";
import { formatarMoeda, pluralizar } from "@/utils/format";

export const Route = createFileRoute("/_backoffice/dashboard")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Dashboard — MARIELA Backoffice" },
      {
        name: "description",
        content: "Acompanhamento rápido da loja Mariela: vendas, estoque e aquisições.",
      },
    ],
  }),
  component: DashboardPage,
});

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, indice) => (
          <Skeleton key={indice} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

/**
 * Aquisições (spec v3, seção 15.1) — Dashboard SIMPLES, página inicial: poucos indicadores para acompanhamento rápido.
 * Todas as análises (aquisições, estoque, vendas, produtos) ficam em Relatórios.
 */
function DashboardPage() {
  const [mes, setMes] = useState("");
  const { data, isPending, isError, error, refetch } = useResumoDashboard(mes);

  return (
    <Page
      titulo="Dashboard"
      descricao="Acompanhamento rápido da operação. Para análises completas, use Relatórios."
      acoes={
        <>
          {data ? (
            <Select value={data.mesReferencia} onValueChange={setMes}>
              <SelectTrigger className="w-[190px]" aria-label="Mês de referência">
                <CalendarDays aria-hidden className="size-4 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.mesesDisponiveis.map((opcao) => (
                  <SelectItem key={opcao.valor} value={opcao.valor} className="capitalize">
                    {opcao.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button asChild variant="outline">
            <Link to="/relatorios">Relatórios</Link>
          </Button>
        </>
      }
    >
      {isPending ? (
        <DashboardSkeleton />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metrica
              rotulo="Vendas hoje"
              valor={data.vendasHoje.receitaBruta}
              tipo="valor"
              icone={ShoppingBag}
              destaque
              detalhe={pluralizar(data.vendasHoje.quantidade, "venda", "vendas")}
            />
            <Metrica
              rotulo={`Receita bruta — ${data.mesLabel}`}
              valor={data.mes.receitaBruta}
              tipo="valor"
              icone={Coins}
              destaque
              {...(data.mes.variacaoPercentual !== null
                ? { variacao: data.mes.variacaoPercentual }
                : {})}
              detalhe={`${pluralizar(data.mes.vendas, "venda", "vendas")} · após devoluções ${formatarMoeda(data.mes.receitaLiquida)}`}
            />
            <Metrica
              rotulo="Ticket médio do mês"
              valor={data.mes.ticketMedio}
              tipo="valor"
              icone={ReceiptText}
            />
            <Metrica
              rotulo="Aquisições do mês"
              valor={data.aquisicoesMes.desembolso}
              tipo="valor"
              icone={Truck}
              detalhe={`${pluralizar(data.aquisicoesMes.quantidade, "aquisição", "aquisições")} · ${data.aquisicoesMes.pecas} peças`}
            />
            <Metrica
              rotulo="Peças em estoque"
              valor={data.estoque.pecas}
              tipo="quantidade"
              icone={Warehouse}
            />
            <Metrica
              rotulo="Estoque a custo real"
              valor={data.estoque.valorCustoReal}
              tipo="valor"
              icone={PackageOpen}
              detalhe="Lotes de aquisições (custo informado)"
            />
            <Metrica
              rotulo="Estoque a custo estimado"
              valor={data.estoque.valorCustoEstimado}
              tipo="valor"
              icone={PackageOpen}
              detalhe={`Estimativa da abertura (preço ÷ 2,4)${data.estoque.pecasSemCusto ? ` · ${data.estoque.pecasSemCusto} peças sem custo` : ""}`}
            />
            <Link
              to="/produtos"
              search={{ estoque: "aptos_exclusao" }}
              className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Metrica
                rotulo="Aptos à exclusão"
                valor={data.aptosExclusao}
                tipo="quantidade"
                icone={Trash2}
                detalhe="Zerados há 7 dias ou mais"
              />
            </Link>
          </div>
          <GraficoVendas serie={data.evolucao} mesLabel={data.mesLabel} />
        </div>
      )}
    </Page>
  );
}
