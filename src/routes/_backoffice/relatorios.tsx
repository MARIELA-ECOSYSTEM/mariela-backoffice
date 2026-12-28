import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@/components/layout/page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CardsSkeleton } from "@/components/common/data-toolbar";
import { ErrorState } from "@/components/common/states";
import { BarraSerie } from "@/components/relatorios/barra-serie";
import {
  useRelatorioAquisicoes,
  useRelatorioEstoque,
  useRelatorioProdutos,
  useRelatorioTarifas,
  useRelatorioVendas,
  useRelatorioVisaoGeral,
} from "@/hooks/use-relatorios";
import type { PeriodoConsulta } from "@/services/api/relatorios.api";
import type { LinhaRelatorioTarifas, ResultadoBruto, ValoresEstoque } from "@/types/relatorio";
import { formatarData, formatarMoeda, formatarPercentual } from "@/utils/format";

const ABAS = ["visao-geral", "aquisicoes", "estoque", "vendas", "produtos", "tarifas"] as const;
type Aba = (typeof ABAS)[number];

export const Route = createFileRoute("/_backoffice/relatorios")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { aba?: Aba } => {
    const aba = search["aba"];
    return typeof aba === "string" && (ABAS as readonly string[]).includes(aba)
      ? { aba: aba as Aba }
      : {};
  },
  head: () => ({
    meta: [
      { title: "Relatórios — MARIELA Backoffice" },
      { name: "description", content: "Análises de aquisições, estoque, vendas e produtos." },
    ],
  }),
  component: RelatoriosPage,
});

function Indicador({
  rotulo,
  valor,
  detalhe,
}: {
  rotulo: string;
  valor: string;
  detalhe?: ReactNode;
}) {
  return (
    <Card className="shadow-card">
      <CardContent className="space-y-1 p-5">
        <p className="text-eyebrow">{rotulo}</p>
        <p className="font-display text-3xl leading-none tabular-nums">{valor}</p>
        {detalhe ? <p className="text-xs text-muted-foreground">{detalhe}</p> : null}
      </CardContent>
    </Card>
  );
}

function Grade({ children }: { children: ReactNode }) {
  return <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

function Carregando({
  isPending,
  isError,
  error,
  refetch,
  children,
}: {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  children: () => ReactNode;
}) {
  if (isPending) return <CardsSkeleton itens={4} altura={120} />;
  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return <>{children()}</>;
}

/** Estoque a custo: real e estimado SEMPRE separados; peças sem custo à parte. */
function CardsEstoque({ estoque }: { estoque: ValoresEstoque }) {
  return (
    <Grade>
      <Indicador rotulo="Peças em estoque" valor={estoque.pecas.toLocaleString("pt-BR")} />
      <Indicador
        rotulo="Estoque a custo real"
        valor={formatarMoeda(estoque.valorCustoReal)}
        detalhe={`${estoque.pecasCustoReal} peças de aquisições`}
      />
      <Indicador
        rotulo="Estoque a custo estimado"
        valor={formatarMoeda(estoque.valorCustoEstimado)}
        detalhe={`${estoque.pecasCustoEstimado} peças da abertura (preço ÷ 2,4)${estoque.pecasSemCusto ? ` · ${estoque.pecasSemCusto} sem custo` : ""}`}
      />
      <Indicador
        rotulo="Receita potencial do estoque"
        valor={formatarMoeda(estoque.valorVendaPotencial)}
        detalhe="Preço vigente × peças — não é faturamento"
      />
    </Grade>
  );
}

/** Resultado bruto só com custo real; o estimado aparece separado e rotulado; nunca "lucro". */
function CardsResultado({ resultado }: { resultado: ResultadoBruto }) {
  return (
    <Grade>
      <Indicador
        rotulo="Resultado bruto (custo real)"
        valor={formatarMoeda(resultado.custoReal.resultadoBruto)}
        detalhe={`Receita ${formatarMoeda(resultado.custoReal.receita)} − custo ${formatarMoeda(resultado.custoReal.custo)} · ${resultado.custoReal.pecas} peças`}
      />
      <Indicador
        rotulo="Vendas com custo estimado"
        valor={formatarMoeda(resultado.custoEstimado.receita)}
        detalhe={`Custo estimado ${formatarMoeda(resultado.custoEstimado.custoEstimado)} · ${resultado.custoEstimado.pecas} peças (não entra no resultado)`}
      />
      <Indicador
        rotulo="Vendas sem custo conhecido"
        valor={formatarMoeda(resultado.semCusto.receita)}
        detalhe={`${resultado.semCusto.pecas} peças`}
      />
    </Grade>
  );
}

function VisaoGeral({ periodo }: { periodo: PeriodoConsulta }) {
  const q = useRelatorioVisaoGeral(periodo);
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="space-y-6">
            <Grade>
              <Indicador
                rotulo="Receita bruta"
                valor={formatarMoeda(d.vendas.receitaBruta)}
                detalhe={`${d.vendas.quantidade} vendas · após devoluções ${formatarMoeda(d.vendas.receitaLiquida)}`}
              />
              <Indicador
                rotulo="Ticket médio"
                valor={formatarMoeda(d.vendas.ticketMedio)}
                detalhe={`${d.vendas.pecasVendidas} peças vendidas`}
              />
              <Indicador
                rotulo="Investido em mercadorias"
                valor={formatarMoeda(d.aquisicoes.mercadorias)}
                detalhe={`${d.aquisicoes.quantidade} aquisições · ${d.aquisicoes.pecasAdquiridas} peças`}
              />
              <Indicador
                rotulo="Desembolso"
                valor={formatarMoeda(d.aquisicoes.desembolso)}
                detalhe={`Operacional ${formatarMoeda(d.aquisicoes.operacional)}`}
              />
            </Grade>
            <CardsEstoque estoque={d.estoque} />
            <CardsResultado resultado={d.resultado} />
          </div>
        );
      }}
    </Carregando>
  );
}

