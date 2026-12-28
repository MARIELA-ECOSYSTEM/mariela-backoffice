import { registerMock } from "./mock-transport";
import { db } from "./db";
import { listarAquisicoesMock } from "./aquisicoes.mock";
import { precoFinal } from "@/utils/produto";
import { montarContasAReceber } from "@/utils/contas-a-receber";
import type { QueryParams } from "@/types/api";
import type { TarifaAplicada, VendaDetalhe } from "@/types/venda";
import { ROTULO_BANDEIRA } from "@/utils/tarifas";
import type {
  ComposicaoEstoque,
  LinhaDesempenho,
  LinhaGiroProduto,
  PeriodoRelatorio,
  RelatorioAquisicoes,
  RelatorioEstoque,
  RelatorioProdutos,
  RelatorioTarifas,
  RelatorioVendas,
  RelatorioVisaoGeral,
  ResultadoBruto,
  ResumoAquisicoesRelatorio,
  ResumoVendasRelatorio,
  ValoresEstoque,
} from "@/types/relatorio";

/**
 * Aquisições (spec v3, seção 15) — Relatórios de DEMONSTRAÇÃO, aproximados a partir dos dados do mock. O backend é a
 * autoridade dos cálculos (`relatorios.calculos.ts`); aqui só se respeitam as separações do contrato: receita
 * realizada × potencial, custo real × estimado, resultado bruto só com custo real.
 */
const arred = (valor: number) => Math.round(valor * 100) / 100;

function periodo(query: QueryParams): PeriodoRelatorio {
  const hoje = new Date();
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return {
    de: query["de"] ? String(query["de"]) : iso(inicio),
    ate: query["ate"] ? String(query["ate"]) : iso(hoje),
  };
}

function vendasDoPeriodo(p: PeriodoRelatorio): VendaDetalhe[] {
  return db.vendasDetalhes.filter((v) => {
    const dia = v.dataVenda.slice(0, 10);
    return dia >= p.de && dia <= p.ate;
  });
}

const validas = (vendas: VendaDetalhe[]) => vendas.filter((v) => v.status !== "cancelada");

function resumoVendas(vendas: VendaDetalhe[]): ResumoVendasRelatorio {
  const ok = validas(vendas);
  const receitaBruta = arred(ok.reduce((t, v) => t + v.valorFinal, 0));
  return {
    quantidade: ok.length,
    pecasVendidas: ok.reduce(
      (t, v) => t + v.itens.reduce((s, i) => s + i.quantidade - i.quantidadeDevolvida, 0),
      0,
    ),
    receitaBruta,
    receitaLiquida: arred(receitaBruta - ok.reduce((t, v) => t + v.valorDevolvido, 0)),
    ticketMedio: ok.length ? arred(receitaBruta / ok.length) : 0,
    descontos: arred(ok.reduce((t, v) => t + v.descontoTotal, 0)),
    canceladas: vendas.length - ok.length,
  };
}

function resultadoBruto(vendas: VendaDetalhe[]): ResultadoBruto {
  const r: ResultadoBruto = {
    custoReal: { pecas: 0, receita: 0, custo: 0, resultadoBruto: 0 },
    custoEstimado: { pecas: 0, receita: 0, custoEstimado: 0 },
    semCusto: { pecas: 0, receita: 0 },
  };
  for (const venda of validas(vendas))
    for (const item of venda.itens) {
      const pecas = item.quantidade - item.quantidadeDevolvida;
      if (pecas <= 0) continue;
      const receita = (item.receitaLiquida ?? item.subtotal) * (pecas / item.quantidade);
      if (item.custoClassificacao === "real" && item.custoUnitario != null) {
        r.custoReal.pecas += pecas;
        r.custoReal.receita += receita;
        r.custoReal.custo += item.custoUnitario * pecas;
      } else if (item.custoClassificacao === "estimado" && item.custoUnitario != null) {
        r.custoEstimado.pecas += pecas;
        r.custoEstimado.receita += receita;
        r.custoEstimado.custoEstimado += item.custoUnitario * pecas;
      } else {
        r.semCusto.pecas += pecas;
        r.semCusto.receita += receita;
      }
    }
  r.custoReal.receita = arred(r.custoReal.receita);
  r.custoReal.custo = arred(r.custoReal.custo);
  r.custoReal.resultadoBruto = arred(r.custoReal.receita - r.custoReal.custo);
  r.custoEstimado.receita = arred(r.custoEstimado.receita);
  r.custoEstimado.custoEstimado = arred(r.custoEstimado.custoEstimado);
  r.semCusto.receita = arred(r.semCusto.receita);
  return r;
}

