/**
 * Item 2 do backlog — publicação MANUAL do produto no Instagram (link opcional + status PUBLICADO/NAO_PUBLICADO):
 * regras de exibição/segurança do link (`utils/instagram.ts`) e o espelho da Mock API (`POST`/`PUT /produtos`), que
 * reproduz o contrato do backend. Tudo em memória, nenhuma rede.
 */
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/types/api";
import type { Produto } from "@/types/produto";
import { handleMockRequest } from "@/services/mock/mock-transport";
import { db } from "@/services/mock/db";
import {
  instagramUrlParaPayload,
  linkInstagramSeguro,
  resumoDoLink,
  statusInstagramDoProduto,
} from "@/utils/instagram";
import { isolarMockDb } from "./apoio/mock-db";

isolarMockDb();

const LINK = "https://www.instagram.com/p/MockItem2a/";
const LINK_NOVO = "https://www.instagram.com/p/MockItem2b/";

async function pedir<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown) {
  return handleMockRequest<T>({ method, path, params: {}, body, token: "t" });
}

async function erroDe(promessa: Promise<unknown>): Promise<ApiError> {
  const erro = await promessa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(erro).toBeInstanceOf(ApiError);
  return erro as ApiError;
}

function payload(extra: Record<string, unknown> = {}) {
  return {
    nome: "Vestido Instagram",
    categoria: "Vestidos",
    precoVenda: 120,
    ehNovidade: false,
    ...extra,
  };
}

describe("utils/instagram", () => {
  test("status efetivo: ausente, nulo ou desconhecido vale NAO_PUBLICADO", () => {
    expect(statusInstagramDoProduto({})).toBe("NAO_PUBLICADO");
    expect(statusInstagramDoProduto({ instagramStatus: null })).toBe("NAO_PUBLICADO");
    expect(statusInstagramDoProduto({ instagramStatus: "AGENDADO" })).toBe("NAO_PUBLICADO");
    expect(statusInstagramDoProduto({ instagramStatus: "NAO_PUBLICADO" })).toBe("NAO_PUBLICADO");
    expect(statusInstagramDoProduto({ instagramStatus: "PUBLICADO" })).toBe("PUBLICADO");
  });

  test("link seguro: só http(s) com domínio; tudo o mais vira null e nunca é usado como href", () => {
    expect(linkInstagramSeguro(LINK)?.href).toBe(LINK);
    expect(linkInstagramSeguro("  http://instagram.com/marielaloja_  ")?.href).toBe(
      "http://instagram.com/marielaloja_",
    );
    for (const valor of [
      null,
      undefined,
      "",
      "   ",
      "javascript:alert(1)",
      " JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///C:/x",
      "ftp://instagram.com/p",
      "instagram.com/p/x",
      "//instagram.com/p/x",
      "https:instagram.com/p/x",
      "https://localhost/p",
      "https://insta gram.com/p",
      `https://instagram.com/${"a".repeat(500)}`,
    ]) {
      expect({ valor, url: linkInstagramSeguro(valor) }).toEqual({ valor, url: null });
    }
  });

  test("resumo da pré-visualização: host sem www + caminho, sem query nem fragmento", () => {
    expect(resumoDoLink(new URL("https://www.instagram.com/p/AbC/?igsh=x#y"))).toBe(
      "instagram.com/p/AbC",
    );
    expect(resumoDoLink(new URL("https://instagram.com/"))).toBe("instagram.com");
  });

  test("valor do campo → payload: vazio/espaços = null; senão aparado", () => {
    expect(instagramUrlParaPayload("")).toBeNull();
    expect(instagramUrlParaPayload("   ")).toBeNull();
    expect(instagramUrlParaPayload(null)).toBeNull();
    expect(instagramUrlParaPayload(` ${LINK} `)).toBe(LINK);
  });
});