function Aquisicoes({ periodo }: { periodo: PeriodoConsulta }) {
  const q = useRelatorioAquisicoes(periodo);
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="space-y-6">
            <Grade>
              <Indicador
                rotulo="Investimento"
                valor={formatarMoeda(d.totais.mercadorias)}
                detalhe={`${d.totais.quantidade} aquisições`}
              />
              <Indicador
                rotulo="Desembolso"
                valor={formatarMoeda(d.totais.desembolso)}
                detalhe={`Operacional ${formatarMoeda(d.totais.operacional)}`}
              />
              <Indicador
                rotulo="Peças"
                valor={`${d.totais.vendidas} / ${d.totais.pecasAdquiridas}`}
                detalhe="Vendidas / adquiridas"
              />
              <Indicador
                rotulo="Receita realizada"
                valor={formatarMoeda(d.totais.receitaRealizada)}
                detalhe={`Potencial restante ${formatarMoeda(d.totais.receitaPotencialRestante)}`}
              />
            </Grade>
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="font-display text-xl">Por aquisição</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Aquisição</TableHead>
                      <TableHead className="text-right">Desembolso</TableHead>
                      <TableHead className="text-right">Adquiridas</TableHead>
                      <TableHead className="text-right">Em estoque</TableHead>
                      <TableHead className="text-right">Vendidas</TableHead>
                      <TableHead className="text-right">Outras saídas</TableHead>
                      <TableHead className="text-right">% vendido</TableHead>
                      <TableHead className="text-right">Receita realizada</TableHead>
                      <TableHead className="text-right">Potencial restante</TableHead>
                      <TableHead className="text-right">Resultado bruto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.aquisicoes.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={10}
                          className="py-8 text-center text-sm text-muted-foreground"
                        >
                          Nenhuma aquisição confirmada no período.
                        </TableCell>
                      </TableRow>
                    ) : (
                      d.aquisicoes.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell>
                            <div className="font-medium">
                              {a.codAquisicao} · {a.local}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {a.cidade}-{a.uf} · {formatarData(a.data)}
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatarMoeda(a.desembolso)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{a.adquiridas}</TableCell>
                          <TableCell className="text-right tabular-nums">{a.emEstoque}</TableCell>
                          <TableCell className="text-right tabular-nums">{a.vendidas}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {a.outrasSaidas}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatarPercentual(a.percentualVendido)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatarMoeda(a.receitaRealizada)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatarMoeda(a.receitaPotencialRestante)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatarMoeda(a.resultadoBruto)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <BarraSerie
              titulo="Desembolso por local"
              descricao="Comparação entre locais de compra no período."
              serie={d.porLocal.map((l) => ({
                label: `${l.local} — ${l.cidade}-${l.uf}`,
                valor: l.desembolso,
              }))}
            />
          </div>
        );
      }}
    </Carregando>
  );
}

