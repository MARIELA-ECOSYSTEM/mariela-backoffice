import type { EstadoArmazenamento, MotivoModoLegado } from "@/services/auth/sessao-nativa";

/**
 * Fase 22.8.8.8.2.2 (M8.2.2) — controle do aviso de MODO LEGADO (o app desktop sem o Windows Credential Manager: desde
 * a Fase 8.6 a sessão fica só em memória, até fechar o aplicativo). Substitui o "uma vez por contexto" da M4, que suprimia o aviso quando o MOTIVO
 * mudava.
 *
 * Regras (avaliadas a cada chamada de `avaliar`, sempre com o estado ATUAL do armazenamento):
 * - Entrou em modo legado por um motivo ainda não avisado → avisa.
 * - Mesmo motivo de novo (re-renderização, nova validação, StrictMode) → não repete.
 * - Motivo diferente → avisa de novo.
 * - Estado normal (`web`/`nativo`) → nunca avisa e "esquece" o último motivo: um novo ingresso no modo legado volta a
 *   avisar, mesmo que pelo motivo anterior.
 * - Estado ainda desconhecido (`null`: preparação não terminou) → nada muda.
 *
 * Mensagens genéricas: nenhuma inclui o identificador do motivo, tokens, conteúdo do cofre ou detalhes do Windows.
 * A atualização do "último motivo" é síncrona: chamadas próximas ou concorrentes nunca avisam duas vezes a mesma
 * transição. O `id` por motivo também deduplica na própria pilha de notificações.
 */

const MENSAGEM_COFRE_INDISPONIVEL =
  "O Gerenciador de Credenciais do Windows não está disponível agora. A sessão vale enquanto o aplicativo estiver aberto; ao reabrir, será preciso entrar de novo.";
const MENSAGEM_NAO_CONFIRMADA =
  "Não foi possível guardar a sessão no Gerenciador de Credenciais do Windows. Ela vale enquanto o aplicativo estiver aberto; ao reabrir, será preciso entrar de novo.";

/**
 * Mensagem genérica por motivo; motivo desconhecido recebe a mensagem do cofre indisponível. Fase 8.6 (item 15) — sem o
 * espelho no `localStorage`, o modo legado não guarda mais a sessão em lugar nenhum: as mensagens dizem isso.
 */
export function mensagemDoModoLegado(motivo: MotivoModoLegado | string | undefined): string {
  return motivo === "migracao_nao_confirmada"
    ? MENSAGEM_NAO_CONFIRMADA
    : MENSAGEM_COFRE_INDISPONIVEL;
}

export type Notificar = (mensagem: string, id: string) => void;

export function criarAvisoModoLegado(notificar: Notificar) {
  let ultimoMotivoAvisado: string | null = null;
  return {
    /** Avalia o estado atual; devolve `true` se um aviso foi emitido nesta chamada. */
    avaliar(estado: EstadoArmazenamento | null): boolean {
      if (estado === null) return false;
      if (estado.modo !== "legado") {
        ultimoMotivoAvisado = null;
        return false;
      }
      const motivo: string =
        typeof estado.motivo === "string" && estado.motivo ? estado.motivo : "desconhecido";
      if (motivo === ultimoMotivoAvisado) return false;
      ultimoMotivoAvisado = motivo;
      notificar(mensagemDoModoLegado(motivo), `modo-legado:${motivo}`);
      return true;
    },
  };
}
