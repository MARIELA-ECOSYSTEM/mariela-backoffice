import { registerMock } from "./mock-transport";
import { agora, clonar, db, gerarId } from "./db";
import { ApiError } from "@/types/api";
import type {
  Adquirente,
  AtualizarAdquirentePayload,
  CriarAdquirentePayload,
  ModalidadeTarifa,
  TarifaConfig,
  TarifaConfigPayload,
  TarifaPix,
} from "@/types/adquirente";
import { BANDEIRAS } from "@/utils/tarifas";

function arredondar(valor: number): number {
  return Number(valor.toFixed(2));
}

function normalizarNome(nome: string): string {
  return nome.trim().toLowerCase();
}

/** Só adquirentes NÃO excluídas — mesmo filtro de `encontrarPorIdOuFalhar`/`listarAtivas` no backend real. */
function encontrarAtiva(id: string): Adquirente {
  const adquirente = db.adquirentes.find((item) => item.id === id && item.excluidoEm === null);
  if (!adquirente) throw ApiError.notFound("Adquirente não encontrada.");
  return adquirente;
}

function garantirNomeDisponivel(nomeNormalizado: string, ignorarId?: string): void {
  const existente = db.adquirentes.find(
    (item) =>
      item.excluidoEm === null &&
      item.id !== ignorarId &&
      normalizarNome(item.nome) === nomeNormalizado,
  );
  if (existente) throw ApiError.conflict("Já existe uma adquirente cadastrada com este nome.");
}

const invalido = (field: string, message: string) =>
  ApiError.validation("Dados inválidos.", [{ field, message }]);

/**
 * Mesmas regras de `AdquirentesService.validarTabelaTarifas` no backend real (Item 4): débito só 1x; crédito 1x–12x;
 * percentual 0–100; nenhuma combinação (modalidade, bandeira, parcelas) — inclusive a padrão — se repete.
 */
function validarTabelaTarifas(tarifas: TarifaConfigPayload[]): TarifaConfig[] {
  const vistos = new Set<string>();
  for (const tarifa of tarifas) {
    if (tarifa.modalidade === "debito" && tarifa.parcelas !== 1)
      throw invalido("tabelaTarifas", "Débito só pode ter 1 parcela.");
    if (tarifa.parcelas < 1 || tarifa.parcelas > 12)
      throw invalido("tabelaTarifas", "Crédito vai de 1x a 12x.");
    if (tarifa.percentual < 0 || tarifa.percentual > 100)
      throw invalido("tabelaTarifas", "Percentual não pode ser maior que 100%.");
    if (tarifa.bandeira && !(BANDEIRAS as readonly string[]).includes(tarifa.bandeira))
      throw invalido("tabelaTarifas", "Bandeira inválida.");
    const chave = `${tarifa.modalidade}:${tarifa.bandeira ?? "PADRAO"}:${tarifa.parcelas}`;
    if (vistos.has(chave)) {
      throw invalido(
        "tabelaTarifas",
        `Já existe uma tarifa para ${tarifa.modalidade === "credito" ? "crédito" : "débito"} em ${tarifa.parcelas}x.`,
      );
    }
    vistos.add(chave);
  }
  return tarifas.map((tarifa) => ({
    id: gerarId("tar"),
    modalidade: tarifa.modalidade as ModalidadeTarifa,
    bandeira: tarifa.bandeira ?? null,
    parcelas: tarifa.parcelas,
    percentual: arredondar(tarifa.percentual),
  }));
}

/** Item 4 — exatamente um tipo de tarifa PIX; resíduo do outro tipo é recusado (como o backend). */
function validarPix(pix: unknown): TarifaPix {
  if (pix === undefined || pix === null)
    return { tipo: "ISENTO", percentual: null, valorFixo: null };
  const { tipo, percentual, valorFixo } = pix as {
    tipo?: string;
    percentual?: number | null;
    valorFixo?: number | null;
  };
  const temPercentual = percentual !== undefined && percentual !== null;
  const temFixo = valorFixo !== undefined && valorFixo !== null;
  if (tipo === "ISENTO") {
    if (temPercentual || temFixo)
      throw invalido("pix", "PIX isento não aceita percentual nem valor fixo.");
    return { tipo: "ISENTO", percentual: null, valorFixo: null };
  }
  if (tipo === "PERCENTUAL") {
    if (temFixo)
      throw invalido(
        "pix",
        "PIX percentual não aceita valor fixo: escolha percentual OU valor fixo.",
      );
    if (!temPercentual || percentual! < 0 || percentual! > 100)
      throw invalido("pix", "Informe o percentual da tarifa PIX.");
    return { tipo: "PERCENTUAL", percentual: percentual!, valorFixo: null };
  }
  if (tipo === "FIXO") {
    if (temPercentual)
      throw invalido(
        "pix",
        "PIX com valor fixo não aceita percentual: escolha percentual OU valor fixo.",
      );
    if (!temFixo || valorFixo! < 0) throw invalido("pix", "Informe o valor fixo da tarifa PIX.");
    return { tipo: "FIXO", percentual: null, valorFixo: valorFixo! };
  }
  throw invalido("pix", "Tipo de tarifa PIX inválido.");
}