function Estoque() {
  const q = useRelatorioEstoque();
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="space-y-6">
            <CardsEstoque estoque={d.estoque} />
            <div className="grid gap-5 xl:grid-cols-3">
              <BarraSerie
                titulo="Peças por categoria"
                serie={d.porCategoria.map((c) => ({ label: c.rotulo, valor: c.pecas }))}
              />
              <BarraSerie
                titulo="Peças por tamanho"
                serie={d.porTamanho.map((c) => ({ label: c.rotulo, valor: c.pecas }))}
              />
              <BarraSerie
                titulo="Peças por cor"
                serie={d.porCor.map((c) => ({ label: c.rotulo, valor: c.pecas }))}
              />
            </div>
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="font-display text-xl">Entradas e saídas por mês</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Mês</TableHead>
                      <TableHead className="text-right">Aquisições</TableHead>
                      <TableHead className="text-right">Abertura</TableHead>
                      <TableHead className="text-right">Devoluções</TableHead>
                      <TableHead className="text-right">Outras entradas</TableHead>
                      <TableHead className="text-right">Vendas</TableHead>
                      <TableHead className="text-right">Ajustes de aquisição</TableHead>
                      <TableHead className="text-right">Outras saídas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.movimentacoesPorMes.map((m) => (
                      <TableRow key={m.mes}>
                        <TableCell className="capitalize">{m.rotulo}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.entradas.aquisicao}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.entradas.abertura}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.entradas.devolucao}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.entradas.outras}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{m.saidas.venda}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.saidas.ajusteAquisicao}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{m.saidas.outras}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        );
      }}
    </Carregando>
  );
}

function Vendas({ periodo }: { periodo: PeriodoConsulta }) {
  const q = useRelatorioVendas(periodo);
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="space-y-6">
            <Grade>
              <Indicador
                rotulo="Receita bruta"
                valor={formatarMoeda(d.resumo.receitaBruta)}
                detalhe={`Após devoluções ${formatarMoeda(d.resumo.receitaLiquida)}`}
              />
              <Indicador
                rotulo="Vendas"
                valor={String(d.resumo.quantidade)}
                detalhe={`${d.resumo.pecasVendidas} peças · ${d.resumo.canceladas} canceladas`}
              />
              <Indicador rotulo="Ticket médio" valor={formatarMoeda(d.resumo.ticketMedio)} />
              <Indicador rotulo="Descontos concedidos" valor={formatarMoeda(d.resumo.descontos)} />
            </Grade>
            <CardsResultado resultado={d.resultado} />
            <div className="grid gap-5 xl:grid-cols-2">
              <BarraSerie
                titulo="Receita por categoria"
                serie={d.porCategoria.map((c) => ({ label: c.rotulo, valor: c.receita }))}
              />
              <BarraSerie
                titulo="Produtos com maior receita"
                serie={d.porProduto.map((c) => ({ label: c.rotulo, valor: c.receita }))}
              />
              <BarraSerie
                titulo="Vendedoras (receita bruta)"
                serie={d.vendedores.map((v) => ({ label: v.nome, valor: v.receitaBruta }))}
              />
              <BarraSerie
                titulo="Evolução diária (receita bruta)"
                serie={d.evolucao
                  .filter((p) => p.vendas > 0)
                  .map((p) => ({
                    label: formatarData(`${p.data}T12:00:00Z`),
                    valor: p.receitaBruta,
                  }))}
              />
            </div>
          </div>
        );
      }}
    </Carregando>
  );
}

