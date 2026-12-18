/**
 * Fase 22.8.8.4 (M4) / Fase 8.6 (item 15) — serviço central da sessão no APP DESKTOP: o Windows Credential Manager
 * (cliente da M3, `cofre-sessao.ts`) é o ÚNICO armazenamento persistente da sessão. O ESPELHO no `localStorage`
 * mantido pela M4 foi retirado na Fase 8.6: tokens no armazenamento do navegador ficam legíveis por qualquer script da
 * página.
 *
 * ── Modelo ───────────────────────────────────────────────────────────────────────────────────────────────────────
 *   - O código de autenticação continua lendo e gravando a sessão de forma SÍNCRONA pelo `token-storage.ts` (nada no
 *     protocolo de refresh/idempotência muda); no desktop, depois da abertura, esses armazenamentos são EM MEMÓRIA
 *     (`passarSessaoParaMemoria`). Toda mudança grava primeiro a cópia de trabalho (memória) e depois é gravada no
 *     cofre, CONFIRMADA por releitura e comparação. A pendência de renovação é gravada no cofre ANTES do envio do
 *     refresh (`client.ts`): se o app fechar no meio, a próxima abertura recupera o MESMO par novo.
 *   - O MARCADOR (`mariela.sessaoNativa`, sem segredo, no armazenamento do navegador) registra o SHA-256 do refresh
 *     token da última gravação confirmada ("migrada") ou que a sessão foi encerrada ("encerrada").
 *   - Web (fora do Tauri): nada muda — nenhum comando nativo é invocado (`modo: "web"`), `localStorage` como sempre.
 *
 * ── Abertura (`aguardarSessaoPreparada`, uma vez por processo) ────────────────────────────────────────────────────
 *   L = sessão deixada no `localStorage` por uma versão anterior (lida uma única vez, só para migrar; depois as chaves
 *   são APAGADAS), C = sessão no cofre, M = marcador. A sessão escolhida vai para a memória.
 *   M = "encerrada" (logout anterior) ........... nunca usa C; tenta apagá-lo de novo.
 *   L válido (C vazio, igual ou diferente) ...... usa L — pela regra da M4, o espelho era sempre igual ou mais novo que
 *                                                 o cofre (mesmo refresh token: mescla a pendência). Grava e confirma
 *                                                 no cofre; falha → modo LEGADO ("migracao_nao_confirmada").
 *   L ausente/inválido, C válido ................ usa C.
 *   Nenhum dos dois ............................. sem sessão (login).
 *   Erro de leitura/IPC no cofre ................ usa L, se houver, e entra em modo LEGADO ("cofre_indisponivel").
 *   Modo LEGADO agora significa: a sessão vale enquanto o app estiver aberto; ao reabrir, novo login. L é apagado
 *   mesmo assim — a cópia ficaria desatualizada na primeira renovação, e reapresentar um refresh token já trocado é
 *   tratado pelo backend como REUSO (todas as sessões revogadas).
 *
 * ── Durante a execução ────────────────────────────────────────────────────────────────────────────────────────────
 *   `sincronizarSessaoNativa()` grava no cofre o estado ATUAL da cópia de trabalho (lido na hora — nunca um estado
 *   antigo) e confirma. `registrarEncerramentoNativo()` marca "encerrada" SÍNCRONAMENTE e depois apaga o cofre. Uma
 *   sincronização que começou antes de um logout nunca reescreve o marcador (geração da sessão, Fase 22.8.4).
 *   Nenhum token, chave ou conteúdo é registrado em log ou devolvido em erro.
 */
import {
  criarCofreSessao,
  sessaoV1Valida,
  transporteTauri,
  type CofreSessao,
  type CodigoErroCofre,
  type PendenciaV1,
  type SessaoV1,
} from "./cofre-sessao";
import { lerRenovacaoPendente, vinculoDoRefreshToken } from "./refresh-idempotencia";
import { geracaoDaSessao } from "./session";
import {
  marcadorSessaoNativaStorageAtual,
  obterExpiraEm,
  passarSessaoParaMemoria,
  refreshTokenStorage,
  restaurarSessaoPersistida,
  tokenStorage,
} from "./token-storage";

/**
 * Por que a sessão NÃO está guardada no cofre (modo LEGADO): ela vale enquanto o app estiver aberto. Fase 8.6 — o
 * antigo `"sessoes_divergentes"` deixou de existir (sem o espelho não há duas cópias a comparar).
 */