describe("Mock API — produto com Instagram (espelho do backend)", () => {
  test("criação sem os campos: sem link e NAO_PUBLICADO; com link e PUBLICADO: persiste", async () => {
    const semCampos = (await pedir<Produto>("POST", "/produtos", payload())).data;
    expect(semCampos).toMatchObject({ instagramUrl: null, instagramStatus: "NAO_PUBLICADO" });

    const comLink = (
      await pedir<Produto>(
        "POST",
        "/produtos",
        payload({ instagramUrl: ` ${LINK} `, instagramStatus: "PUBLICADO" }),
      )
    ).data;
    expect(comLink).toMatchObject({ instagramUrl: LINK, instagramStatus: "PUBLICADO" });
    expect((await pedir<Produto>("GET", `/produtos/${comLink.id}`)).data).toMatchObject({
      instagramUrl: LINK,
      instagramStatus: "PUBLICADO",
    });
  });

  test('edição: altera, remove com "" e null, alterna o status; ausente mantém o gravado', async () => {
    const { id } = (await pedir<Produto>("POST", "/produtos", payload({ instagramUrl: LINK })))
      .data;

    const alterado = await pedir<Produto>(
      "PUT",
      `/produtos/${id}`,
      payload({ instagramUrl: LINK_NOVO, instagramStatus: "PUBLICADO" }),
    );
    expect(alterado.data).toMatchObject({ instagramUrl: LINK_NOVO, instagramStatus: "PUBLICADO" });

    const semCampos = await pedir<Produto>("PUT", `/produtos/${id}`, payload({ precoVenda: 140 }));
    expect(semCampos.data).toMatchObject({
      precoVenda: 140,
      instagramUrl: LINK_NOVO,
      instagramStatus: "PUBLICADO",
    });

    const vazio = await pedir<Produto>(
      "PUT",
      `/produtos/${id}`,
      payload({ instagramUrl: "", instagramStatus: "NAO_PUBLICADO" }),
    );
    expect(vazio.data).toMatchObject({ instagramUrl: null, instagramStatus: "NAO_PUBLICADO" });

    await pedir<Produto>("PUT", `/produtos/${id}`, payload({ instagramUrl: LINK }));
    const nulo = await pedir<Produto>("PUT", `/produtos/${id}`, payload({ instagramUrl: null }));
    expect(nulo.data.instagramUrl).toBeNull();
  });

  test("link inválido e status fora dos dois valores: 400 no campo; nada muda", async () => {
    const { id } = (await pedir<Produto>("POST", "/produtos", payload({ instagramUrl: LINK })))
      .data;
    for (const instagramUrl of ["javascript:alert(1)", "data:text/html,x", "instagram.com/p/x"]) {
      const erro = await erroDe(pedir("PUT", `/produtos/${id}`, payload({ instagramUrl })));
      expect(erro.statusCode).toBe(400);
      expect(erro.errors?.map((e) => e.field)).toEqual(["instagramUrl"]);
    }
    for (const instagramStatus of ["AGENDADO", "publicado", null]) {
      const erro = await erroDe(pedir("POST", "/produtos", payload({ instagramStatus })));
      expect(erro.errors?.map((e) => e.field)).toEqual(["instagramStatus"]);
    }
    expect((await pedir<Produto>("GET", `/produtos/${id}`)).data.instagramUrl).toBe(LINK);
  });

  test("produto antigo sem os campos: exibido como não publicado e editável sem perder dados", async () => {
    const { id } = (await pedir<Produto>("POST", "/produtos", payload())).data;
    const gravado = db.produtos.find((p) => p.id === id)!;
    delete gravado.instagramUrl;
    delete gravado.instagramStatus;

    const lido = (await pedir<Produto>("GET", `/produtos/${id}`)).data;
    expect(lido.instagramStatus).toBeUndefined();
    expect(statusInstagramDoProduto(lido)).toBe("NAO_PUBLICADO");

    const editado = await pedir<Produto>("PUT", `/produtos/${id}`, payload({ precoVenda: 99 }));
    expect(editado.data.precoVenda).toBe(99);
    expect(statusInstagramDoProduto(editado.data)).toBe("NAO_PUBLICADO");
  });
});
