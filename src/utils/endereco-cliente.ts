import type { ApiFieldError } from "@/types/api";
import type { EnderecoCliente, EnderecoClientePayload } from "@/types/cliente";

/**
 * Etapa 6.1 — regras do endereço do cliente, iguais às do backend (`EnderecoClienteDto` + `normalizarEndereco`):
 * - o endereço é opcional; quando existe, cidade e estado são obrigatórios;
 * - estado = uma das 27 UFs (aceita minúsculas, grava maiúsculas);
 * - CEP opcional, 8 dígitos com ou sem hífen, gravado como "00000-000";
 * - opcionais vazios viram `null`.
 * Usado pelo formulário (validação antes de enviar) e pelo Mock API (mesmo contrato da API real).
 */

export const UFS = [
  "AC",
  "AL",
  "AM",
  "AP",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MG",
  "MS",
  "MT",
  "PA",
  "PB",
  "PE",
  "PI",
  "PR",
  "RJ",
  "RN",
  "RO",
  "RR",
  "RS",
  "SC",
  "SE",
  "SP",
  "TO",
] as const;

export const PADRAO_CEP = /^\d{5}-?\d{3}$/;

export const MENSAGENS_ENDERECO = {
  cidadeObrigatoria: "Cidade é obrigatória quando o endereço é informado.",
  estadoObrigatorio: "Estado é obrigatório quando o endereço é informado.",
  ufInvalida: "Estado deve ser uma UF válida (ex.: PB).",
  cepInvalido: "CEP inválido. Use 8 dígitos (ex.: 58000-000).",
} as const;

/** Limites de tamanho iguais aos do backend. */
export const LIMITES_ENDERECO = {
  cidade: 80,
  bairro: 80,
  logradouro: 160,
  numero: 20,
  complemento: 80,
} as const;

/** Valores do formulário: tudo texto, "" = não informado. */
export interface EnderecoClienteForm {
  cidade: string;
  estado: string;
  bairro: string;
  logradouro: string;
  numero: string;
  cep: string;
  complemento: string;
}

export const ENDERECO_FORM_VAZIO: EnderecoClienteForm = {
  cidade: "",
  estado: "",
  bairro: "",
  logradouro: "",
  numero: "",
  cep: "",
  complemento: "",
};

export function ufValida(valor: string): boolean {
  return (UFS as readonly string[]).includes(valor.trim().toUpperCase());
}

export function cepValido(valor: string): boolean {
  return PADRAO_CEP.test(valor.trim());
}

/** Máscara enquanto digita: só dígitos, hífen depois do 5º. */
export function formatarCep(valor: string): string {
  const digitos = valor.replace(/\D/g, "").slice(0, 8);
  return digitos.length > 5 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : digitos;
}

/** CEP já válido → "00000-000". */
export function normalizarCep(valor: string): string {
  const digitos = valor.replace(/\D/g, "");
  return `${digitos.slice(0, 5)}-${digitos.slice(5, 8)}`;
}

/** Algum campo do endereço foi preenchido? Se nenhum, o cliente fica sem endereço. */
export function enderecoPreenchido(form: EnderecoClienteForm): boolean {
  return Object.values(form).some((valor) => valor.trim().length > 0);
}

function opcional(valor: string | null | undefined): string | null {
  const aparado = typeof valor === "string" ? valor.trim() : "";
  return aparado.length > 0 ? aparado : null;
}

/** Formulário → payload da API. Nenhum campo preenchido = `null` (o PUT completo REMOVE o endereço gravado). */
export function enderecoParaPayload(form: EnderecoClienteForm): EnderecoClientePayload | null {
  if (!enderecoPreenchido(form)) return null;
  return {
    cidade: form.cidade.trim(),
    estado: form.estado.trim().toUpperCase(),
    bairro: opcional(form.bairro),
    logradouro: opcional(form.logradouro),
    numero: opcional(form.numero),
    cep: opcional(form.cep),
    complemento: opcional(form.complemento),
  };
}