export type MotivoModoLegado =
  /** O cofre respondeu com erro ou não respondeu (inclui falha de IPC e plataformas sem Credential Manager). */
  | "cofre_indisponivel"
  /** A gravação no cofre (migração ou login) não pôde ser confirmada. */
  | "migracao_nao_confirmada";

export type EstadoArmazenamento =
  { modo: "web" } | { modo: "nativo" } | { modo: "legado"; motivo: MotivoModoLegado };

// ─── Configuração (injetável nos testes) ─────────────────────────────────────────────────────────────────────────

interface Configuracao {
  desktop: () => boolean;
  cofre: () => CofreSessao;
}

let cofreProcesso: CofreSessao | null = null;
const configuracaoPadrao: Configuracao = {
  desktop: () => transporteTauri.disponivel(),
  // Um único cliente (fila + seq) por processo, criado só no desktop e só quando usado.
  cofre: () => (cofreProcesso ??= criarCofreSessao(transporteTauri)),
};
let configuracao: Configuracao = configuracaoPadrao;

let preparacao: Promise<EstadoArmazenamento> | null = null;
let estado: EstadoArmazenamento | null = null;
let fila: Promise<unknown> = Promise.resolve();

/** SOMENTE TESTES: troca ambiente/cofre e zera o estado do serviço. */
export function configurarSessaoNativaParaTestes(nova: Partial<Configuracao> | null): void {
  configuracao = nova ? { ...configuracaoPadrao, ...nova } : configuracaoPadrao;
  cofreProcesso = null;
  preparacao = null;
  estado = null;
  fila = Promise.resolve();
}

function enfileirar<T>(operacao: () => Promise<T>): Promise<T> {
  const resultado = fila.then(operacao, operacao);
  fila = resultado.catch(() => undefined);
  return resultado;
}

// ─── Marcador ────────────────────────────────────────────────────────────────────────────────────────────────────

type Marcador = { estado: "migrada"; vinculo: string } | { estado: "encerrada" } | null;

function lerMarcador(): Marcador {
  try {
    const bruto = marcadorSessaoNativaStorageAtual.get();
    if (!bruto) return null;
    const m = JSON.parse(bruto) as Record<string, unknown>;
    if (m["v"] !== 1) return null;
    if (m["estado"] === "encerrada") return { estado: "encerrada" };
    if (
      m["estado"] === "migrada" &&
      typeof m["vinculo"] === "string" &&
      /^[0-9a-f]{64}$/.test(m["vinculo"])
    ) {
      return { estado: "migrada", vinculo: m["vinculo"] };
    }
    return null;
  } catch {
    return null;
  }
}

function gravarMarcador(marcador: Exclude<Marcador, null>): void {
  try {
    marcadorSessaoNativaStorageAtual.set(JSON.stringify({ v: 1, ...marcador }));
  } catch {
    // Sem marcador, a próxima abertura cai num caso conservador (B indeterminado ou A) — nunca perde a sessão.
  }
}

// ─── Sessão legada ↔ formato v1 ──────────────────────────────────────────────────────────────────────────────────

type SessaoLegada =
  { tipo: "ausente" } | { tipo: "invalida" } | { tipo: "valida"; sessao: SessaoV1 };

/** Ordem fixa das chaves: a comparação de confirmação é feita sobre `JSON.stringify` deste formato. */
function normalizar(s: SessaoV1): SessaoV1 {
  return {
    v: 1,
    accessToken: s.accessToken,
    refreshToken: s.refreshToken,
    expiresAt: s.expiresAt,
    pendencia: s.pendencia
      ? { vinculo: s.pendencia.vinculo, chave: s.pendencia.chave, criadaEm: s.pendencia.criadaEm }
      : null,
  };
}

const iguais = (a: SessaoV1, b: SessaoV1) =>
  JSON.stringify(normalizar(a)) === JSON.stringify(normalizar(b));

/**
 * Lê a sessão dos armazenamentos ATUAIS (na abertura: o `localStorage` deixado por uma versão anterior; depois: a cópia
 * de trabalho em memória) e a converte para v1 (a pendência só entra se o vínculo for o do refresh token atual).
 */