function valoresEstoque(): ValoresEstoque {
  const v: ValoresEstoque = {
    pecas: 0,
    pecasCustoReal: 0,
    valorCustoReal: 0,
    pecasCustoEstimado: 0,
    valorCustoEstimado: 0,
    pecasSemCusto: 0,
    valorVendaPotencial: 0,
  };
  for (const p of db.produtos) {
    const q = p.quantidadeTotal;
    v.pecas += q;
    v.valorVendaPotencial += precoFinal(p) * q;
    if (p.custo?.unitario != null && p.custo.classificacao === "real") {
      v.pecasCustoReal += q;
      v.valorCustoReal += p.custo.unitario * q;
    } else if (p.custo?.unitario != null && p.custo.classificacao === "estimado") {
      v.pecasCustoEstimado += q;
      v.valorCustoEstimado += p.custo.unitario * q;
    } else v.pecasSemCusto += q;
  }
  return {
    ...v,
    valorCustoReal: arred(v.valorCustoReal),
    valorCustoEstimado: arred(v.valorCustoEstimado),
    valorVendaPotencial: arred(v.valorVendaPotencial),
  };
}

function resumoAquisicoes(
  p: PeriodoRelatorio,
): ResumoAquisicoesRelatorio & { lista: ReturnType<typeof listarAquisicoesMock>[number][] } {
  const lista = listarAquisicoesMock().filter(
    (a) =>
      a.situacao === "confirmada" && a.data.slice(0, 10) >= p.de && a.data.slice(0, 10) <= p.ate,
  );
  return {
    lista,
    quantidade: lista.length,
    pecasAdquiridas: lista.reduce((t, a) => t + a.quantidadeUnidades, 0),
    mercadorias: arred(lista.reduce((t, a) => t + a.totalMercadorias, 0)),
    operacional: arred(lista.reduce((t, a) => t + a.valorOperacional, 0)),
    desembolso: arred(lista.reduce((t, a) => t + a.desembolsoTotal, 0)),
  };
}

function composicao(
  chaveDe: (cor: string, tamanho: string, categoria: string) => string,
): ComposicaoEstoque[] {
  const mapa = new Map<string, ComposicaoEstoque>();
  for (const p of db.produtos)
    for (const v of p.variantes)
      for (const t of v.tamanhos) {
        if (t.quantidade <= 0) continue;
        const rotulo = chaveDe(v.cor, t.tamanho, p.categoria);
        const linha = mapa.get(rotulo) ?? {
          rotulo,
          pecas: 0,
          valorCustoReal: 0,
          valorCustoEstimado: 0,
        };
        linha.pecas += t.quantidade;
        if (p.custo?.unitario != null && p.custo.classificacao === "real")
          linha.valorCustoReal = arred(linha.valorCustoReal + p.custo.unitario * t.quantidade);
        else if (p.custo?.unitario != null && p.custo.classificacao === "estimado")
          linha.valorCustoEstimado = arred(
            linha.valorCustoEstimado + p.custo.unitario * t.quantidade,
          );
        mapa.set(rotulo, linha);
      }
  return [...mapa.values()].sort((a, b) => b.pecas - a.pecas);
}

function desempenho(
  vendas: VendaDetalhe[],
  chaveDe: (item: VendaDetalhe["itens"][number]) => [string, string],
): LinhaDesempenho[] {
  const mapa = new Map<string, LinhaDesempenho>();
  for (const venda of validas(vendas))
    for (const item of venda.itens) {
      const [chave, rotulo] = chaveDe(item);
      const linha = mapa.get(chave) ?? { chave, rotulo, pecas: 0, receita: 0 };
      linha.pecas += item.quantidade - item.quantidadeDevolvida;
      linha.receita = arred(linha.receita + (item.receitaLiquida ?? item.subtotal));
      mapa.set(chave, linha);
    }
  return [...mapa.values()].sort((a, b) => b.receita - a.receita);
}

