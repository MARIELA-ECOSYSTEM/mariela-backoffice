import { FORMAS_PAGAMENTO, rotuloForma } from "@/utils/forma-pagamento";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BadgeDollarSign, Ban, Clock3, Receipt, TicketPercent } from "lucide-react";
import { Page } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataToolbar, NotaDemonstracao, Paginacao } from "@/components/common/data-toolbar";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Metrica } from "@/components/dashboard/metrica";
import { PainelFiltros } from "@/components/filtros/painel-filtros";
import { useFiltrosFacetados } from "@/hooks/use-filtros-facetados";
import { opcoesDe, opcoesDeValores, type GrupoFacetaDef } from "@/lib/filtros/facetas";
import { VendaCard, VendasGrid, VendasGridSkeleton } from "@/components/vendas/venda-card";
import { useEstatisticasVendas, useVendas } from "@/hooks/use-vendas";
import { useVendedores } from "@/hooks/use-vendedores";
import { useClientes } from "@/hooks/use-cadastros";
import { LABEL_STATUS_VENDA, STATUS_VENDA, type VendaResumo } from "@/types/venda";
import {
  FAIXAS_VALOR_VENDA,
  OPCOES_ORDENACAO_VENDA,
  OPCOES_PERIODO_VENDA,
  type OrdenacaoVenda,
} from "@/utils/venda";
import {
  CONSUMIDOR_FINAL,
  FACETAS_VENDA,
  parametrosDeOrdenacao,
  vendaCorresponde,
} from "@/utils/vendas-filtros";
import type { FiltrosListaVendas } from "@/services/api/vendas.api";
import type { SelecaoFacetas } from "@/lib/filtros/facetas";

export const Route = createFileRoute("/_backoffice/vendas/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Vendas — MARIELA Backoffice" },
      {
        name: "description",
        content:
          "Consulta administrativa das vendas: faturamento, pagamentos pendentes, descontos e cancelamentos.",
      },
      { property: "og:title", content: "Vendas — MARIELA Backoffice" },
      {
        property: "og:description",
        content:
          "Consulta administrativa das vendas: faturamento, pagamentos pendentes, descontos e cancelamentos.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VendasPage,
});

const POR_PAGINA = 12;
/** Espera depois da última tecla antes de consultar o servidor. */
const ATRASO_BUSCA_MS = 300;

