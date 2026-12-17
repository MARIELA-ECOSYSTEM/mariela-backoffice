import type { Cliente } from "@/types/cliente";
import {
  dataCivilNoFuso,
  diasEntre,
  ehAnoBissexto,
  somarDias,
  type DataCivil,
} from "@/utils/data-brasilia";

/**
 * Regras de apresentação/relacionamento de clientes.
 * Ficam fora dos componentes para permitir que o NestJS assuma o cálculo
 * (recência, aniversariantes) sem alterar a UI.
 */

export type JanelaSemCompra = "1m" | "3m" | "6m";

export const OPCOES_SEM_COMPRA: { valor: JanelaSemCompra; label: string; meses: number }[] = [
  { valor: "1m", label: "Mais de 1 mês sem comprar", meses: 1 },
  { valor: "3m", label: "Mais de 3 meses sem comprar", meses: 3 },
  { valor: "6m", label: "Mais de 6 meses sem comprar", meses: 6 },
];

function inicioDoDia(data: Date): Date {
  const copia = new Date(data);
  copia.setHours(0, 0, 0, 0);
  return copia;
}

/** Data-limite da janela: clientes com última compra anterior a ela entram no filtro. */
export function limiteSemCompra(meses: number, hoje = new Date()): Date {
  const limite = inicioDoDia(hoje);
  limite.setMonth(limite.getMonth() - meses);
  return limite;
}

/** Quem nunca comprou também é considerado "sem compra recente". */
export function semCompraDesde(cliente: Cliente, meses: number, hoje = new Date()): boolean {
  if (!cliente.ultimaCompra) return true;
  return new Date(cliente.ultimaCompra).getTime() < limiteSemCompra(meses, hoje).getTime();
}

export function janelaSemCompra(valor: string): number {
  return OPCOES_SEM_COMPRA.find((opcao) => opcao.valor === valor)?.meses ?? 0;
}