async function lerSessaoLegada(): Promise<SessaoLegada> {
  let accessToken: string | null;
  let refreshToken: string | null;
  try {
    accessToken = tokenStorage.get();
    refreshToken = refreshTokenStorage.get();
  } catch {
    return { tipo: "invalida" };
  }
  if (!accessToken && !refreshToken) return { tipo: "ausente" };
  if (!accessToken || !refreshToken) return { tipo: "invalida" };
  const expiresAt = obterExpiraEm() ?? 0; // sem expiração conhecida → vencido → renovação proativa (como hoje)
  const registro = lerRenovacaoPendente();
  let pendencia: PendenciaV1 | null = null;
  if (registro && registro.vinculo === (await vinculoDoRefreshToken(refreshToken))) {
    pendencia = { vinculo: registro.vinculo, chave: registro.chave, criadaEm: registro.criadaEm };
  }
  const sessao: SessaoV1 = { v: 1, accessToken, refreshToken, expiresAt, pendencia };
  return sessaoV1Valida(sessao) ? { tipo: "valida", sessao } : { tipo: "invalida" };
}

/** Grava a sessão escolhida na cópia de trabalho (memória, depois de `passarSessaoParaMemoria`). */
function escreverCopiaDeTrabalho(s: SessaoV1): void {
  restaurarSessaoPersistida({
    accessToken: s.accessToken,
    refreshToken: s.refreshToken,
    expiresAt: s.expiresAt,
    pendenciaSerializada: s.pendencia
      ? JSON.stringify({
          versao: 1,
          vinculo: s.pendencia.vinculo,
          chave: s.pendencia.chave,
          criadaEm: s.pendencia.criadaEm,
          estado: "pendente",
        })
      : null,
  });
}

// ─── Gravação confirmada no cofre ────────────────────────────────────────────────────────────────────────────────

type ResultadoGravacao =
  { ok: true } | { ok: false; codigo: CodigoErroCofre | "CONTEUDO_DIVERGENTE" };

/** Grava, relê e compara. NÃO mexe no marcador (quem chama decide, conforme a geração). */
async function gravarConfirmando(cofre: CofreSessao, sessao: SessaoV1): Promise<ResultadoGravacao> {
  const gravacao = await cofre.gravar(sessao);
  if (!gravacao.ok) return gravacao;
  const leitura = await cofre.carregar();
  if (!leitura.ok) return leitura;
  if (!leitura.valor || !iguais(leitura.valor, sessao))
    return { ok: false, codigo: "CONTEUDO_DIVERGENTE" };
  return { ok: true };
}

async function marcarMigrada(sessao: SessaoV1): Promise<void> {
  gravarMarcador({ estado: "migrada", vinculo: await vinculoDoRefreshToken(sessao.refreshToken) });
}

// ─── Abertura ────────────────────────────────────────────────────────────────────────────────────────────────────

async function preparar(): Promise<EstadoArmazenamento> {
  if (!configuracao.desktop()) return { modo: "web" };
  const cofre = configuracao.cofre();
  return enfileirar(async () => {
    // Sessão deixada no `localStorage` por uma versão com o espelho: lida UMA vez e apagada já (antes de qualquer
    // outra espera), seja qual for o desfecho — a partir daqui a cópia de trabalho é só em memória.
    const legada = await lerSessaoLegada();
    passarSessaoParaMemoria();

    const leitura = await cofre.carregar();
    if (!leitura.ok && leitura.codigo !== "RESPOSTA_INVALIDA") {
      // Cofre indisponível: a sessão anterior (se houver) vale enquanto o app estiver aberto.
      if (legada.tipo === "valida") escreverCopiaDeTrabalho(legada.sessao);
      return { modo: "legado", motivo: "cofre_indisponivel" } as const;
    }
    const nativa = leitura.ok ? leitura.valor : null; // conteúdo inválido no cofre = sem sessão nativa utilizável
    const cofreInvalido = !leitura.ok;
    const marcador = lerMarcador();

    // Logout anterior: o cofre nunca ressuscita a sessão encerrada.
    if (marcador?.estado === "encerrada" && (nativa || cofreInvalido)) {
      await cofre.apagar(); // melhor esforço; o marcador continua "encerrada" até um login novo
    }
    const nativaUtilizavel = marcador?.estado === "encerrada" ? null : nativa;

    if (legada.tipo === "valida") {
      // Migração da versão com espelho: o espelho era sempre igual ou mais novo que o cofre (regra da M4).
      const escolhida: SessaoV1 =
        nativaUtilizavel && nativaUtilizavel.refreshToken === legada.sessao.refreshToken
          ? { ...legada.sessao, pendencia: legada.sessao.pendencia ?? nativaUtilizavel.pendencia }
          : legada.sessao;
      escreverCopiaDeTrabalho(escolhida);
      if (!nativaUtilizavel || !iguais(escolhida, nativaUtilizavel)) {
        const r = await gravarConfirmando(cofre, escolhida);
        if (!r.ok) return { modo: "legado", motivo: "migracao_nao_confirmada" } as const;
      }
      await marcarMigrada(escolhida);
      return { modo: "nativo" } as const;
    }

    if (nativaUtilizavel) {
      escreverCopiaDeTrabalho(nativaUtilizavel);
      await marcarMigrada(nativaUtilizavel);
      return { modo: "nativo" } as const;
    }

    // Sem sessão utilizável: o fluxo atual decide (sem sessão → login).
    return { modo: "nativo" } as const;
  });
}

