/**
 * Galeria de mídia do produto, upload direto ao Cloudflare R2 por URL pré-assinada emitida pelo backend
 * (`/produtos/:id/midias/*`). O Backoffice nunca possui credenciais R2: pede a URL, faz o PUT direto ao bucket e
 * confirma; quem grava a mídia no produto é o backend.
 *
 * Fase 7 — galeria POR VARIANTE: cada imagem pertence a uma variante (fixada na solicitação), com ordem e principal
 * próprias; o vídeo é do produto. Espelha `mariela-backend` (`docs/galeria-midia.md`). O endpoint legado
 * `/media/presigned-upload` e os campos `variante.foto`/`video` foram removidos.
 */
export type TipoMidia = "image" | "video";

/**
 * Item de `Produto.midias` como o backend serializa (`midia-produto.schema.ts`, `_id` → `id`). O `id` é o próprio
 * `uploadId` — é isso que torna a confirmação idempotente e permite reconciliar pela galeria.
 */
export interface MidiaProduto {
  id: string;
  tipo: TipoMidia;
  /** Chave do objeto no R2 (`products/{produtoId}/…`). */
  chave: string;
  /** URL pública montada pelo backend (nunca enviada pelo cliente). */
  url: string;
  contentType: string;
  tamanho: number;
  nomeOriginal: string | null;
  /** Variante dona da imagem; sempre `null` para o vídeo (que é do produto). */
  varianteId: string | null;
  /** Posição dentro da galeria da própria variante. */
  ordem: number;
  criadoEm: string;
  criadoPor: string | null;
}

/** Principal efetiva de cada variante (todas as variantes do produto, na ordem delas). */
export interface PrincipalDaVariante {
  varianteId: string;
  /** A marcada, ou a primeira imagem da variante pela ordem; `null` sem imagens. */
  midiaPrincipalId: string | null;
}

/** `GET /produtos/:id/midias` e as respostas das edições da galeria. */
export interface GaleriaProduto {
  /** Imagens variante a variante (cada galeria pela sua ordem) e, por último, o vídeo. */
  midias: MidiaProduto[];
  variantes: PrincipalDaVariante[];
}

/** Resposta do `DELETE`: `arquivoPendente` = a mídia saiu da galeria, mas a exclusão do arquivo no R2 falhou. */
export interface RemocaoGaleria extends GaleriaProduto {
  arquivoPendente: boolean;
}

/** Corpo de `POST /produtos/:id/midias/uploads` (`SolicitarUploadGaleriaDto`). */
export interface SolicitarUploadGaleriaPayload {
  /** Nome original — usado só para conferir a extensão; nunca vira parte da chave. */
  fileName: string;
  contentType: string;
  kind: TipoMidia;
  /** Bytes; também é o `Content-Length` assinado. */
  size: number;
  /** Variante dona da imagem — obrigatória para imagem, proibida para vídeo. */
  varianteId?: string;
  /** Id de uma mídia ATIVA do mesmo tipo (e da mesma variante) que o novo arquivo vai substituir. */
  substituiMidiaId?: string;
}

/** Resposta de `POST /produtos/:id/midias/uploads` (`UploadGaleriaAutorizado`). Sem URL pública: ela só existe após a confirmação. */
export interface UploadGaleriaAutorizado {
  uploadId: string;
  /** URL assinada do `PUT`. Temporária: nunca persistida nem registrada em log. */
  uploadUrl: string;
  method: "PUT";
  /** `Content-Type` e `Cache-Control` — assinados; enviados EXATAMENTE assim. O `Content-Length` assinado é o `size`. */
  headers: Record<string, string>;
  /** Validade da URL, em segundos (600 no backend). */
  expiresIn: number;
}

/** Corpo de `POST /produtos/:id/midias/uploads/:uploadId/confirmacao` (`ConfirmarUploadDto`). A variante vem da solicitação. */
export interface ConfirmarUploadPayload {
  /** Só imagem: torna a nova imagem a principal da sua variante. */
  principal?: boolean;
  /** Pode REPETIR o registrado na solicitação; nunca trocá-lo nem introduzi-lo. */
  substituiMidiaId?: string;
}

/** Resposta da confirmação (`ConfirmacaoResposta`): a galeria inteira e a mídia confirmada. */
export interface ConfirmacaoUpload extends GaleriaProduto {
  midia: MidiaProduto;
}

/**
 * Limites da galeria — os MESMOS do backend (`media.constants.ts` e `validacao-midia.constants.ts`). O backend é a
 * autoridade (revalida tudo); aqui servem para recusar cedo, sem gastar a cota de requisições.
 * Imagem: JPEG, PNG e WebP (o backend também aceita GIF, que o Backoffice não oferece — decisão da Fase 22.8.9.8).
 * Fase 7 — imagens: 10 POR VARIANTE; vídeo: 1 por produto.
 */
const MEBIBYTE = 1024 * 1024;
export const LIMITES_GALERIA = {
  image: {
    maximo: 10,
    tamanhoMaximoBytes: 5 * MEBIBYTE,
    rotuloTamanho: "5 MB",
    tipos: { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"] },
  },
  video: {
    maximo: 1,
    tamanhoMaximoBytes: 15 * MEBIBYTE,
    rotuloTamanho: "15 MB",
    duracaoMaximaSegundos: 30,
    tipos: { "video/mp4": ["mp4"] },
  },
} as const satisfies Record<
  TipoMidia,
  {
    maximo: number;
    tamanhoMaximoBytes: number;
    rotuloTamanho: string;
    duracaoMaximaSegundos?: number;
    tipos: Record<string, readonly string[]>;
  }
>;

/** Janela do limite de requisições de upload no backend (30 por 60 s, por ADMIN). Usada quando o `Retry-After` não é legível. */
export const JANELA_LIMITE_UPLOAD_SEGUNDOS = 60;