function VendasPage() {
  const { data: estatisticas } = useEstatisticasVendas();
  const { data: vendedores } = useVendedores();
  const { data: clientes } = useClientes();

  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [ordem, setOrdem] = useState<OrdenacaoVenda>("data-desc");
  const [pagina, setPagina] = useState(1);
  // Fase 8.6 (G-06) — a seleção dos filtros vai para a consulta: o servidor filtra, conta (`facets`) e pagina.
  const [selecao, setSelecao] = useState<SelecaoFacetas>({});

  useEffect(() => {
    const termo = busca.trim();
    if (termo === buscaAplicada) return;
    const espera = setTimeout(() => {
      // Busca mudou: primeira página, na MESMA atualização (sem consultar a página antiga com o termo novo).
      setBuscaAplicada(termo);
      setPagina(1);
    }, ATRASO_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [busca, buscaAplicada]);

  const filtros = useMemo<FiltrosListaVendas>(
    () => ({
      busca: buscaAplicada || undefined,
      ...parametrosDeOrdenacao(ordem),
      facetas: selecao,
      page: pagina,
      limit: POR_PAGINA,
    }),
    [buscaAplicada, ordem, selecao, pagina],
  );
  const { data, isPending, isError, error, refetch, isFetching } = useVendas(filtros);
  const vendas = useMemo(() => data?.vendas ?? [], [data?.vendas]);
  const total = data?.meta.total ?? 0;
  const totalPaginas = data?.meta.totalPages ?? 1;

  // Os caixas possíveis vêm das contagens do servidor (só os que têm vendas na consulta).
  const caixas = useMemo(
    () => (data?.facets[FACETAS_VENDA.caixa] ?? []).map((opcao) => String(opcao.valor)).sort(),
    [data?.facets],
  );

  const grupos = useMemo<GrupoFacetaDef<VendaResumo>[]>(() => {
    const corresponde = (grupo: string) => (venda: VendaResumo, valor: string) =>
      vendaCorresponde(grupo, venda, valor);
    return [
      {
        id: FACETAS_VENDA.status,
        label: "Status",
        opcoes: STATUS_VENDA.map((status) => ({
          valor: status,
          label: LABEL_STATUS_VENDA[status],
        })),
        corresponde: corresponde(FACETAS_VENDA.status),
      },
      {
        id: FACETAS_VENDA.periodo,
        label: "Período",
        opcoes: OPCOES_PERIODO_VENDA.map((opcao) => ({ valor: opcao.valor, label: opcao.label })),
        corresponde: corresponde(FACETAS_VENDA.periodo),
      },
      {
        id: FACETAS_VENDA.vendedor,
        label: "Vendedor",
        opcoes: opcoesDe(vendedores),
        buscavel: true,
        placeholderBusca: "Buscar vendedor…",
        corresponde: corresponde(FACETAS_VENDA.vendedor),
      },
      {
        id: FACETAS_VENDA.cliente,
        label: "Cliente",
        opcoes: [{ valor: CONSUMIDOR_FINAL, label: "Consumidor final" }, ...opcoesDe(clientes)],
        buscavel: true,
        placeholderBusca: "Buscar cliente…",
        corresponde: corresponde(FACETAS_VENDA.cliente),
      },
      {
        id: FACETAS_VENDA.pagamento,
        label: "Forma de pagamento",
        // Fase 5.3 — a lista FIXA de códigos (rótulo para exibir; o filtro compara o código).
        // Fase 8.3 (F-09) / 8.6 (C-04) — corresponde se QUALQUER forma da venda for a escolhida.
        opcoes: FORMAS_PAGAMENTO.map((forma) => ({ valor: forma, label: rotuloForma(forma) })),
        corresponde: corresponde(FACETAS_VENDA.pagamento),
      },
      {
        id: FACETAS_VENDA.caixa,
        label: "Caixa",
        opcoes: opcoesDeValores(caixas),
        corresponde: corresponde(FACETAS_VENDA.caixa),
      },
      {
        id: FACETAS_VENDA.valor,
        label: "Faixa de valor",
        opcoes: FAIXAS_VALOR_VENDA.map((faixa) => ({ valor: faixa.valor, label: faixa.label })),
        corresponde: corresponde(FACETAS_VENDA.valor),
      },
      {
        id: FACETAS_VENDA.condicoes,
        label: "Promoção e desconto",
        opcoes: [
          { valor: "promocao", label: "Com promoção" },
          { valor: "desconto", label: "Com desconto do operador" },
          { valor: "cheio", label: "Preço cheio" },
        ],
        corresponde: corresponde(FACETAS_VENDA.condicoes),
      },
      {
        id: FACETAS_VENDA.financeiro,
        label: "Pagamento",
        opcoes: [
          { valor: "quitada", label: "Quitada" },
          { valor: "pendente", label: "Com valor pendente" },
          { valor: "parcelada", label: "Parcelada" },
          { valor: "devolucao", label: "Com devolução" },
        ],
        corresponde: corresponde(FACETAS_VENDA.financeiro),
      },
    ];
  }, [vendedores, clientes, caixas]);

  const filtragem = useFiltrosFacetados({
    itens: vendas,
    grupos,
    facetasExternas: data?.facets,
    selecao,
    // Filtros mudaram: primeira página.
    onSelecaoChange: (nova) => {
      setSelecao(nova);
      setPagina(1);
    },
  });

  return (
    <Page
      titulo="Vendas"
      breadcrumbs={[{ label: "Operação" }, { label: "Vendas" }]}
      descricao="Consulta e administração das vendas registradas no MARIELA PDV. As vendas são imutáveis: correções acontecem por cancelamento ou devolução."
      acoes={
        <Button asChild variant="outline" size="sm">
          <Link to="/vendas/pendencias">
            <AlertTriangle aria-hidden className="size-4" /> Pendências
          </Link>
        </Button>
      }
    >
      <NotaDemonstracao>
        As vendas são criadas no <strong>MARIELA PDV</strong>. Aqui o backoffice apenas consulta,
        baixa parcelas e registra cancelamentos/devoluções.
      </NotaDemonstracao>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Metrica
          rotulo="Faturamento"
          valor={estatisticas?.faturamento ?? 0}
          tipo="valor"
          icone={BadgeDollarSign}
          destaque
          detalhe={`${estatisticas?.totalVendas ?? 0} venda(s) no período total`}
        />
        <Metrica
          rotulo="Ticket médio"
          valor={estatisticas?.ticketMedio ?? 0}
          tipo="valor"
          icone={Receipt}
          detalhe={`${estatisticas?.itensVendidos ?? 0} peça(s) vendida(s)`}
        />
        <Metrica
          rotulo="Em pagamento"
          valor={estatisticas?.vendasEmPagamento ?? 0}
          tipo="quantidade"
          unidade="venda(s)"
          icone={Clock3}
          detalhe={`Em aberto: ${(estatisticas?.valorEmAberto ?? 0).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          })}`}
        />
        <Metrica
          rotulo="Canceladas"
          valor={estatisticas?.vendasCanceladas ?? 0}
          tipo="quantidade"
          unidade="venda(s)"
          icone={Ban}
          detalhe={`Valor cancelado: ${(estatisticas?.valorCancelado ?? 0).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          })}`}
        />
        <Metrica
          rotulo="Desconto concedido"
          valor={estatisticas?.descontoConcedido ?? 0}
          tipo="valor"
          icone={TicketPercent}
          detalhe="Promoções e descontos do operador"
        />
      </div>

      <DataToolbar
        busca={busca}
        onBuscaChange={setBusca}
        placeholder="Buscar por código, cliente, vendedor ou pagamento…"
      >
        <Select
          value={ordem}
          onValueChange={(valor) => {
            setOrdem(valor as OrdenacaoVenda);
            setPagina(1);
          }}
        >
          <SelectTrigger className="w-60" aria-label="Ordenar vendas">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OPCOES_ORDENACAO_VENDA.map((opcao) => (
              <SelectItem key={opcao.valor} value={opcao.valor}>
                {opcao.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataToolbar>

      <PainelFiltros
        grupos={filtragem.grupos}
        totalSelecionados={filtragem.totalSelecionados}
        onAlternar={filtragem.alternar}
        onLimparGrupo={filtragem.limparGrupo}
        onLimparTudo={filtragem.limparTudo}
        resultado={
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {isPending
              ? "Carregando…"
              : isFetching
                ? "Atualizando…"
                : `${total} venda(s) encontrada(s)`}
          </span>
        }
      />

      {isPending ? (
        <VendasGridSkeleton />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : vendas.length === 0 ? (
        <EmptyState
          titulo="Nenhuma venda encontrada"
          descricao="Ajuste a busca e os filtros para localizar as vendas registradas no PDV."
        />
      ) : (
        <VendasGrid>
          {vendas.map((venda) => (
            <VendaCard key={venda.id} venda={venda} />
          ))}
        </VendasGrid>
      )}

      <Paginacao
        pagina={Math.min(pagina, totalPaginas)}
        totalPaginas={totalPaginas}
        total={total}
        rotulo="venda(s)"
        onPaginaChange={setPagina}
      />
    </Page>
  );
}
