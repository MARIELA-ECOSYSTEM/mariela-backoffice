import { registerMock } from "./mock-transport";
import { db } from "./db";
import { aptoParaExclusaoEm } from "@/utils/produto";
import { listarAquisicoesMock } from "./aquisicoes.mock";
import type { MesReferencia, PontoEvolucaoVendas, ResumoDashboard } from "@/types/dashboard";
import type { VendaResumo } from "@/types/venda";

const MESES_DISPONIVEIS = 6;

function chaveMes(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
}

function labelMes(chave: string): string {
  const [ano, mes] = chave.split("-");
  const data = new Date(Number(ano), Number(mes) - 1, 1);
  return data.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function mesesDisponiveis(): MesReferencia[] {
  const lista: MesReferencia[] = [];
  for (let i = 0; i < MESES_DISPONIVEIS; i += 1) {
    const data = new Date();
    data.setDate(1);
    data.setMonth(data.getMonth() - i);
    const valor = chaveMes(data);
    lista.push({ valor, label: labelMes(valor) });
  }
  return lista;
}

function mesAnterior(chave: string): string {
  const [ano, mes] = chave.split("-");
  const data = new Date(Number(ano), Number(mes) - 2, 1);
  return chaveMes(data);
}

/** Vendas contabilizadas nos indicadores: canceladas nunca entram no faturamento. */
function faturaveis(): VendaResumo[] {
  return db.vendas.filter((venda) => venda.status !== "cancelada");
}

function doMes(vendas: VendaResumo[], chave: string): VendaResumo[] {
  return vendas.filter((venda) => chaveMes(new Date(venda.dataVenda)) === chave);
}

const arred = (valor: number) => Math.round(valor * 100) / 100;

function somar(vendas: VendaResumo[]): number {
  return arred(vendas.reduce((total, venda) => total + venda.valorFinal, 0));
}

function evolucaoDoMes(vendas: VendaResumo[], chave: string): PontoEvolucaoVendas[] {
  const [ano, mes] = chave.split("-").map(Number);
  const diasNoMes = new Date(ano!, mes!, 0).getDate();
  const pontos: PontoEvolucaoVendas[] = [];
  for (let dia = 1; dia <= diasNoMes; dia += 1) {
    const doDia = vendas.filter((venda) => new Date(venda.dataVenda).getDate() === dia);
    pontos.push({
      data: `${chave}-${String(dia).padStart(2, "0")}`,
      label: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}`,
      vendas: doDia.length,
      receitaBruta: somar(doDia),
    });
  }
  return pontos;
}

/** Contrato: GET /dashboard/resumo?mes=YYYY-MM — Dashboard SIMPLES (spec v3, seção 15.1). */
export function registerDashboardMocks(): void {
  registerMock("GET", "/dashboard/resumo", ({ query }) => {
    const meses = mesesDisponiveis();
    const pedido = String(query["mes"] ?? "");
    const mesReferencia = meses.some((m) => m.valor === pedido) ? pedido : meses[0]!.valor;
    const vendas = faturaveis();
    const doMesAtual = doMes(vendas, mesReferencia);
    const anterior = doMes(vendas, mesAnterior(mesReferencia));
    const hoje = new Date().toDateString();
    const vendasHoje = vendas.filter((v) => new Date(v.dataVenda).toDateString() === hoje);
    const receitaBruta = somar(doMesAtual);
    const receitaBrutaMesAnterior = somar(anterior);
    const estoque = db.produtos.reduce(
      (acc, p) => {
        const custo = p.custo;
        acc.pecas += p.quantidadeTotal;
        if (custo?.unitario != null && custo.classificacao === "real")
          acc.valorCustoReal += custo.unitario * p.quantidadeTotal;
        else if (custo?.unitario != null && custo.classificacao === "estimado")
          acc.valorCustoEstimado += custo.unitario * p.quantidadeTotal;
        else acc.pecasSemCusto += p.quantidadeTotal;
        return acc;
      },
      { pecas: 0, valorCustoReal: 0, valorCustoEstimado: 0, pecasSemCusto: 0 },
    );
    const aquisicoesMes = listarAquisicoesMock().filter(
      (a) => a.situacao === "confirmada" && a.data.slice(0, 7) === mesReferencia,
    );
    const resumo: ResumoDashboard = {
      mesReferencia,
      mesLabel: labelMes(mesReferencia),
      mesesDisponiveis: meses,
      vendasHoje: { quantidade: vendasHoje.length, receitaBruta: somar(vendasHoje) },
      mes: {
        vendas: doMesAtual.length,
        receitaBruta,
        receitaLiquida: arred(receitaBruta - doMesAtual.reduce((t, v) => t + v.valorDevolvido, 0)),
        ticketMedio: doMesAtual.length ? arred(receitaBruta / doMesAtual.length) : 0,
        receitaBrutaMesAnterior,
        variacaoPercentual: receitaBrutaMesAnterior
          ? arred(((receitaBruta - receitaBrutaMesAnterior) / receitaBrutaMesAnterior) * 100)
          : null,
      },
      estoque: {
        ...estoque,
        valorCustoReal: arred(estoque.valorCustoReal),
        valorCustoEstimado: arred(estoque.valorCustoEstimado),
      },
      aquisicoesMes: {
        quantidade: aquisicoesMes.length,
        pecas: aquisicoesMes.reduce((t, a) => t + a.quantidadeUnidades, 0),
        desembolso: arred(aquisicoesMes.reduce((t, a) => t + a.desembolsoTotal, 0)),
      },
      aptosExclusao: db.produtos.filter((p) => {
        const apto = aptoParaExclusaoEm(p);
        return apto !== null && apto.getTime() <= Date.now();
      }).length,
      evolucao: evolucaoDoMes(doMesAtual, mesReferencia),
    };
    return { data: resumo };
  });
}