/**
 * Prepara (uma única vez por processo) o armazenamento da sessão. TODO acesso aos tokens no desktop aguarda isto:
 * a abertura carrega a sessão do cofre (ou migra a anterior) para a memória. Na web, resolve imediatamente.
 */
export function aguardarSessaoPreparada(): Promise<EstadoArmazenamento> {
  preparacao ??= preparar()
    .catch((): EstadoArmazenamento => {
      // Falha inesperada: nunca deixa tokens no armazenamento do navegador (no desktop).
      if (configuracao.desktop()) passarSessaoParaMemoria();
      return { modo: "legado", motivo: "cofre_indisponivel" };
    })
    .then((resultado) => (estado = resultado));
  return preparacao;
}

/** Estado atual (ou `null` antes da preparação terminar). */
export function estadoArmazenamento(): EstadoArmazenamento | null {
  return estado;
}

// ─── Durante a execução ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * Grava no cofre o estado ATUAL da cópia de trabalho e confirma. `true` = cofre confirmado igual à cópia (ou nada a
 * fazer fora do modo nativo). `false` = não confirmado (a próxima gravação tenta de novo).
 */
export function sincronizarSessaoNativa(): Promise<boolean> {
  if (!configuracao.desktop()) return Promise.resolve(true);
  return aguardarSessaoPreparada().then(() => {
    // O estado VIGENTE (um login pode ter mudado o modo depois da preparação), não o resultado memorizado.
    if (estado?.modo !== "nativo") return true;
    const cofre = configuracao.cofre();
    const geracao = geracaoDaSessao();
    return enfileirar(async () => {
      const legada = await lerSessaoLegada();
      if (legada.tipo !== "valida") return legada.tipo === "ausente"; // sem sessão: o encerramento cuida do cofre
      if (geracaoDaSessao() !== geracao) return false; // a sessão mudou (logout/login): não grava estado antigo
      const r = await gravarConfirmando(cofre, legada.sessao);
      if (!r.ok || geracaoDaSessao() !== geracao) return false;
      await marcarMigrada(legada.sessao);
      return true;
    });
  });
}

/**
 * Fim da sessão (logout, rejeição definitiva). Marca "encerrada" IMEDIATAMENTE (síncrono) — mesmo que apagar o cofre
 * falhe, a próxima abertura não restaura a sessão antiga — e então apaga o cofre (alvo fixo; só esta sessão).
 */
export function registrarEncerramentoNativo(): Promise<boolean> {
  if (!configuracao.desktop()) return Promise.resolve(true);
  gravarMarcador({ estado: "encerrada" });
  return aguardarSessaoPreparada().then(() => {
    const cofre = configuracao.cofre();
    return enfileirar(async () => (await cofre.apagar()).ok);
  });
}

/**
 * Depois de um LOGIN novo: a sessão nova substitui qualquer anterior (inclusive um estado divergente), então é
 * gravada no cofre e confirmada. Falha → modo LEGADO explícito (a sessão nova vale enquanto o app estiver aberto).
 */
export function persistirLoginNativo(): Promise<EstadoArmazenamento> {
  if (!configuracao.desktop()) return Promise.resolve({ modo: "web" });
  return aguardarSessaoPreparada().then(() => {
    const cofre = configuracao.cofre();
    const geracao = geracaoDaSessao();
    return enfileirar(async (): Promise<EstadoArmazenamento> => {
      const legada = await lerSessaoLegada();
      if (legada.tipo !== "valida" || geracaoDaSessao() !== geracao) {
        return (estado = { modo: "legado", motivo: "migracao_nao_confirmada" });
      }
      const r = await gravarConfirmando(cofre, legada.sessao);
      if (!r.ok || geracaoDaSessao() !== geracao) {
        return (estado = {
          modo: "legado",
          motivo: r.ok ? "migracao_nao_confirmada" : "cofre_indisponivel",
        });
      }
      await marcarMigrada(legada.sessao);
      return (estado = { modo: "nativo" });
    });
  });
}
