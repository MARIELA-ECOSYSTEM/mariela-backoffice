import { registerMock } from "./mock-transport";
import { agora, clonar, db, gerarId, sincronizarAgregadosVendedores } from "./db";
import { vendasDoVendedor } from "./vendedores-vendas.seed";
import { proximoCodigo } from "./sequencias";
import { normalizarTelefone } from "@/utils/cliente";
import { ApiError, type ApiFieldError } from "@/types/api";
import { SENHA_VENDEDOR_MINIMA, type Vendedor, type VendedorPayload } from "@/types/vendedor";

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

function encontrar(id: string): Vendedor {
  const vendedor = db.vendedores.find((item) => item.id === id);
  if (!vendedor) throw ApiError.notFound("Vendedor(a) não encontrado(a).");
  return vendedor;
}

/** Espelha `VendedoresService.validarTelefone`/`garantirTelefoneDisponivel` do backend. */
function validarTelefoneVendedor(telefone: string, ignorarId?: string): void {
  const normalizado = normalizarTelefone(telefone);
  if (normalizado.length !== 10 && normalizado.length !== 11) {
    throw ApiError.validation("Dados inválidos.", [
      { field: "telefone", message: "Informe DDD + número (10 ou 11 dígitos)." },
    ]);
  }
  const duplicado = db.vendedores.some(
    (item) => item.id !== ignorarId && normalizarTelefone(item.telefone) === normalizado,
  );
  if (duplicado) throw ApiError.conflict("Já existe um vendedor cadastrado com este telefone.");
}

/** Simulação de hash: a API real (NestJS) fará o hash de verdade. */
function hashSimulado(senha: string): string {
  return `mock$${senha.length}$${btoa(unescape(encodeURIComponent(senha))).slice(0, 24)}`;
}

function validarDados(body: unknown, exigirSenha: boolean) {
  const payload = (body ?? {}) as Partial<VendedorPayload>;
  const errors: ApiFieldError[] = [];
  const nome = texto(payload.nome);
  const telefone = texto(payload.telefone);
  const senha = texto(payload.senha);

  if (!nome) errors.push({ field: "nome", message: "Nome é obrigatório." });
  if (!telefone) errors.push({ field: "telefone", message: "Telefone é obrigatório." });
  if (exigirSenha && !senha) errors.push({ field: "senha", message: "Senha é obrigatória." });
  if (senha && senha.length < SENHA_VENDEDOR_MINIMA)
    errors.push({
      field: "senha",
      message: `A senha deve ter ao menos ${SENHA_VENDEDOR_MINIMA} caracteres.`,
    });
  if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

  return {
    nome,
    telefone,
    foto: texto(payload.foto) || null,
    dataNascimento: texto(payload.dataNascimento) || null,
    observacao: texto(payload.observacao),
    ativo: typeof payload.ativo === "boolean" ? payload.ativo : true,
    senha,
  };
}

export function registerVendedoresMocks(): void {
  registerMock("GET", "/vendedores", () => {
    // Agregados de vendas são responsabilidade da camada de dados (futuro NestJS).
    sincronizarAgregadosVendedores();
    return { data: clonar(db.vendedores), meta: { total: db.vendedores.length } };
  });

  registerMock("GET", "/vendedores/:id", ({ params }) => {
    sincronizarAgregadosVendedores();
    return { data: clonar(encontrar(params["id"]!)) };
  });

  /**
   * Histórico de vendas do vendedor (somente leitura — a venda pertence ao PDV).
   * Contrato: GET /vendedores/:id/vendas
   */
  registerMock("GET", "/vendedores/:id/vendas", ({ params }) => {
    const vendedor = encontrar(params["id"]!);
    const vendas = vendasDoVendedor(vendedor.id, db.vendas);
    return { data: clonar(vendas), meta: { total: vendas.length } };
  });

  registerMock("POST", "/vendedores", ({ body }) => {
    const dados = validarDados(body, true);
    validarTelefoneVendedor(dados.telefone);
    const vendedor: Vendedor = {
      id: gerarId("ven"),
      codigo: proximoCodigo("vendedor"),
      nome: dados.nome,
      foto: dados.foto,
      telefone: dados.telefone,
      dataNascimento: dados.dataNascimento,
      observacao: dados.observacao,
      ativo: dados.ativo,
      criadoEm: agora(),
      atualizadoEm: agora(),
      vendas: 0,
      totalVendido: 0,
      ultimaVenda: null,
    };
    db.vendedores.unshift(vendedor);
    db.vendedoresSenhas[vendedor.id] = hashSimulado(dados.senha);
    return { data: clonar(vendedor) };
  });

  registerMock("PUT", "/vendedores/:id", ({ params, body }) => {
    const vendedor = encontrar(params["id"]!);
    const dados = validarDados(body, false);
    validarTelefoneVendedor(dados.telefone, vendedor.id);
    vendedor.nome = dados.nome;
    vendedor.foto = dados.foto;
    vendedor.telefone = dados.telefone;
    vendedor.dataNascimento = dados.dataNascimento;
    vendedor.observacao = dados.observacao;
    vendedor.ativo = dados.ativo;
    vendedor.atualizadoEm = agora();
    if (dados.senha) db.vendedoresSenhas[vendedor.id] = hashSimulado(dados.senha);
    return { data: clonar(vendedor) };
  });

  registerMock("PATCH", "/vendedores/:id/status", ({ params, body }) => {
    const vendedor = encontrar(params["id"]!);
    const payload = (body ?? {}) as { ativo?: boolean };
    vendedor.ativo = typeof payload.ativo === "boolean" ? payload.ativo : !vendedor.ativo;
    vendedor.atualizadoEm = agora();
    return { data: clonar(vendedor) };
  });

  registerMock("PATCH", "/vendedores/:id/senha", ({ params, body }) => {
    const vendedor = encontrar(params["id"]!);
    const senha = texto((body as { senha?: string } | null)?.senha);
    if (senha.length < SENHA_VENDEDOR_MINIMA)
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "senha",
          message: `A senha deve ter ao menos ${SENHA_VENDEDOR_MINIMA} caracteres.`,
        },
      ]);
    db.vendedoresSenhas[vendedor.id] = hashSimulado(senha);
    vendedor.atualizadoEm = agora();
    return { data: { id: vendedor.id } };
  });

  registerMock("DELETE", "/vendedores/:id", ({ params }) => {
    const vendedor = encontrar(params["id"]!);
    db.vendedores = db.vendedores.filter((item) => item.id !== vendedor.id);
    delete db.vendedoresSenhas[vendedor.id];
    return { data: { id: vendedor.id } };
  });
}
