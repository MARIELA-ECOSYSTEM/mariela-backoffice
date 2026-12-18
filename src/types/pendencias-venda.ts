/**
 * Fase 8.6 — pendências de vendas para o operador (somente leitura + ações idempotentes do backend):
 *   GET  /vendas/restauracoes-estoque/pendentes        itens cancelados/devolvidos cujo estoque ainda não voltou
 *   POST /vendas/:id/restauracao-estoque/reconciliacao tenta de novo devolver o estoque (Fase 60.4.3.4.18)
 *   GET  /vendas/efeitos-pendentes                     efeitos pós-cancelamento pendentes (C-08)
 *   POST /vendas/:id/efeitos-pendentes/conclusao       conclui os efeitos pendentes, sem a chave original (C-08)
 */
export type EstadoRestauracaoPendente =
  "pendente" | "falha_recuperavel" | "requer_intervencao" | "indeterminado";

export interface PendenciaRestauracaoEstoque {
  vendaId: string;
  vendaCodigo: string;
  vendaStatus: string;
  eventoId: string;
  eventoTipo: string;
  eventoDataHora: string;
  itemId: string;
  codProduto: string;
  nome: string;
  quantidade: number;
  estado: EstadoRestauracaoPendente | string;
  tentativas: number;
  ultimaTentativaEm: string | null;
  proximaTentativaEm: string | null;
  ultimaFalha: { classe: string; codigo: string | null; mensagem: string; em: string } | null;
}

export interface PendenciasRestauracaoEstoque {
  totalVendas: number;
  vendasListadas: number;
  itens: PendenciaRestauracaoEstoque[];
}

export type EfeitoPosCancelamento = "caixa" | "agregados" | "auditoria";

export interface EfeitoPendente {
  vendaId: string;
  vendaCodigo: string;
  vendaStatus: string;
  clienteNome: string;
  eventoId: string;
  /** `integral` (cancelamento) ou `parcial` (devolução). */
  eventoTipo: string | null;
  efeito: EfeitoPosCancelamento | string;
  registradoEm: string;
}

export interface EfeitosPendentes {
  totalVendas: number;
  vendasListadas: number;
  itens: EfeitoPendente[];
}

export const ROTULO_EFEITO: Record<string, string> = {
  caixa: "Lançamento no caixa",
  agregados: "Totais de cliente e vendedor",
  auditoria: "Registro de auditoria",
};

export const ROTULO_ESTADO_RESTAURACAO: Record<string, string> = {
  pendente: "Aguardando",
  falha_recuperavel: "Falhou — nova tentativa agendada",
  requer_intervencao: "Requer intervenção",
  indeterminado: "Estado indeterminado",
};
