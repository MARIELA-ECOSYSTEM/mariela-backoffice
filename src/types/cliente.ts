/**
 * Etapa 6.1 — endereço do cliente, como a API devolve (já normalizado). Cidade e estado sempre preenchidos;
 * opcionais não informados são `null`; CEP no formato "00000-000"; estado = sigla da UF em maiúsculas.
 */
export interface EnderecoCliente {
  cidade: string;
  estado: string;
  bairro: string | null;
  logradouro: string | null;
  numero: string | null;
  cep: string | null;
  complemento: string | null;
}

/** Endereço enviado no POST/PUT (mesmos campos; a API normaliza UF e CEP). */
export type EnderecoClientePayload = EnderecoCliente;

export interface Cliente {
  id: string;
  /** Código sequencial gerado pela API (`CLI-0001`). Somente leitura. */
  codigo: string;
  nome: string;
  /** URL da foto/avatar da cliente ou null. */
  foto: string | null;
  /** Telefone único do cliente — usado também como número de WhatsApp. */
  telefone: string;
  /** Data de nascimento em ISO (YYYY-MM-DD) ou null. */
  dataNascimento: string | null;
  observacao: string;
  /** Etapa 6.1 — `null` = cliente sem endereço. */
  endereco: EnderecoCliente | null;
  criadoEm: string;
  atualizadoEm: string;
  /**
   * Agregados de compras calculados pelo backend (hoje pelo mock).
   * O frontend NUNCA deve recalcular isso somando vendas no componente.
   */
  compras: number;
  totalComprado: number;
  /** Data ISO da venda mais recente ou null quando nunca comprou. */
  ultimaCompra: string | null;
}

export interface ClientePayload {
  nome: string;
  foto?: string | null | undefined;
  telefone: string;
  dataNascimento?: string | null | undefined;
  observacao?: string | undefined;
  /**
   * Etapa 6.1 — o PUT recebe o cadastro COMPLETO: `null` (ou ausente) REMOVE o endereço gravado.
   */
  endereco?: EnderecoClientePayload | null | undefined;
}
