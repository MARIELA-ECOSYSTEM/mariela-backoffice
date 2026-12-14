import { registerMock } from "./mock-transport";
import { db, gerarId } from "./db";
import {
  agoraMidiaMock,
  assinarEnvioMock,
  consumirFalha,
  excluirObjetoMock,
  objetoMock,
  type FalhaSimuladaMidia,
} from "./armazenamento-midia.mock";
import { ApiError, type ApiFieldError } from "@/types/api";
import {
  LIMITES_GALERIA,
  type ConfirmarUploadPayload,
  type GaleriaProduto,
  type MidiaProduto,
  type SolicitarUploadGaleriaPayload,
  type TipoMidia,
} from "@/types/media";
import type { Produto } from "@/types/produto";
import { idPrincipalDaVariante, imagensDaVariante } from "@/utils/galeria";

/**
 * Galeria do produto na Mock API, com as MESMAS regras do backend (`galeria.service.ts`, Fase 7): cada IMAGEM pertence
 * a uma variante (fixada na solicitação), com limite (10), ordem e principal por variante; o vídeo (1) é do produto. A
 * solicitação registra um upload pendente que reserva vaga por 10 min; o PUT vai ao armazenamento simulado
 * (`armazenamento-midia.mock.ts`); a confirmação confere o objeto (existência, tamanho, tipo) e é idempotente (o id da
 * mídia é o `uploadId`). O DELETE exclui também o objeto (`arquivoPendente` se a exclusão falhar). Determinística: ids
 * por sequência, sem rede. A validação de CONTEÚDO real (decodificação) é só do backend.
 */

const EXPIRACAO_URL_S = 600;
const PRAZO_REGISTRO_MS = 24 * 60 * 60 * 1000;
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const BASE_URL_MOCK = "https://midia.mock.invalid";
/** O backend também aceita GIF em imagem; mantido aqui para o mock recusar exatamente o mesmo que o backend. */
const MIME_BACKEND: Record<TipoMidia, Record<string, readonly string[]>> = {
  image: { ...LIMITES_GALERIA.image.tipos, "image/gif": ["gif"] },
  video: { ...LIMITES_GALERIA.video.tipos },
};

type EstadoUpload = "pendente" | "confirmado" | "removido";
interface UploadMock {
  uploadId: string;
  produtoId: string;
  varianteId: string | null;
  chave: string;
  tipo: TipoMidia;
  contentType: string;
  tamanho: number;
  nomeOriginal: string;
  substituiMidiaId: string | null;
  estado: EstadoUpload;
  /** Fase 7 — `false` em um `removido` = exclusão do arquivo pendente. */
  objetoExcluido: boolean;
  urlExpiraEm: number;
  limpezaApos: number;
}
const uploads = new Map<string, UploadMock>();

/** Só testes: esquece os uploads registrados. */
export function reiniciarGaleriaMock(): void {
  uploads.clear();
}

const MSG_MIDIA_NAO_ENCONTRADA = "Mídia não encontrada neste produto.";
const MSG_VARIANTE = "Variante não encontrada neste produto.";
const rotulo = (tipo: TipoMidia, n: number) =>
  tipo === "image" ? (n === 1 ? "imagem" : "imagens") : n === 1 ? "vídeo" : "vídeos";
const escopo = (tipo: TipoMidia) => (tipo === "image" ? "por variante" : "por produto");
const erroCampo = (field: string, message: string) =>
  ApiError.validation(message, [{ field, message }]);

function produtoOuFalhar(id: string): Produto {
  const produto = db.produtos.find((p) => p.id === id);
  if (!produto) throw ApiError.notFound("Produto não encontrado.");
  produto.midias ??= [];
  return produto;
}

/** Imagens da variante ou o vídeo do produto. */
function midiasDoEscopo(
  produto: Produto,
  tipo: TipoMidia,
  varianteId: string | null,
): MidiaProduto[] {
  return tipo === "image"
    ? varianteId
      ? imagensDaVariante(produto, varianteId)
      : []
    : (produto.midias ?? []).filter((m) => m.tipo === "video");
}