function canonica(tabela: readonly TarifaConfig[], pix: TarifaPix): string {
  return JSON.stringify({
    linhas: tabela
      .map((t) => `${t.modalidade}|${t.bandeira ?? "PADRAO"}|${t.parcelas}|${t.percentual}`)
      .sort(),
    pix,
  });
}

export function registerAdquirentesMocks(): void {
  registerMock("GET", "/adquirentes", ({ query }) => {
    const busca = typeof query["busca"] === "string" ? query["busca"].trim().toLowerCase() : "";
    const page = Number(query["page"] ?? 1) || 1;
    const limit = Number(query["limit"] ?? 20) || 20;

    const ativas = db.adquirentes
      .filter((item) => item.excluidoEm === null)
      .filter((item) => !busca || item.nome.toLowerCase().includes(busca))
      .sort((a, b) => a.nome.localeCompare(b.nome));

    const total = ativas.length;
    const inicio = (page - 1) * limit;
    const pagina = ativas.slice(inicio, inicio + limit);

    return {
      data: clonar(pagina),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  });

  registerMock("GET", "/adquirentes/:id", ({ params }) => ({
    data: clonar(encontrarAtiva(params["id"]!)),
  }));

  registerMock("POST", "/adquirentes", ({ body }) => {
    const payload = (body ?? {}) as Partial<CriarAdquirentePayload>;
    const nome = (payload.nome ?? "").trim();
    if (!nome)
      throw ApiError.validation("Dados inválidos.", [
        { field: "nome", message: "Nome é obrigatório." },
      ]);

    const nomeNormalizado = normalizarNome(nome);
    garantirNomeDisponivel(nomeNormalizado);
    const tabelaTarifas = validarTabelaTarifas(payload.tabelaTarifas ?? []);

    const adquirente: Adquirente = {
      id: gerarId("adq"),
      nome,
      ativo: payload.ativo ?? true,
      observacao: payload.observacao?.trim() || null,
      tabelaTarifas,
      pix: validarPix(payload.pix),
      versaoTabela: 1,
      tabelaAtualizadaEm: agora(),
      excluidoEm: null,
      criadoEm: agora(),
      atualizadoEm: agora(),
    };
    db.adquirentes.unshift(adquirente);
    return { data: clonar(adquirente) };
  });

  registerMock("PATCH", "/adquirentes/:id", ({ params, body }) => {
    const adquirente = encontrarAtiva(params["id"]!);
    const payload = (body ?? {}) as Partial<AtualizarAdquirentePayload>;

    if (payload.nome !== undefined) {
      const nome = payload.nome.trim();
      if (!nome)
        throw ApiError.validation("Dados inválidos.", [
          { field: "nome", message: "Nome não pode ser vazio." },
        ]);
      garantirNomeDisponivel(normalizarNome(nome), adquirente.id);
      adquirente.nome = nome;
    }
    if (payload.ativo !== undefined) adquirente.ativo = payload.ativo;
    if (payload.observacao !== undefined)
      adquirente.observacao = payload.observacao?.trim() || null;
    if (payload.tabelaTarifas !== undefined || payload.pix !== undefined) {
      const tabela =
        payload.tabelaTarifas !== undefined
          ? validarTabelaTarifas(payload.tabelaTarifas)
          : adquirente.tabelaTarifas;
      const pix = payload.pix !== undefined ? validarPix(payload.pix) : adquirente.pix;
      // Item 4 — só uma mudança efetiva gera nova versão da tabela.
      if (canonica(tabela, pix) !== canonica(adquirente.tabelaTarifas, adquirente.pix)) {
        adquirente.tabelaTarifas = tabela;
        adquirente.pix = pix;
        adquirente.versaoTabela = (adquirente.versaoTabela ?? 1) + 1;
        adquirente.tabelaAtualizadaEm = agora();
      }
    }
    adquirente.atualizadoEm = agora();

    return { data: clonar(adquirente) };
  });

  registerMock("DELETE", "/adquirentes/:id", ({ params }) => {
    const adquirente = encontrarAtiva(params["id"]!);
    adquirente.excluidoEm = agora();
    return { data: { id: adquirente.id } };
  });
}
