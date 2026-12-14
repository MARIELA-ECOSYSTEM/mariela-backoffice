import { BASE_API_TESTE } from "./ambiente";

/** Uma requisição como o teste a enxerga: método, caminho relativo à API (com a query string) e corpo JSON. */
export interface RequisicaoLida {
  metodo: string;
  /** Ex.: `/auth/refresh`, `/vendas?page=2`. Sempre relativo a `/api/v1`, nunca uma fatia da URL. */
  caminho: string;
  corpo: Record<string, unknown> | undefined;
}

/**
 * Etapa 5.9.1 — lê uma requisição feita ao `fetch` falso de um teste, com URL absoluta ou relativa. O caminho vem do
 * `pathname` (mais a query string) da URL INTERPRETADA, e não de cortar a string no comprimento da URL base — antes, uma
 * base diferente virava lixo silencioso (`om/api/v1/auth/refresh`).
 *
 * Exige que a requisição vá para a API FICTÍCIA dos testes (`BASE_API_TESTE`): qualquer outra origem ou prefixo lança
 * na hora, com a URL recebida — o teste falha rápido e com a causa, em vez de esperar uma chamada que nunca chega.
 */
export function lerRequisicao(url: string | URL | Request, init?: RequestInit): RequisicaoLida {
  const bruta = url instanceof Request ? url.url : String(url);
  const base = new URL(BASE_API_TESTE);
  const alvo = new URL(bruta, base);
  const prefixo = base.pathname.replace(/\/+$/, "");
  if (
    alvo.origin !== base.origin ||
    !(alvo.pathname === prefixo || alvo.pathname.startsWith(`${prefixo}/`))
  ) {
    throw new Error(
      `Requisição fora da API fictícia dos testes: ${bruta} (esperado sob ${BASE_API_TESTE}). ` +
        "O cliente HTTP foi carregado com outra VITE_API_URL — ver tests/unit/apoio/ambiente.ts.",
    );
  }
  return {
    metodo: init?.method ?? (url instanceof Request ? url.method : "GET"),
    caminho: `${alvo.pathname.slice(prefixo.length) || "/"}${alvo.search}`,
    corpo:
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined,
  };
}
