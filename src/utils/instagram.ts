/**
 * Item 2 do backlog — controle MANUAL de publicação do produto no Instagram: um link opcional e um status com
 * exatamente dois valores. Sem integração com a Meta, sem agendamento, sem incorporar conteúdo externo.
 *
 * Espelha `INSTAGRAM_STATUS`/`INSTAGRAM_URL_MAXIMO` e a validação do `CriarProdutoDto` do backend. A validação daqui é
 * só para a experiência do formulário: a autoridade continua sendo o backend.
 */

export const INSTAGRAM_STATUS = ["NAO_PUBLICADO", "PUBLICADO"] as const;
export type InstagramStatus = (typeof INSTAGRAM_STATUS)[number];
export const INSTAGRAM_STATUS_PADRAO: InstagramStatus = "NAO_PUBLICADO";
export const INSTAGRAM_URL_MAXIMO = 500;

export const ROTULO_INSTAGRAM_STATUS: Record<InstagramStatus, string> = {
  NAO_PUBLICADO: "Não publicado",
  PUBLICADO: "Publicado",
};

export const MENSAGEM_LINK_INVALIDO = "Informe um link válido começando com http:// ou https://.";

/** Status efetivo: produto sem o campo gravado (anterior ao item) ou com valor desconhecido vale "Não publicado". */
export function statusInstagramDoProduto(produto: {
  instagramStatus?: string | null | undefined;
}): InstagramStatus {
  return produto.instagramStatus === "PUBLICADO" ? "PUBLICADO" : INSTAGRAM_STATUS_PADRAO;
}

/**
 * URL segura para exibir/abrir: só `http:`/`https:` com host que tenha um ponto (mesma exigência de TLD do backend)
 * e sem espaços. Qualquer outra coisa (`javascript:`, `data:`, texto solto…) devolve `null` — e então NUNCA vira
 * `href`. Usada pela validação do formulário e por toda renderização do link.
 */
export function linkInstagramSeguro(valor: string | null | undefined): URL | null {
  const texto = valor?.trim();
  if (!texto || texto.length > INSTAGRAM_URL_MAXIMO || /\s/.test(texto)) return null;
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname;
  if (!host.includes(".") || host.startsWith(".") || host.endsWith(".")) return null;
  // A forma original precisa começar pelo protocolo (o `URL` aceitaria "https:instagram.com" e afins).
  if (!/^https?:\/\//i.test(texto)) return null;
  return url;
}

/** Texto curto para a pré-visualização: host sem "www." + caminho (sem query string nem fragmento). */
export function resumoDoLink(url: URL): string {
  const host = url.hostname.replace(/^www\./i, "");
  const caminho = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${host}${caminho}`;
}

/** Valor do campo do formulário → payload: vazio/só espaços = `null` (remove o link); senão o texto aparado. */
export function instagramUrlParaPayload(valor: string | null | undefined): string | null {
  return valor?.trim() || null;
}
