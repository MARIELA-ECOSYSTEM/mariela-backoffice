import { registerMock } from "./mock-transport";
import { armazenamentoPadraoMock, criarSessoesMock } from "./auth-sessoes.mock";
import { ApiError } from "@/types/api";
import type { ApiFieldError } from "@/types/api";
import {
  SENHA_ADMIN_MAXIMA,
  SENHA_ADMIN_MINIMA,
  type AlterarSenhaRequest,
  type LoginRequest,
  type LoginResponse,
  type Usuario,
} from "@/types/auth";

/**
 * Credenciais do ambiente MOCK vêm exclusivamente de variáveis de ambiente
 * (`VITE_MOCK_LOGIN` / `VITE_MOCK_SENHA`) — nunca de componentes React.
 * O fallback mantém o acesso local de desenvolvimento.
 */
const CREDENCIAIS = {
  usuario: ((import.meta.env.VITE_MOCK_LOGIN as string | undefined) ?? "admin").trim(),
  senha: ((import.meta.env.VITE_MOCK_SENHA as string | undefined) ?? "123456").trim(),
};

const USUARIO_ADMIN: Usuario = {
  id: "usr_001",
  codigo: "USR-0001",
  nome: "Administrador",
  email: CREDENCIAIS.usuario,
  tipo: "ADMIN",
  ativo: true,
};
export function registerAuthMocks(): void {
  // Fase 22.8.8.8.2 (M8.2): rotação e recuperação idempotente com o contrato do backend real (`auth-sessoes.mock.ts`).
  const sessoes = criarSessoesMock(armazenamentoPadraoMock());

  registerMock(
    "POST",
    "/auth/login",
    ({ body }) => {
      const payload = (body ?? {}) as Partial<LoginRequest>;
      const errors: ApiFieldError[] = [];
      if (!payload.usuario) errors.push({ field: "usuario", message: "Usuário é obrigatório." });
      if (!payload.senha) errors.push({ field: "senha", message: "Senha é obrigatória." });
      if (errors.length) throw ApiError.validation("Dados inválidos.", errors);

      const usuarioInformado = (payload.usuario ?? "").trim().toLowerCase();
      if (
        usuarioInformado !== CREDENCIAIS.usuario.toLowerCase() ||
        payload.senha !== CREDENCIAIS.senha
      ) {
        throw ApiError.unauthorized("Usuário ou senha inválidos.");
      }

      const data: LoginResponse = { ...sessoes.login(), usuario: USUARIO_ADMIN };
      return { data };
    },
    { requiresAuth: false },
  );

  registerMock("GET", "/auth/me", () => ({ data: USUARIO_ADMIN }));

  /** Rotação do refresh token; repetição da MESMA operação (`Idempotency-Key`) recupera o mesmo sucessor. */
  registerMock(
    "POST",
    "/auth/refresh",
    ({ body, headers }) => {
      const payload = (body ?? {}) as Partial<{ refreshToken: unknown }>;
      const data: LoginResponse = {
        ...sessoes.refresh(payload.refreshToken, headers),
        usuario: USUARIO_ADMIN,
      };
      return { data };
    },
    { requiresAuth: false },
  );

  /**
   * Fase 8.6 (D-10) — troca da própria senha com as regras do backend real: senha atual confere, nova com 8–200
   * caracteres e diferente da atual. A senha do mock vale até recarregar a página (não é persistida).
   */
  registerMock("POST", "/auth/senha", ({ body }) => {
    const payload = (body ?? {}) as Partial<AlterarSenhaRequest>;
    const senhaAtual = typeof payload.senhaAtual === "string" ? payload.senhaAtual : "";
    const novaSenha = typeof payload.novaSenha === "string" ? payload.novaSenha : "";
    if (novaSenha.length < SENHA_ADMIN_MINIMA || novaSenha.length > SENHA_ADMIN_MAXIMA) {
      throw ApiError.validation("Dados inválidos.", [
        {
          field: "novaSenha",
          message: `A nova senha deve ter ao menos ${SENHA_ADMIN_MINIMA} caracteres.`,
        },
      ]);
    }
    if (senhaAtual !== CREDENCIAIS.senha) {
      throw ApiError.validation("Dados inválidos.", [
        { field: "senhaAtual", message: "A senha atual não confere." },
      ]);
    }
    if (novaSenha === senhaAtual) {
      throw ApiError.validation("Dados inválidos.", [
        { field: "novaSenha", message: "A nova senha precisa ser diferente da atual." },
      ]);
    }
    CREDENCIAIS.senha = novaSenha;
    return { data: { sessoesRevogadas: 1 } };
  });

  /** Idempotente, como o backend real — nunca falha por token ausente/desconhecido. */
  registerMock(
    "POST",
    "/auth/logout",
    ({ body }) => {
      sessoes.logout(((body ?? {}) as Partial<{ refreshToken: unknown }>).refreshToken);
      return { data: { ok: true } };
    },
    { requiresAuth: false },
  );
}