export function registerRelatoriosMocks(): void {
  // Fase 8.6 (C-13) — mesma regra do backend, sobre as vendas do mock.
  registerMock("GET", "/relatorios/contas-a-receber", () => ({
    data: montarContasAReceber(db.vendasDetalhes),
  }));

  registerMock("GET", "/relatorios/visao-geral", ({ query }) => {
    const p = periodo(query);
    const vendas = vendasDoPeriodo(p);
    const { lista: _lista, ...aquisicoes } = resumoAquisicoes(p);
    const data: RelatorioVisaoGeral = {
      periodo: p,
      vendas: resumoVendas(vendas),
      aquisicoes,
      estoque: valoresEstoque(),
      resultado: resultadoBruto(vendas),
    };
    return { data };
  });

  registerMock("GET", "/relatorios/aquisicoes", ({ query }) => {
    const p = periodo(query);
    const { lista, ...totais } = resumoAquisicoes(p);
    const linhas = lista.map((a) => {
      const emEstoque = a.itens.reduce(
        (t, i) => t + (db.produtos.find((x) => x.id === i.produtoId)?.quantidadeTotal ?? 0),
        0,
      );
      const vendidas = Math.max(0, a.quantidadeUnidades - emEstoque);
      const restante = arred(
        a.itens.reduce(
          (t, i) =>
            t +
            (db.produtos.find((x) => x.id === i.produtoId)?.quantidadeTotal ?? 0) * i.precoSugerido,
          0,
        ),
      );
      return {
        id: a.id,
        codAquisicao: a.codAquisicao,
        data: a.data,
        local: a.local,
        cidade: a.cidade,
        uf: a.uf,
        mercadorias: a.totalMercadorias,
        operacional: a.valorOperacional,
        desembolso: a.desembolsoTotal,
        adquiridas: a.quantidadeUnidades,
        emEstoque,
        vendidas,
        devolvidas: 0,
        outrasSaidas: 0,
        percentualVendido: a.quantidadeUnidades
          ? arred((vendidas / a.quantidadeUnidades) * 100)
          : 0,
        receitaRealizada: 0,
        receitaPotencialAquisicao: a.receitaPotencial,
        receitaPotencialRestante: restante,
        resultadoBruto: 0,
      };
    });
    const porLocal = new Map<string, RelatorioAquisicoes["porLocal"][number]>();
    for (const l of linhas) {
      const chave = `${l.local}|${l.cidade}|${l.uf}`;
      const atual = porLocal.get(chave) ?? {
        local: l.local,
        cidade: l.cidade,
        uf: l.uf,
        aquisicoes: 0,
        adquiridas: 0,
        mercadorias: 0,
        operacional: 0,
        desembolso: 0,
        vendidas: 0,
        receitaRealizada: 0,
      };
      atual.aquisicoes += 1;
      atual.adquiridas += l.adquiridas;
      atual.mercadorias = arred(atual.mercadorias + l.mercadorias);
      atual.operacional = arred(atual.operacional + l.operacional);
      atual.desembolso = arred(atual.desembolso + l.desembolso);
      atual.vendidas += l.vendidas;
      porLocal.set(chave, atual);
    }
    const data: RelatorioAquisicoes = {
      periodo: p,
      aquisicoes: linhas,
      porLocal: [...porLocal.values()],
      totais: {
        ...totais,
        vendidas: linhas.reduce((t, l) => t + l.vendidas, 0),
        receitaRealizada: 0,
        receitaPotencialRestante: arred(linhas.reduce((t, l) => t + l.receitaPotencialRestante, 0)),
      },
    };
    return { data };
  });

  registerMock("GET", "/relatorios/estoque", () => {
    const data: RelatorioEstoque = {
      estoque: valoresEstoque(),
      porCategoria: composicao((_c, _t, categoria) => categoria),
      porTamanho: composicao((_c, tamanho) => tamanho),
      porCor: composicao((cor) => cor),
      movimentacoesPorMes: [],
    };
    return { data };
  });

  registerMock("GET", "/relatorios/vendas", ({ query }) => {
    const p = periodo(query);
    const vendas = vendasDoPeriodo(p);
    const evolucao = new Map<string, { data: string; vendas: number; receitaBruta: number }>();
    const vendedores = new Map<string, RelatorioVendas["vendedores"][number]>();
    for (const v of validas(vendas)) {
      const dia = v.dataVenda.slice(0, 10);
      const ponto = evolucao.get(dia) ?? { data: dia, vendas: 0, receitaBruta: 0 };
      ponto.vendas += 1;
      ponto.receitaBruta = arred(ponto.receitaBruta + v.valorFinal);
      evolucao.set(dia, ponto);
      if (v.vendedorId) {
        const vend = vendedores.get(v.vendedorId) ?? {
          vendedorId: v.vendedorId,
          nome: v.vendedorNome,
          vendas: 0,
          receitaBruta: 0,
        };
        vend.vendas += 1;
        vend.receitaBruta = arred(vend.receitaBruta + v.valorFinal);
        vendedores.set(v.vendedorId, vend);
      }
    }
    const data: RelatorioVendas = {
      periodo: p,
      resumo: resumoVendas(vendas),
      evolucao: [...evolucao.values()].sort((a, b) => a.data.localeCompare(b.data)),
      porCategoria: desempenho(vendas, (i) => [i.categoria, i.categoria]),
      porProduto: desempenho(vendas, (i) => [i.produtoId, `${i.codProduto} — ${i.nome}`]).slice(
        0,
        20,
      ),
      vendedores: [...vendedores.values()].sort((a, b) => b.receitaBruta - a.receitaBruta),
      resultado: resultadoBruto(vendas),
    };
    return { data };
  });

  /** Item 4 — tarifas dos pagamentos do período (snapshots), como `montarRelatorioTarifas` do backend. */
  registerMock("GET", "/relatorios/tarifas", ({ query }) => {
    const p = periodo(query);
    type Acc = {
      pagamentos: number;
      o: number;
      p: number;
      t: number;
      a: number;
      l: number;
      ab: number;
      re: number;
      od: number;
      ad: number;
      tr: number;
      tn: number;
    };
    const vazio = (): Acc => ({
      pagamentos: 0,
      o: 0,
      p: 0,
      t: 0,
      a: 0,
      l: 0,
      ab: 0,
      re: 0,
      od: 0,
      ad: 0,
      tr: 0,
      tn: 0,
    });
    type Estornos = { od: number; ad: number; tr: number; tn: number };
    const c = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
    const resumo = vazio();
    const grupos = {
      adq: new Map<string, { rotulo: string; acc: Acc }>(),
      mod: new Map<string, { rotulo: string; acc: Acc }>(),
      band: new Map<string, { rotulo: string; acc: Acc }>(),
    };
    const somar = (acc: Acc, t: TarifaAplicada, e: Estornos | undefined) => {
      if (e) {
        acc.od += e.od;
        acc.ad += e.ad;
        acc.tr += e.tr;
        acc.tn += e.tn;
      }
      acc.pagamentos += 1;
      acc.o += c(t.valorOriginal ?? t.valorBruto);
      acc.p += c(t.valorBruto);
      acc.t += c(t.valorTarifa);
      acc.a += c(t.acrescimo);
      acc.l += c(t.valorLiquido);
      if (t.responsavel === "CLIENTE") acc.re += c(t.valorTarifa);
      else acc.ab += c(t.valorTarifa);
    };
    const em = (mapa: Map<string, { rotulo: string; acc: Acc }>, chave: string, rotulo: string) => {
      const item = mapa.get(chave) ?? { rotulo, acc: vazio() };
      mapa.set(chave, item);
      return item.acc;
    };
    const rotulosModalidade: Record<string, string> = {
      debito: "Débito",
      credito: "Crédito",
      pix: "PIX",
    };
    // Item 4 — vendas canceladas também entram (a tarifa original não some); os estornos vêm dos eventos.
    for (const venda of db.vendasDetalhes) {
      const estornos = new Map<string, Estornos>();
      for (const evento of venda.cancelamentos ?? []) {
        for (const e of evento.estornos ?? []) {
          const atual = estornos.get(e.pagamentoId) ?? { od: 0, ad: 0, tr: 0, tn: 0 };
          estornos.set(e.pagamentoId, {
            od: atual.od + c(e.valorOriginalDevolvido),
            ad: atual.ad + c(e.acrescimoDevolvido),
            tr: atual.tr + c(e.tarifaRecuperada),
            tn: atual.tn + c(e.tarifaNaoRecuperada),
          });
        }
      }
      for (const pagamento of venda.pagamentos) {
        const t = pagamento.tarifaAplicada;
        const dia = pagamento.dataPagamento.slice(0, 10);
        if (!t || dia < p.de || dia > p.ate) continue;
        const e = estornos.get(pagamento.id);
        somar(resumo, t, e);
        somar(
          em(
            grupos.adq,
            t.adquirenteId ?? "SEM_ADQUIRENTE",
            t.adquirenteId ? (t.adquirenteNome ?? t.adquirenteId) : "Sem adquirente",
          ),
          t,
          e,
        );
        somar(em(grupos.mod, t.modalidade, rotulosModalidade[t.modalidade] ?? t.modalidade), t, e);
        if (t.modalidade !== "pix")
          somar(
            em(
              grupos.band,
              t.bandeira ?? "NAO_REGISTRADA",
              t.bandeira ? ROTULO_BANDEIRA[t.bandeira] : "Não registrada",
            ),
            t,
            e,
          );
      }
    }
    const totais = (acc: Acc) => ({
      pagamentos: acc.pagamentos,
      valorOriginal: acc.o / 100,
      valorProcessado: acc.p / 100,
      tarifas: acc.t / 100,
      acrescimos: acc.a / 100,
      liquidoEstimado: acc.l / 100,
      tarifasAbsorvidas: acc.ab / 100,
      tarifasRepassadas: acc.re / 100,
      valorOriginalDevolvido: acc.od / 100,
      acrescimosDevolvidos: acc.ad / 100,
      acrescimosRetidos: (acc.a - acc.ad) / 100,
      tarifasRecuperadas: acc.tr / 100,
      tarifasNaoRecuperadas: acc.tn / 100,
    });
    const linhas = (mapa: Map<string, { rotulo: string; acc: Acc }>) =>
      [...mapa.entries()]
        .map(([chave, { rotulo, acc }]) => ({ chave, rotulo, ...totais(acc) }))
        .sort((a, b) => b.valorProcessado - a.valorProcessado);
    const data: RelatorioTarifas = {
      periodo: p,
      resumo: totais(resumo),
      porAdquirente: linhas(grupos.adq),
      porModalidade: linhas(grupos.mod),
      porBandeira: linhas(grupos.band),
    };
    return { data };
  });

  registerMock("GET", "/relatorios/produtos", ({ query }) => {
    const p = periodo(query);
    const vendidasPorProduto = new Map<string, number>();
    for (const v of validas(vendasDoPeriodo(p)))
      for (const i of v.itens)
        vendidasPorProduto.set(
          i.produtoId,
          (vendidasPorProduto.get(i.produtoId) ?? 0) + i.quantidade - i.quantidadeDevolvida,
        );
    const linhas: LinhaGiroProduto[] = db.produtos.map((produto) => {
      const vendidas = vendidasPorProduto.get(produto.id) ?? 0;
      const base = vendidas + produto.quantidadeTotal;
      return {
        produtoId: produto.id,
        codProduto: produto.codProduto,
        nome: produto.nome,
        categoria: produto.categoria,
        vendidas,
        saldo: produto.quantidadeTotal,
        giro: base ? arred((vendidas / base) * 100) : 0,
      };
    });
    const ordenadas = [...linhas].sort((a, b) => b.giro - a.giro || b.vendidas - a.vendidas);
    const porCategoria = new Map<string, RelatorioProdutos["porCategoria"][number]>();
    for (const l of linhas) {
      const c = porCategoria.get(l.categoria) ?? {
        categoria: l.categoria,
        vendidas: 0,
        receita: 0,
        saldo: 0,
      };
      c.vendidas += l.vendidas;
      c.saldo += l.saldo;
      porCategoria.set(l.categoria, c);
    }
    const data: RelatorioProdutos = {
      periodo: p,
      maiorGiro: ordenadas.slice(0, 10),
      menorGiro: ordenadas
        .filter((l) => l.saldo > 0)
        .reverse()
        .slice(0, 10),
      porCategoria: [...porCategoria.values()],
    };
    return { data };
  });
}
