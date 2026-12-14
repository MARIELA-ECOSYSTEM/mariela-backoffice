/**
 * Etapa 6.1 — endereço do cliente: regras do Backoffice iguais às da API (`EnderecoClienteDto` +
 * `normalizarEndereco` do backend). Executar com: `bun test tests/unit`.
 *
 * - formulário → payload (`enderecoParaPayload`): nenhum campo preenchido = `null` (o PUT completo remove);
 * - endereço gravado → formulário (`enderecoParaFormulario`) e exibição (`linhasEndereco`);
 * - validação do Mock API (`validarEnderecoPayload`): mesmos `field` (`endereco.cidade`…) e mensagens da API.
 * Tudo sintético e em memória.
 */
import { describe, expect, test } from "bun:test";
import {
  ENDERECO_FORM_VAZIO,
  UFS,
  cepValido,
  enderecoParaFormulario,
  enderecoParaPayload,
  enderecoPreenchido,
  formatarCep,
  linhasEndereco,
  ufValida,
  validarEnderecoPayload,
} from "@/utils/endereco-cliente";
import type { EnderecoCliente } from "@/types/cliente";

const COMPLETO: EnderecoCliente = {
  cidade: "João Pessoa",
  estado: "PB",
  bairro: "Tambaú",
  logradouro: "Av. Almirante Tamandaré",
  numero: "100",
  cep: "58039-010",
  complemento: "Apto 201",
};

const campos = (resultado: ReturnType<typeof validarEnderecoPayload>) =>
  resultado.erros.map((erro) => erro.field).sort();

describe("UF e CEP", () => {
  test("27 UFs; aceita minúsculas e espaços; recusa siglas inexistentes", () => {
    expect(UFS).toHaveLength(27);
    expect(ufValida("pb")).toBe(true);
    expect(ufValida(" DF ")).toBe(true);
    for (const uf of ["XX", "BR", "P", "Paraíba", ""]) expect(ufValida(uf)).toBe(false);
  });

  test("CEP com 8 dígitos, com ou sem hífen", () => {
    expect(cepValido("58000-000")).toBe(true);
    expect(cepValido("58000000")).toBe(true);
    for (const cep of ["5800-000", "580000000", "58.000-000", "abcde-fgh"])
      expect(cepValido(cep)).toBe(false);
  });

  test("máscara enquanto digita: só dígitos, hífen após o 5º, no máximo 8", () => {
    expect(formatarCep("5")).toBe("5");
    expect(formatarCep("58000")).toBe("58000");
    expect(formatarCep("580001")).toBe("58000-1");
    expect(formatarCep("58.000-00099")).toBe("58000-000");
  });
});

describe("formulário ↔ payload", () => {
  test("todos os campos vazios (ou só espaços) = sem endereço (null)", () => {
    expect(enderecoPreenchido(ENDERECO_FORM_VAZIO)).toBe(false);
    expect(enderecoParaPayload(ENDERECO_FORM_VAZIO)).toBeNull();
    expect(enderecoParaPayload({ ...ENDERECO_FORM_VAZIO, bairro: "   " })).toBeNull();
  });

  test("apara, UF maiúscula e opcionais vazios viram null", () => {
    expect(
      enderecoParaPayload({ ...ENDERECO_FORM_VAZIO, cidade: " Recife ", estado: "pe" }),
    ).toEqual({
      cidade: "Recife",
      estado: "PE",
      bairro: null,
      logradouro: null,
      numero: null,
      cep: null,
      complemento: null,
    });
  });

  test("ida e volta: endereço gravado → formulário → payload é o mesmo endereço", () => {
    expect(enderecoParaPayload(enderecoParaFormulario(COMPLETO))).toEqual(COMPLETO);
  });

  test("sem endereço gravado (null ou ausente) → formulário vazio", () => {
    expect(enderecoParaFormulario(null)).toEqual(ENDERECO_FORM_VAZIO);
    expect(enderecoParaFormulario(undefined)).toEqual(ENDERECO_FORM_VAZIO);
  });
});

describe("exibição", () => {
  test("endereço completo em três linhas", () => {
    expect(linhasEndereco(COMPLETO)).toEqual([
      "Av. Almirante Tamandaré, 100 — Apto 201",
      "Tambaú · João Pessoa/PB",
      "CEP 58039-010",
    ]);
  });

  test("só cidade e UF: uma linha, sem separadores soltos", () => {
    expect(
      linhasEndereco({
        ...COMPLETO,
        bairro: null,
        logradouro: null,
        numero: null,
        cep: null,
        complemento: null,
      }),
    ).toEqual(["João Pessoa/PB"]);
  });
});

describe("validação do Mock API (mesmo contrato da API)", () => {
  test("ausente ou null = sem endereço, válido", () => {
    expect(validarEnderecoPayload(undefined)).toEqual({ erros: [], endereco: null });
    expect(validarEnderecoPayload(null)).toEqual({ erros: [], endereco: null });
  });

  test("cidade sem estado, estado sem cidade, objeto vazio", () => {
    expect(campos(validarEnderecoPayload({ cidade: "Recife" }))).toEqual(["endereco.estado"]);
    expect(campos(validarEnderecoPayload({ estado: "PE" }))).toEqual(["endereco.cidade"]);
    expect(campos(validarEnderecoPayload({}))).toEqual(["endereco.cidade", "endereco.estado"]);
  });

  test("UF inválida, CEP inválido, campo desconhecido, endereço que não é objeto", () => {
    expect(campos(validarEnderecoPayload({ cidade: "X", estado: "XX" }))).toEqual([
      "endereco.estado",
    ]);
    expect(campos(validarEnderecoPayload({ cidade: "X", estado: "PB", cep: "123" }))).toEqual([
      "endereco.cep",
    ]);
    expect(campos(validarEnderecoPayload({ cidade: "X", estado: "PB", pais: "BR" }))).toEqual([
      "endereco.pais",
    ]);
    expect(campos(validarEnderecoPayload("Rua A, 10"))).toEqual(["endereco"]);
  });

  test("válido: normaliza como o backend (UF maiúscula, CEP 00000-000, opcionais null)", () => {
    expect(
      validarEnderecoPayload({ cidade: " Natal ", estado: "rn", cep: "59000000", numero: "" }),
    ).toEqual({
      erros: [],
      endereco: {
        cidade: "Natal",
        estado: "RN",
        bairro: null,
        logradouro: null,
        numero: null,
        cep: "59000-000",
        complemento: null,
      },
    });
  });
});