function galeria(produto: Produto): GaleriaProduto {
  const imagens = produto.variantes.flatMap((v) => imagensDaVariante(produto, v.id));
  const videos = (produto.midias ?? []).filter((m) => m.tipo === "video");
  return {
    midias: structuredClone([...imagens, ...videos]),
    variantes: produto.variantes.map((v) => ({
      varianteId: v.id,
      midiaPrincipalId: idPrincipalDaVariante(produto, v),
    })),
  };
}

function falhaSimulada(etapa: "solicitacao" | "confirmacao"): void {
  const f = consumirFalha(etapa);
  if (f) lancarFalhaSimulada(f);
}

/** Lança o erro HTTP correspondente à falha simulada (mesma forma dos erros do backend). */
function lancarFalhaSimulada(f: FalhaSimuladaMidia): void {
  if (f.endsWith("-403"))
    throw new ApiError({ statusCode: 403, code: "FORBIDDEN", message: "Acesso não permitido." });
  if (f.endsWith("-409"))
    throw ApiError.conflict("Conflito simulado com o estado atual da galeria.");
  if (f.endsWith("-429")) {
    throw new ApiError({
      statusCode: 429,
      code: "TOO_MANY_REQUESTS",
      message:
        "Muitas solicitações de envio de mídia em pouco tempo. Aguarde um instante e tente novamente.",
      retryAfterSegundos: 42,
    });
  }
  if (f === "confirmacao-rede")
    throw new ApiError({
      statusCode: 0,
      code: "NETWORK_ERROR",
      message: "Falha de conexão com o servidor.",
    });
  if (f.endsWith("-503") && f !== "confirmacao-gravar-e-503") {
    throw new ApiError({
      statusCode: 503,
      code: "STORAGE_UNAVAILABLE",
      message: "Armazenamento de mídia indisponível no momento. Tente novamente.",
    });
  }
}

function garantirLimite(quantidade: number, tipo: TipoMidia, substituida: string | null): void {
  if (substituida) return;
  const limite = LIMITES_GALERIA[tipo].maximo;
  if (quantidade >= limite) {
    throw ApiError.conflict(
      `Limite de ${limite} ${rotulo(tipo, limite)} ${escopo(tipo)} atingido.`,
    );
  }
}

/** Exclui o arquivo de um registro removido; devolve `true` se a exclusão ficou pendente. */
function excluirArquivo(registro: UploadMock | undefined, chave: string): boolean {
  if (!excluirObjetoMock(chave)) return true;
  if (registro) registro.objetoExcluido = true;
  return false;
}