function Produtos({ periodo }: { periodo: PeriodoConsulta }) {
  const q = useRelatorioProdutos(periodo);
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="grid gap-5 xl:grid-cols-2">
            <BarraSerie
              titulo="Maior giro"
              descricao="Peças vendidas no período ÷ saldo médio."
              serie={d.maiorGiro.map((p) => ({
                label: `${p.codProduto} — ${p.nome}`,
                valor: p.giro,
              }))}
            />
            <BarraSerie
              titulo="Menor giro (com estoque)"
              descricao="Produtos parados: peças em estoque."
              serie={d.menorGiro.map((p) => ({
                label: `${p.codProduto} — ${p.nome}`,
                valor: p.saldo,
              }))}
              sufixo=" peças"
            />
            <BarraSerie
              titulo="Peças vendidas por categoria"
              serie={d.porCategoria.map((c) => ({ label: c.categoria, valor: c.vendidas }))}
            />
            <BarraSerie
              titulo="Receita por categoria"
              serie={d.porCategoria.map((c) => ({ label: c.categoria, valor: c.receita }))}
            />
          </div>
        );
      }}
    </Carregando>
  );
}

/** Item 4 — tabela de uma dimensão do relatório de tarifas. */
function TabelaTarifas({
  titulo,
  coluna,
  linhas,
}: {
  titulo: string;
  coluna: string;
  linhas: LinhaRelatorioTarifas[];
}) {
  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="font-display text-xl">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {linhas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pagamento com tarifa no período.</p>
        ) : (
          <table className="w-full text-sm" aria-label={titulo}>
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">{coluna}</th>
                <th className="py-1 pr-3 text-right font-medium">Pagamentos</th>
                <th className="py-1 pr-3 text-right font-medium">Processado</th>
                <th className="py-1 pr-3 text-right font-medium">Tarifas</th>
                <th className="py-1 pr-3 text-right font-medium">Absorvidas</th>
                <th className="py-1 pr-3 text-right font-medium">Repassadas</th>
                <th className="py-1 pr-3 text-right font-medium">Devolvido</th>
                <th className="py-1 pr-3 text-right font-medium">Acréscimo devolvido</th>
                <th className="py-1 pr-3 text-right font-medium">Tarifa não recuperada</th>
                <th className="py-1 text-right font-medium">Líquido estimado</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((linha) => (
                <tr key={linha.chave} className="border-t border-border tabular-nums">
                  <td className="py-1.5 pr-3">{linha.rotulo}</td>
                  <td className="py-1.5 pr-3 text-right">{linha.pagamentos}</td>
                  <td className="py-1.5 pr-3 text-right">{formatarMoeda(linha.valorProcessado)}</td>
                  <td className="py-1.5 pr-3 text-right">{formatarMoeda(linha.tarifas)}</td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatarMoeda(linha.tarifasAbsorvidas)}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatarMoeda(linha.tarifasRepassadas)}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatarMoeda(linha.valorOriginalDevolvido)}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatarMoeda(linha.acrescimosDevolvidos)}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatarMoeda(linha.tarifasNaoRecuperadas)}
                  </td>
                  <td className="py-1.5 text-right">{formatarMoeda(linha.liquidoEstimado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Item 4 — tarifas de adquirente do período, a partir dos snapshots (nunca da configuração atual). "Líquido estimado"
 * nunca é o valor recebido da adquirente; nada aqui é lucro.
 */
function Tarifas({ periodo }: { periodo: PeriodoConsulta }) {
  const q = useRelatorioTarifas(periodo);
  return (
    <Carregando {...q}>
      {() => {
        const d = q.data!;
        return (
          <div className="space-y-6">
            <Grade>
              <Indicador
                rotulo="Valor processado"
                valor={formatarMoeda(d.resumo.valorProcessado)}
                detalhe={`${d.resumo.pagamentos} pagamentos · compras ${formatarMoeda(d.resumo.valorOriginal)}`}
              />
              <Indicador
                rotulo="Total de tarifas"
                valor={formatarMoeda(d.resumo.tarifas)}
                detalhe={`Absorvidas pela loja ${formatarMoeda(d.resumo.tarifasAbsorvidas)}`}
              />
              <Indicador
                rotulo="Repassadas aos clientes"
                valor={formatarMoeda(d.resumo.tarifasRepassadas)}
                detalhe={`Acréscimos cobrados ${formatarMoeda(d.resumo.acrescimos)} (crédito acima de 3x)`}
              />
              <Indicador
                rotulo="Cancelamentos e devoluções"
                valor={formatarMoeda(d.resumo.valorOriginalDevolvido)}
                detalhe={`Acréscimos devolvidos ${formatarMoeda(d.resumo.acrescimosDevolvidos)} · retidos ${formatarMoeda(d.resumo.acrescimosRetidos)}`}
              />
              <Indicador
                rotulo="Tarifa não recuperada"
                valor={formatarMoeda(d.resumo.tarifasNaoRecuperadas)}
                detalhe="Tarifa da parte devolvida: a adquirente não devolve a tarifa (custo da loja)"
              />
              <Indicador
                rotulo="Líquido estimado"
                valor={formatarMoeda(d.resumo.liquidoEstimado)}
                detalhe="Estimativa pela tarifa configurada — não é o valor recebido"
              />
            </Grade>
            <TabelaTarifas titulo="Por adquirente" coluna="Adquirente" linhas={d.porAdquirente} />
            <div className="grid gap-5 xl:grid-cols-2">
              <TabelaTarifas titulo="Por modalidade" coluna="Modalidade" linhas={d.porModalidade} />
              <TabelaTarifas titulo="Por bandeira" coluna="Bandeira" linhas={d.porBandeira} />
            </div>
          </div>
        );
      }}
    </Carregando>
  );
}

/**
 * Aquisições (spec v3, seção 15.2) — Relatórios por aba. Período comum (padrão: mês corrente). Nunca confundir receita
 * realizada com potencial, custo real com estimado, nem apresentar lucro líquido.
 */
function RelatoriosPage() {
  const { aba } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const periodo: PeriodoConsulta = { de: de || undefined, ate: ate || undefined };
  const atual: Aba = aba ?? "visao-geral";

  return (
    <Page
      titulo="Relatórios"
      breadcrumbs={[{ label: "Gestão" }, { label: "Relatórios" }]}
      descricao="Aquisições, estoque, vendas, produtos e tarifas de adquirente. O período vale para todas as abas, exceto Estoque (sempre o atual)."
      acoes={
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="relatorios-de" className="text-xs">
              De
            </Label>
            <Input
              id="relatorios-de"
              type="date"
              value={de}
              onChange={(e) => setDe(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="relatorios-ate" className="text-xs">
              Até
            </Label>
            <Input
              id="relatorios-ate"
              type="date"
              value={ate}
              onChange={(e) => setAte(e.target.value)}
              className="w-40"
            />
          </div>
        </div>
      }
    >
      <Tabs
        value={atual}
        onValueChange={(valor) => void navigate({ search: { aba: valor as Aba } })}
      >
        <TabsList className="flex-wrap">
          <TabsTrigger value="visao-geral">Visão geral</TabsTrigger>
          <TabsTrigger value="aquisicoes">Aquisições</TabsTrigger>
          <TabsTrigger value="estoque">Estoque</TabsTrigger>
          <TabsTrigger value="vendas">Vendas</TabsTrigger>
          <TabsTrigger value="produtos">Produtos</TabsTrigger>
          <TabsTrigger value="tarifas">Tarifas</TabsTrigger>
        </TabsList>
        <TabsContent value="visao-geral" className="pt-4">
          {atual === "visao-geral" ? <VisaoGeral periodo={periodo} /> : null}
        </TabsContent>
        <TabsContent value="aquisicoes" className="pt-4">
          {atual === "aquisicoes" ? <Aquisicoes periodo={periodo} /> : null}
        </TabsContent>
        <TabsContent value="estoque" className="pt-4">
          {atual === "estoque" ? <Estoque /> : null}
        </TabsContent>
        <TabsContent value="vendas" className="pt-4">
          {atual === "vendas" ? <Vendas periodo={periodo} /> : null}
        </TabsContent>
        <TabsContent value="produtos" className="pt-4">
          {atual === "produtos" ? <Produtos periodo={periodo} /> : null}
        </TabsContent>
        <TabsContent value="tarifas" className="pt-4">
          {atual === "tarifas" ? <Tarifas periodo={periodo} /> : null}
        </TabsContent>
      </Tabs>
    </Page>
  );
}