/** Endereço gravado → valores do formulário de edição. */
export function enderecoParaFormulario(
  endereco: EnderecoCliente | null | undefined,
): EnderecoClienteForm {
  if (!endereco) return { ...ENDERECO_FORM_VAZIO };
  return {
    cidade: endereco.cidade,
    estado: endereco.estado,
    bairro: endereco.bairro ?? "",
    logradouro: endereco.logradouro ?? "",
    numero: endereco.numero ?? "",
    cep: endereco.cep ?? "",
    complemento: endereco.complemento ?? "",
  };
}

/**
 * Valida um endereço recebido no payload exatamente como a API (`field` = `endereco.<campo>`) e devolve o
 * endereço normalizado. `null`/ausente → sem endereço. Usado pelo Mock API.
 */
export function validarEnderecoPayload(valor: unknown): {
  erros: ApiFieldError[];
  endereco: EnderecoCliente | null;
} {
  if (valor === undefined || valor === null) return { erros: [], endereco: null };
  if (typeof valor !== "object" || Array.isArray(valor)) {
    return {
      erros: [{ field: "endereco", message: "Endereço deve ser um objeto." }],
      endereco: null,
    };
  }
  const bruto = valor as Record<string, unknown>;
  const texto = (campo: string) =>
    typeof bruto[campo] === "string" ? (bruto[campo] as string).trim() : "";
  const erros: ApiFieldError[] = [];
  const cidade = texto("cidade");
  const estado = texto("estado").toUpperCase();
  const cep = texto("cep");

  if (!cidade)
    erros.push({ field: "endereco.cidade", message: MENSAGENS_ENDERECO.cidadeObrigatoria });
  else if (cidade.length > LIMITES_ENDERECO.cidade)
    erros.push({
      field: "endereco.cidade",
      message: `Máximo de ${LIMITES_ENDERECO.cidade} caracteres.`,
    });
  if (!estado)
    erros.push({ field: "endereco.estado", message: MENSAGENS_ENDERECO.estadoObrigatorio });
  else if (!ufValida(estado))
    erros.push({ field: "endereco.estado", message: MENSAGENS_ENDERECO.ufInvalida });
  if (cep && !cepValido(cep))
    erros.push({ field: "endereco.cep", message: MENSAGENS_ENDERECO.cepInvalido });
  for (const campo of ["bairro", "logradouro", "numero", "complemento"] as const) {
    if (texto(campo).length > LIMITES_ENDERECO[campo]) {
      erros.push({
        field: `endereco.${campo}`,
        message: `Máximo de ${LIMITES_ENDERECO[campo]} caracteres.`,
      });
    }
  }
  const conhecidos = new Set([
    "cidade",
    "estado",
    "bairro",
    "logradouro",
    "numero",
    "cep",
    "complemento",
  ]);
  for (const campo of Object.keys(bruto)) {
    if (!conhecidos.has(campo))
      erros.push({ field: `endereco.${campo}`, message: `property ${campo} should not exist` });
  }
  if (erros.length) return { erros, endereco: null };

  return {
    erros,
    endereco: {
      cidade,
      estado,
      bairro: opcional(texto("bairro")),
      logradouro: opcional(texto("logradouro")),
      numero: opcional(texto("numero")),
      cep: cep ? normalizarCep(cep) : null,
      complemento: opcional(texto("complemento")),
    },
  };
}

/** Linhas para exibição: ["Rua X, 100 — Apto 2", "Bairro · Cidade/UF", "CEP 00000-000"] (só o que existe). */
export function linhasEndereco(endereco: EnderecoCliente): string[] {
  const rua = [endereco.logradouro, endereco.numero].filter(Boolean).join(", ");
  const primeira = [rua, endereco.complemento].filter(Boolean).join(" — ");
  const segunda = [endereco.bairro, `${endereco.cidade}/${endereco.estado}`]
    .filter(Boolean)
    .join(" · ");
  return [primeira, segunda, endereco.cep ? `CEP ${endereco.cep}` : ""].filter(
    (linha) => linha.length > 0,
  );
}
