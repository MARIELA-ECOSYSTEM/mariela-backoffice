/**
 * Etapa 5.9.1 — ambiente FIXO dos testes unitários, carregado pelo `bun test` ANTES de qualquer arquivo de teste
 * (`bunfig.toml`, `[test].preload`).
 *
 * Por quê: o `bun test` roda todos os arquivos no MESMO processo e compartilha os módulos já carregados. O cliente HTTP
 * (`src/services/api/client.ts`) lê `VITE_API_URL`/`VITE_USE_MOCK_API` uma única vez, quando o módulo é carregado. Se
 * o primeiro arquivo a carregá-lo não fixasse o ambiente, ele herdaria o do processo — no CI, a URL PÚBLICA do backend
 * de produção (definida para o `bun run build` do mesmo job) — e todos os arquivos seguintes receberiam esse mesmo
 * cliente, inclusive os que fixam a URL fictícia antes do import. Resultado observado no CI #43: caminhos como
 * `om/api/v1/auth/refresh`, chamadas "não encontradas" e requisições penduradas até o timeout do job. A ordem dos
 * arquivos muda entre sistemas, por isso a falha não aparecia em todas as máquinas.
 *
 * Aqui o ambiente é o mesmo para TODA a suíte, qualquer que seja a ordem ou a variável do CI:
 * - API "real" apontando para um host FICTÍCIO (`.invalid` nunca resolve em DNS — RFC 2606);
 * - `fetch` global que RECUSA qualquer requisição: nenhum teste unitário fala com a rede. Os testes que precisam de
 *   respostas instalam o próprio `fetch` falso e, ao terminar, voltam para este (que continua recusando).
 * Não altera o build: só o processo do `bun test`.
 */
import { afterEach } from "bun:test";

export const BASE_API_TESTE = "http://api.ficticia.invalid/api/v1";

process.env.VITE_USE_MOCK_API = "false";
process.env.VITE_API_URL = BASE_API_TESTE;

/**
 * Fase 8.3.1 — além de BLOQUEAR, DETECTA: cada tentativa de rede fica registrada (só origem e caminho — nunca a query
 * string, onde estaria uma assinatura) e o teste em que ela ocorreu REPROVA, mesmo que o código testado tenha
 * capturado o erro e seguido adiante. Os fetch falsos instalados pelos próprios testes não passam por aqui.
 */
export const tentativasDeRede: string[] = [];

function registrarTentativa(meio: string, entrada: string): string {
  let alvo = entrada;
  try {
    const url = new URL(entrada, "http://origem-relativa.invalid");
    alvo = `${url.origin}${url.pathname}`;
  } catch {
    alvo = "(URL ilegível)";
  }
  tentativasDeRede.push(`${meio} ${alvo}`);
  return alvo;
}

/** O `fetch` que fica valendo na suíte: recusa e registra. */
export const fetchBloqueado = ((entrada: string | URL | Request) => {
  const url = entrada instanceof Request ? entrada.url : String(entrada);
  const alvo = registrarTentativa("fetch", url);
  return Promise.reject(
    new Error(
      `Teste unitário tentou acessar a rede (${alvo}). Instale um fetch falso no próprio teste.`,
    ),
  );
}) as typeof fetch;

globalThis.fetch = fetchBloqueado;

/** WebSocket também é rede: a construção falha na hora e é registrada. */
class WebSocketBloqueado {
  constructor(url: string | URL) {
    const alvo = registrarTentativa("websocket", String(url));
    throw new Error(`Teste unitário tentou abrir um WebSocket (${alvo}).`);
  }
}
globalThis.WebSocket = WebSocketBloqueado as unknown as typeof WebSocket;

// Hook GLOBAL (o preload vale para todos os arquivos): ao fim de cada teste, qualquer tentativa reprova ESSE teste.
afterEach(() => {
  if (tentativasDeRede.length === 0) return;
  const tentativas = tentativasDeRede.splice(0);
  throw new Error(
    `Tentativa de acesso à rede durante o teste unitário (bloqueada): ${tentativas.join("; ")}`,
  );
});