export function registerGaleriaMocks(): void {
  registerMock("POST", "/produtos/:id/midias/uploads", ({ params, body }) => {
    falhaSimulada("solicitacao");
    const produto = produtoOuFalhar(params["id"]!);
    const dto = (body ?? {}) as Partial<SolicitarUploadGaleriaPayload>;
    const erros: ApiFieldError[] = [];
    const kind = dto.kind;
    if (kind !== "image" && kind !== "video")
      erros.push({ field: "kind", message: "Tipo de mídia inválido. Use 'image' ou 'video'." });
    if (!dto.fileName?.trim())
      erros.push({ field: "fileName", message: "Nome do arquivo é obrigatório." });
    if (!Number.isInteger(dto.size) || (dto.size ?? 0) < 1)
      erros.push({ field: "size", message: "Tamanho deve ser maior que zero." });
    let extensao = "";
    if (kind === "image" || kind === "video") {
      const extensoes = dto.contentType ? MIME_BACKEND[kind][dto.contentType] : undefined;
      const nome = (dto.fileName ?? "").trim();
      const informada = nome.includes(".")
        ? nome.slice(nome.lastIndexOf(".") + 1).toLowerCase()
        : "";
      if (!extensoes)
        erros.push({ field: "contentType", message: "Tipo de arquivo não permitido." });
      else if (!extensoes.includes(informada))
        erros.push({
          field: "fileName",
          message: "A extensão do arquivo não corresponde ao tipo.",
        });
      else extensao = extensoes[0]!;
      if ((dto.size ?? 0) > LIMITES_GALERIA[kind].tamanhoMaximoBytes) {
        erros.push({
          field: "size",
          message: `O arquivo excede ${LIMITES_GALERIA[kind].rotuloTamanho}.`,
        });
      }
    }
    if (erros.length) throw ApiError.validation("Dados inválidos.", erros);
    const tipo = kind as TipoMidia;

    // Fase 7 — imagem: variante obrigatória e do próprio produto; vídeo: do produto.
    const varianteId = tipo === "image" ? (dto.varianteId ?? null) : null;
    if (tipo === "video" && dto.varianteId)
      throw erroCampo(
        "varianteId",
        "Vídeos são do produto e não podem ser associados a uma variante.",
      );
    if (tipo === "image" && (!varianteId || !produto.variantes.some((v) => v.id === varianteId)))
      throw erroCampo("varianteId", MSG_VARIANTE);

    const substituiMidiaId = dto.substituiMidiaId ?? null;
    if (substituiMidiaId) {
      const antiga = produto.midias!.find((m) => m.id === substituiMidiaId);
      if (!antiga) throw ApiError.notFound("Mídia a substituir não encontrada neste produto.");
      if (antiga.tipo !== tipo)
        throw erroCampo("substituiMidiaId", "A substituição precisa ser do mesmo tipo.");
      if (tipo === "image" && antiga.varianteId !== varianteId)
        throw erroCampo(
          "substituiMidiaId",
          "A substituição precisa ser na mesma variante da imagem substituída.",
        );
    } else {
      const atuais = midiasDoEscopo(produto, tipo, varianteId).length;
      garantirLimite(atuais, tipo, null);
      const agora = agoraMidiaMock();
      const reservas = [...uploads.values()].filter(
        (u) =>
          u.produtoId === produto.id &&
          u.tipo === tipo &&
          u.varianteId === varianteId &&
          u.estado === "pendente" &&
          !u.substituiMidiaId &&
          u.urlExpiraEm > agora,
      ).length;
      const limite = LIMITES_GALERIA[tipo].maximo;
      if (atuais + reservas >= limite) {
        throw ApiError.conflict(
          `Limite de ${limite} ${rotulo(tipo, limite)} ${escopo(tipo)} atingido, contando ${reservas} envio(s) ainda não confirmado(s). ` +
            "Conclua esses envios ou aguarde até 10 minutos para que expirem.",
        );
      }
    }

    const agora = agoraMidiaMock();
    const uploadId = gerarId("upl");
    const chave = `products/${produto.id}/${uploadId}.${extensao}`;
    uploads.set(uploadId, {
      uploadId,
      produtoId: produto.id,
      varianteId,
      chave,
      tipo,
      contentType: dto.contentType!,
      tamanho: dto.size!,
      nomeOriginal: dto.fileName!.trim(),
      substituiMidiaId,
      estado: "pendente",
      objetoExcluido: false,
      urlExpiraEm: agora + EXPIRACAO_URL_S * 1000,
      limpezaApos: agora + PRAZO_REGISTRO_MS,
    });
    const headers = { "Content-Type": dto.contentType!, "Cache-Control": CACHE_CONTROL };
    const uploadUrl = assinarEnvioMock(uploadId, {
      chave,
      method: "PUT",
      headers,
      tamanho: dto.size!,
      venceEm: agora + EXPIRACAO_URL_S * 1000,
    });
    return { data: { uploadId, uploadUrl, method: "PUT", headers, expiresIn: EXPIRACAO_URL_S } };
  });

  registerMock("POST", "/produtos/:id/midias/uploads/:uploadId/confirmacao", ({ params, body }) => {
    const registro = uploads.get(params["uploadId"]!);
    if (!registro || registro.produtoId !== params["id"])
      throw ApiError.notFound("Upload não encontrado para este produto.");
    const simulada = consumirFalha("confirmacao");
    if (simulada && simulada !== "confirmacao-gravar-e-503") lancarFalhaSimulada(simulada);
    const dto = (body ?? {}) as ConfirmarUploadPayload & { varianteId?: unknown };
    if (dto.varianteId !== undefined)
      throw erroCampo("varianteId", "property varianteId should not exist");
    const alvo = registro.substituiMidiaId;
    if (dto.substituiMidiaId !== undefined && dto.substituiMidiaId !== alvo) {
      throw ApiError.conflict(
        "O substituiMidiaId informado é diferente do registrado na solicitação deste upload.",
      );
    }
    const produto = produtoOuFalhar(registro.produtoId);
    const jaNaGaleria = produto.midias!.find((m) => m.id === registro.uploadId);
    if (jaNaGaleria) {
      registro.estado = "confirmado";
      return { data: { ...galeria(produto), midia: structuredClone(jaNaGaleria) } };
    }
    if (registro.estado !== "pendente")
      throw ApiError.conflict("Este upload não pode ser confirmado: ele está encerrado.");
    if (agoraMidiaMock() > registro.limpezaApos)
      throw ApiError.conflict("Upload expirado. Solicite um novo upload.");
    if (registro.tipo === "video" && dto.principal)
      throw erroCampo("principal", "Somente imagens podem ser a imagem principal.");

    const objeto = objetoMock(registro.chave);
    if (!objeto)
      throw erroCampo(
        "uploadId",
        "O arquivo não foi encontrado no armazenamento. Envie o arquivo antes de confirmar.",
      );
    if (objeto.tamanho !== registro.tamanho)
      throw erroCampo(
        "size",
        "O tamanho do arquivo enviado é diferente do declarado na solicitação.",
      );
    if (objeto.contentType !== registro.contentType)
      throw erroCampo(
        "contentType",
        "O tipo do arquivo enviado é diferente do declarado na solicitação.",
      );

    const variante = registro.varianteId
      ? (produto.variantes.find((v) => v.id === registro.varianteId) ?? null)
      : null;
    if (registro.tipo === "image" && !variante)
      throw ApiError.conflict("A variante desta imagem não existe mais. Solicite um novo upload.");
    const doEscopo = midiasDoEscopo(produto, registro.tipo, registro.varianteId);
    let ordem = doEscopo.reduce((maior, m) => Math.max(maior, m.ordem + 1), 0);
    let principal = dto.principal === true;
    let antiga: MidiaProduto | null = null;
    if (alvo) {
      antiga = produto.midias!.find((m) => m.id === alvo) ?? null;
      if (!antiga)
        throw ApiError.conflict(
          "A mídia a ser substituída não está mais na galeria. Solicite um novo upload.",
        );
      ordem = antiga.ordem;
      if (variante && variante.midiaPrincipalId === antiga.id) principal = true;
    }
    garantirLimite(doEscopo.length, registro.tipo, antiga?.id ?? null);
    if (antiga) {
      if (variante && variante.midiaPrincipalId === antiga.id) variante.midiaPrincipalId = null;
      produto.midias = produto.midias!.filter((m) => m.id !== antiga!.id);
      const registroAntigo = uploads.get(antiga.id);
      if (registroAntigo) registroAntigo.estado = "removido";
      excluirArquivo(registroAntigo, antiga.chave);
    }
    const midia: MidiaProduto = {
      id: registro.uploadId,
      tipo: registro.tipo,
      chave: registro.chave,
      url: `${BASE_URL_MOCK}/${registro.chave}`,
      contentType: registro.contentType,
      tamanho: registro.tamanho,
      nomeOriginal: registro.nomeOriginal,
      varianteId: registro.tipo === "image" ? registro.varianteId : null,
      ordem,
      criadoEm: new Date(agoraMidiaMock()).toISOString(),
      criadoPor: "usr-mock",
    };
    produto.midias = [...produto.midias!, midia];
    if (principal && variante) variante.midiaPrincipalId = midia.id;
    registro.estado = "confirmado";
    if (simulada === "confirmacao-gravar-e-503") {
      // Gravou, mas a resposta "se perde": o cliente precisa reconciliar.
      throw new ApiError({
        statusCode: 503,
        code: "STORAGE_UNAVAILABLE",
        message: "Armazenamento de mídia indisponível no momento. Tente novamente.",
      });
    }
    return { data: { ...galeria(produto), midia: structuredClone(midia) } };
  });

  registerMock("GET", "/produtos/:id/midias", ({ params }) => ({
    data: galeria(produtoOuFalhar(params["id"]!)),
  }));

  registerMock("PUT", "/produtos/:id/midias/principal", ({ params, body }) => {
    const produto = produtoOuFalhar(params["id"]!);
    const midiaId = (body as { midiaId?: string } | null)?.midiaId ?? "";
    const midia = produto.midias!.find((m) => m.id === midiaId);
    if (!midia) throw ApiError.notFound(MSG_MIDIA_NAO_ENCONTRADA);
    if (midia.tipo !== "image")
      throw erroCampo("midiaId", "Somente imagens podem ser a imagem principal.");
    const variante = produto.variantes.find((v) => v.id === midia.varianteId);
    if (!variante)
      throw ApiError.conflict("A imagem não pertence a nenhuma variante deste produto.");
    variante.midiaPrincipalId = midia.id;
    return { data: galeria(produto) };
  });

  registerMock("PUT", "/produtos/:id/midias/ordem", ({ params, body }) => {
    const produto = produtoOuFalhar(params["id"]!);
    const corpo = (body ?? {}) as { varianteId?: unknown; midiaIds?: unknown };
    const ids = corpo.midiaIds;
    if (
      typeof corpo.varianteId !== "string" ||
      !produto.variantes.some((v) => v.id === corpo.varianteId)
    )
      throw erroCampo("varianteId", MSG_VARIANTE);
    if (!Array.isArray(ids) || ids.some((i) => typeof i !== "string"))
      throw erroCampo("midiaIds", "Informe a lista de mídias.");
    if (new Set(ids).size !== ids.length)
      throw erroCampo("midiaIds", "A lista de mídias contém ids repetidos.");
    const atuais = new Set(imagensDaVariante(produto, corpo.varianteId).map((m) => m.id));
    if (ids.length !== atuais.size || ids.some((i) => !atuais.has(i as string))) {
      throw erroCampo(
        "midiaIds",
        "A lista deve conter exatamente todas as imagens atuais da variante, sem ausentes nem de outras variantes.",
      );
    }
    produto.midias = produto.midias!.map((m) =>
      atuais.has(m.id) ? { ...m, ordem: ids.indexOf(m.id) } : m,
    );
    return { data: galeria(produto) };
  });

  registerMock("DELETE", "/produtos/:id/midias/:midiaId", ({ params }) => {
    const produto = produtoOuFalhar(params["id"]!);
    const midiaId = params["midiaId"]!;
    const midia = produto.midias!.find((m) => m.id === midiaId);
    if (!midia) {
      // Retomada de uma exclusão de arquivo pendente (idempotente).
      const registro = uploads.get(midiaId);
      if (!registro || registro.produtoId !== produto.id || registro.estado !== "removido")
        throw ApiError.notFound(MSG_MIDIA_NAO_ENCONTRADA);
      const arquivoPendente = registro.objetoExcluido
        ? false
        : excluirArquivo(registro, registro.chave);
      return { data: { ...galeria(produto), arquivoPendente } };
    }
    produto.midias = produto.midias!.filter((m) => m.id !== midia.id);
    const variante = produto.variantes.find((v) => v.id === midia.varianteId);
    if (variante && variante.midiaPrincipalId === midia.id) variante.midiaPrincipalId = null;
    const registro = uploads.get(midia.id);
    if (registro) registro.estado = "removido";
    const arquivoPendente = excluirArquivo(registro, midia.chave);
    return { data: { ...galeria(produto), arquivoPendente } };
  });
}