/** Texto da última compra: "Nunca comprou" quando não há histórico. */
export function rotuloUltimaCompra(iso: string | null): string {
  if (!iso) return "Nunca comprou";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Idade em anos completos, quando a data de nascimento está disponível. */
export function idade(dataNascimento: string | null, hoje = new Date()): number | null {
  if (!dataNascimento) return null;
  const nascimento = new Date(`${dataNascimento.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(nascimento.getTime())) return null;
  let anos = hoje.getFullYear() - nascimento.getFullYear();
  const mesDiff = hoje.getMonth() - nascimento.getMonth();
  if (mesDiff < 0 || (mesDiff === 0 && hoje.getDate() < nascimento.getDate())) anos -= 1;
  return anos >= 0 && anos < 130 ? anos : null;
}

/** Data de nascimento formatada como dia/mês. */
export function diaMesNascimento(dataNascimento: string | null): string {
  if (!dataNascimento) return "—";
  const [, mes, dia] = dataNascimento.slice(0, 10).split("-");
  return mes && dia ? `${dia}/${mes}` : "—";
}

export type PeriodoAniversario = "hoje" | "amanha" | "semana" | "mes";

export const PERIODOS_ANIVERSARIO: { valor: PeriodoAniversario; label: string }[] = [
  { valor: "hoje", label: "Hoje" },
  { valor: "amanha", label: "Amanhã" },
  { valor: "semana", label: "Esta semana" },
  { valor: "mes", label: "Este mês" },
];

/** Mês e dia de nascimento (`AAAA-MM-DD…`); `null` se ausente ou inválido. */
function mesEDiaDeNascimento(dataNascimento: string | null): { mes: number; dia: number } | null {
  if (!dataNascimento) return null;
  const partes = dataNascimento.slice(0, 10).split("-");
  const mes = Number(partes[1]);
  const dia = Number(partes[2]);
  return mes && dia ? { mes, dia } : null;
}

/**
 * Fase 8.3 (DT-03) — dia em que o aniversário é comemorado no `ano`: 29/02 vira 28/02 em ano NÃO bissexto (mesma
 * regra do backend, Fase 8.1); qualquer outra data é a própria.
 */
function aniversarioNoAno(mes: number, dia: number, ano: number): DataCivil {
  if (mes === 2 && dia === 29 && !ehAnoBissexto(ano)) return { ano, mes: 2, dia: 28 };
  return { ano, mes, dia };
}

/**
 * Aniversário cai no período informado: hoje; amanhã; semana = hoje + os 7 dias seguintes; mês = mês corrente.
 *
 * Fase 8.3 (DT-03) — "hoje" é a data CIVIL de Brasília (nunca a do fuso do navegador nem UTC: às 22h30 de 28/02 em
 * Brasília já é 01/03 em UTC) e quem nasceu em 29/02 faz aniversário em 28/02 nos anos não bissextos. Mesma regra e
 * mesma janela do filtro do backend (`clientes-filtros.util.ts`, Fase 8.1).
 */
export function aniversarioNoPeriodo(
  dataNascimento: string | null,
  periodo: PeriodoAniversario,
  hoje = new Date(),
): boolean {
  const nascimento = mesEDiaDeNascimento(dataNascimento);
  if (!nascimento) return false;
  const base = dataCivilNoFuso(hoje);
  if (periodo === "mes") return nascimento.mes === base.mes;

  const primeiro = periodo === "amanha" ? 1 : 0;
  const ultimo = periodo === "hoje" ? 0 : periodo === "amanha" ? 1 : 7;
  for (let offset = primeiro; offset <= ultimo; offset += 1) {
    const alvo = somarDias(base, offset);
    const comemorado = aniversarioNoAno(nascimento.mes, nascimento.dia, alvo.ano);
    if (comemorado.mes === alvo.mes && comemorado.dia === alvo.dia) return true;
  }
  return false;
}

/** Dias até o próximo aniversário (0 = hoje, data civil de Brasília; 29/02 → 28/02 em ano não bissexto). */
export function diasAteAniversario(dataNascimento: string | null, hoje = new Date()): number {
  const nascimento = mesEDiaDeNascimento(dataNascimento);
  if (!nascimento) return Number.MAX_SAFE_INTEGER;
  const base = dataCivilNoFuso(hoje);
  let proximo = aniversarioNoAno(nascimento.mes, nascimento.dia, base.ano);
  if (diasEntre(base, proximo) < 0)
    proximo = aniversarioNoAno(nascimento.mes, nascimento.dia, base.ano + 1);
  return diasEntre(base, proximo);
}

/**
 * Telefone é o único número do cliente e serve também como WhatsApp.
 * `numeroWhatsapp` existe apenas para deixar a intenção explícita na UI.
 */
export function numeroWhatsapp(cliente: Pick<Cliente, "telefone">): string {
  return cliente.telefone.trim();
}

/** Somente dígitos — formato consistente para persistência/envio. */
export function normalizarTelefone(valor: string): string {
  return valor.replace(/\D/g, "").slice(0, 13);
}

/** Máscara de exibição/entrada: (83) 99999-9999. */
export function formatarTelefone(valor: string): string {
  const digitos = normalizarTelefone(valor);
  if (digitos.length === 0) return "";
  if (digitos.length <= 2) return `(${digitos}`;
  const ddd = digitos.slice(0, 2);
  const resto = digitos.slice(2);
  if (resto.length <= 4) return `(${ddd}) ${resto}`;
  const corte = resto.length > 8 ? 5 : 4;
  return `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte, corte + 4)}`;
}

/** Telefone válido para uso no WhatsApp: DDD + 8 ou 9 dígitos. */
export function telefoneValido(valor: string): boolean {
  const digitos = normalizarTelefone(valor);
  return digitos.length === 10 || digitos.length === 11;
}

export type OrdenacaoCliente =
  | "nome-asc"
  | "nome-desc"
  | "compras-desc"
  | "compras-asc"
  | "valor-desc"
  | "valor-asc"
  | "compra-recente"
  | "compra-antiga"
  | "sem-compra";

export const OPCOES_ORDENACAO: { valor: OrdenacaoCliente; label: string }[] = [
  { valor: "nome-asc", label: "Nome: A → Z" },
  { valor: "nome-desc", label: "Nome: Z → A" },
  { valor: "compras-desc", label: "Mais compras" },
  { valor: "compras-asc", label: "Menos compras" },
  { valor: "valor-desc", label: "Maior valor comprado" },
  { valor: "valor-asc", label: "Menor valor comprado" },
  { valor: "compra-recente", label: "Compra mais recente" },
  { valor: "compra-antiga", label: "Compra mais antiga" },
  { valor: "sem-compra", label: "Clientes sem compra recente" },
];

function tempoUltimaCompra(cliente: Cliente): number {
  return cliente.ultimaCompra ? new Date(cliente.ultimaCompra).getTime() : 0;
}

export function ordenarClientes(lista: Cliente[], ordem: OrdenacaoCliente): Cliente[] {
  const copia = [...lista];
  const porNome = (a: Cliente, b: Cliente) => a.nome.localeCompare(b.nome, "pt-BR");
  switch (ordem) {
    case "nome-asc":
      return copia.sort(porNome);
    case "nome-desc":
      return copia.sort((a, b) => porNome(b, a));
    case "compras-desc":
      return copia.sort((a, b) => b.compras - a.compras || porNome(a, b));
    case "compras-asc":
      return copia.sort((a, b) => a.compras - b.compras || porNome(a, b));
    case "valor-desc":
      return copia.sort((a, b) => b.totalComprado - a.totalComprado || porNome(a, b));
    case "valor-asc":
      return copia.sort((a, b) => a.totalComprado - b.totalComprado || porNome(a, b));
    case "compra-recente":
      return copia.sort((a, b) => tempoUltimaCompra(b) - tempoUltimaCompra(a) || porNome(a, b));
    case "compra-antiga":
      // Nunca comprou vem primeiro (sem histórico = maior necessidade de contato).
      return copia.sort((a, b) => tempoUltimaCompra(a) - tempoUltimaCompra(b) || porNome(a, b));
    case "sem-compra":
    default:
      return copia.sort((a, b) => tempoUltimaCompra(a) - tempoUltimaCompra(b) || porNome(a, b));
  }
}
