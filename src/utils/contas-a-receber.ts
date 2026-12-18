import type { ClienteAReceber, ContasAReceber, ParcelaAReceber } from "@/types/relatorio";
import type { VendaDetalhe } from "@/types/venda";
import { dataCivilNoFuso, diasEntre } from "@/utils/data-brasilia";

/**
 * Fase 8.6 (C-13) — mesma regra de `montarContasAReceber` do backend (`relatorios/contas-a-receber.ts`), usada pelo
 * modo de demonstração: parcelas com saldo de vendas não canceladas, agrupadas por cliente; vencida = vencimento
 * antes de HOJE no fuso da loja; somas em centavos; ordem: mais vencido primeiro, depois vencimento mais próximo,
 * depois nome.
 */
const centavos = (valor: number) => Math.round(valor * 100);
const reais = (valor: number) => Math.round(valor) / 100;

type VendaParaReceber = Pick<
  VendaDetalhe,
  "id" | "codigo" | "dataVenda" | "clienteId" | "clienteNome" | "status" | "parcelas"
>;

export function montarContasAReceber(
  vendas: readonly VendaParaReceber[],
  agora: Date = new Date(),
): ContasAReceber {
  const hoje = dataCivilNoFuso(agora);
  const porCliente = new Map<string, ClienteAReceber & { emAbertoC: number; vencidoC: number }>();
  for (const venda of vendas) {
    if (venda.status === "cancelada") continue;
    const parcelas: ParcelaAReceber[] = [];
    let saldoVendaC = 0;
    for (const parcela of venda.parcelas ?? []) {
      const saldo = parcela.pagoEm
        ? 0
        : reais(Math.max(0, centavos(parcela.valor) - centavos(parcela.valorRecebido ?? 0)));
      if (saldo === 0) continue;
      const atraso = diasEntre(dataCivilNoFuso(new Date(parcela.vencimento)), hoje);
      parcelas.push({
        numero: parcela.numero,
        total: parcela.total,
        vencimento: parcela.vencimento,
        valor: parcela.valor,
        valorRecebido: parcela.valorRecebido ?? 0,
        saldo,
        situacao: parcela.situacao,
        vencida: atraso > 0,
        diasEmAtraso: Math.max(0, atraso),
      });
      saldoVendaC += centavos(saldo);
    }
    if (parcelas.length === 0) continue;
    const chave = venda.clienteId ?? `sem-cliente:${venda.clienteNome}`;
    const cliente = porCliente.get(chave) ?? {
      clienteId: venda.clienteId,
      clienteNome: venda.clienteNome,
      totalEmAberto: 0,
      totalVencido: 0,
      parcelasEmAberto: 0,
      parcelasVencidas: 0,
      proximoVencimento: null,
      vendas: [],
      emAbertoC: 0,
      vencidoC: 0,
    };
    for (const parcela of parcelas) {
      cliente.emAbertoC += centavos(parcela.saldo);
      cliente.parcelasEmAberto += 1;
      if (parcela.vencida) {
        cliente.vencidoC += centavos(parcela.saldo);
        cliente.parcelasVencidas += 1;
      }
      if (
        !cliente.proximoVencimento ||
        Date.parse(parcela.vencimento) < Date.parse(cliente.proximoVencimento)
      ) {
        cliente.proximoVencimento = parcela.vencimento;
      }
    }
    cliente.vendas.push({
      vendaId: venda.id,
      codigo: venda.codigo,
      dataVenda: venda.dataVenda,
      saldo: reais(saldoVendaC),
      parcelas,
    });
    porCliente.set(chave, cliente);
  }
  const instante = (iso: string | null) => (iso ? Date.parse(iso) : Infinity);
  const clientes = [...porCliente.values()]
    .map(({ emAbertoC, vencidoC, ...cliente }) => ({
      ...cliente,
      totalEmAberto: reais(emAbertoC),
      totalVencido: reais(vencidoC),
    }))
    .sort(
      (a, b) =>
        b.totalVencido - a.totalVencido ||
        instante(a.proximoVencimento) - instante(b.proximoVencimento) ||
        a.clienteNome.localeCompare(b.clienteNome, "pt-BR"),
    );
  const soma = (f: (c: ClienteAReceber) => number) =>
    reais(clientes.reduce((total, c) => total + centavos(f(c)), 0));
  return {
    geradoEm: agora.toISOString(),
    resumo: {
      totalEmAberto: soma((c) => c.totalEmAberto),
      totalVencido: soma((c) => c.totalVencido),
      clientes: clientes.length,
      parcelasEmAberto: clientes.reduce((total, c) => total + c.parcelasEmAberto, 0),
      parcelasVencidas: clientes.reduce((total, c) => total + c.parcelasVencidas, 0),
    },
    clientes,
  };
}
