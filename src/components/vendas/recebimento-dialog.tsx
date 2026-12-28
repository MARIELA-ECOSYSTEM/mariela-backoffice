import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CodigoBadge } from "@/components/common/codigo-badge";
import { AvisoOperacaoPendente } from "@/components/common/aviso-operacao-pendente";
import { useAdquirentes } from "@/hooks/use-adquirentes";
import { vendasApi } from "@/services/api/vendas.api";
import { mensagemDeErro } from "@/services/api/client";
import { formatarMoeda } from "@/utils/format";
import {
  FORMAS_RECEBIMENTO,
  aceitaAdquirente,
  adquirentesParaCartao,
  adquirentesParaPix,
  camposDaForma,
  ehFormaRecebimento,
  exigeAdquirente,
  pendenciaDaEscolha,
  rotuloForma,
  type EscolhaFormaRecebimento,
  type FormaRecebimento,
  type OpcaoAdquirente,
} from "@/utils/forma-pagamento";
import { ROTULO_BANDEIRA, ROTULO_RESPONSAVEL } from "@/utils/tarifas";
import type { OperacaoPendente } from "@/utils/operacao-pendente";
import type { Bandeira } from "@/types/adquirente";
import type { ParcelaVenda, VendaDetalhe } from "@/types/venda";

/** O que o operador confirma. A `idempotencyKey` da operação é anexada pela página. */
export interface DadosRecebimento {
  /** Código recebível (Fase 5.1) — nunca FIADO. */
  forma: FormaRecebimento;
  valor: number;
  observacao?: string;
  /** Só nos cartões. */
  adquirenteId?: string;
  /** Só nos cartões (débito: 1; crédito: as parcelas configuradas na adquirente). */
  parcelas?: number;
  /** Item 4 — só nos cartões. */
  bandeira?: Bandeira;
  /** Item 4 — crédito acima de 3x: o total com acréscimo mostrado na prévia e confirmado. */
  valorCobradoConfirmado?: number;
}

/** Limite de listagem do backend (`GET /adquirentes`, `LIMITE_MAXIMO`). */
const LIMITE_ADQUIRENTES = 100;

/** Item 4 — opção do PIX sem adquirente (isento); nunca vai no payload (o PIX segue sem dquirenteId). */
const PIX_SEM_ADQUIRENTE = "__pix_sem_adquirente__";

const ESCOLHA_VAZIA: EscolhaFormaRecebimento = {
  forma: "",
  adquirenteId: "",
  parcelas: null,
  bandeira: "",
};

/**
 * Recebimento posterior (Etapa 18.29) — valor livre contra o saldo pendente, distribuído pelo backend entre as
 * parcelas — e baixa de UMA parcela (`parcela` informada: o valor é o SALDO da parcela, quitado por inteiro —
 * Correção D2).
 *
 * Fase 5.3 — formas de pagamento fechadas (Fase 5.1):
 * - só as quatro formas recebíveis (DINHEIRO, PIX, CARTAO_DE_DEBITO, CARTAO_DE_CREDITO); FIADO nunca é oferecido aqui;
 * - a forma é sempre escolhida pelo operador (nunca herdada da venda) e vai como código, sem `modalidade`;
 * - só nos cartões: a adquirente (ativa, com tarifa para o cartão) e, no crédito, as parcelas configuradas nela;
 * - se a API recusar, o diálogo continua aberto com tudo o que foi preenchido.
 * - (P1-02) com uma operação incerta, mostra só o aviso: reenviar a mesma operação (mesma chave) ou descartá-la.
 */
export function RecebimentoDialog({
  venda,
  parcela = null,
  open,
  onOpenChange,
  salvando,
  pendente,
  onConfirmar,
  onTentarNovamente,
  onDescartarPendente,
}: {
  venda: VendaDetalhe;
  /** Baixa de uma parcela específica; `null` = recebimento de valor livre. */
  parcela?: ParcelaVenda | null;
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  salvando: boolean;
  /** Operação incerta deste recebimento (ou desta parcela), se houver. */
  pendente: OperacaoPendente<DadosRecebimento> | null;
  onConfirmar: (dados: DadosRecebimento) => void;
  onTentarNovamente: () => void;
  onDescartarPendente: () => void;
}) {
  const [escolha, setEscolha] = useState<EscolhaFormaRecebimento>(ESCOLHA_VAZIA);
  const [valor, setValor] = useState("");
  const [observacao, setObservacao] = useState("");
  const [acrescimoConfirmado, setAcrescimoConfirmado] = useState(false);

  const cartao = ehFormaRecebimento(escolha.forma) && exigeAdquirente(escolha.forma);
  const pix = escolha.forma === "PIX";
  const adquirentes = useAdquirentes(
    { page: 1, limit: LIMITE_ADQUIRENTES },
    { enabled: open && ehFormaRecebimento(escolha.forma) && aceitaAdquirente(escolha.forma) },
  );
  const opcoesAdquirente: OpcaoAdquirente[] =
    cartao && ehFormaRecebimento(escolha.forma)
      ? adquirentesParaCartao(adquirentes.data?.adquirentes ?? [], escolha.forma)
      : pix
        ? adquirentesParaPix(adquirentes.data?.adquirentes ?? []).map((a) => ({
            ...a,
            parcelas: [1],
            bandeiras: {},
          }))
        : [];
  const adquirenteEscolhida = opcoesAdquirente.find((opcao) => opcao.id === escolha.adquirenteId);
  const parcelasEfetivas = escolha.forma === "CARTAO_DE_CREDITO" ? escolha.parcelas : 1;
  const bandeirasDisponiveis: Bandeira[] =
    cartao && adquirenteEscolhida && parcelasEfetivas !== null
      ? (adquirenteEscolhida.bandeiras[parcelasEfetivas] ?? [])
      : [];

  // Item 4 — PIX com uma única adquirente ativa: já vem escolhida, mas o operador pode trocar por "Sem adquirente"
  // (PIX isento, ex.: direto na conta da loja). Depois de uma escolha manual, nada é preenchido sozinho.
  const [pixEscolhaManual, setPixEscolhaManual] = useState(false);
  const unicaAdquirentePix = pix && opcoesAdquirente.length === 1 ? opcoesAdquirente[0]!.id : null;
  useEffect(() => {
    if (unicaAdquirentePix && !escolha.adquirenteId && !pixEscolhaManual) {
      setEscolha((atual) => ({ ...atual, adquirenteId: unicaAdquirentePix }));
    }
  }, [unicaAdquirentePix, escolha.adquirenteId, pixEscolhaManual]);

  useEffect(() => {
    if (!open) return;
    setEscolha(ESCOLHA_VAZIA);
    setPixEscolhaManual(false);
    // Correção D2 — a baixa de parcela cobra o SALDO da parcela (valor original − já recebido).
    setValor(String(parcela ? parcela.saldo : venda.valorPendente).replace(".", ","));
    setObservacao("");
    setAcrescimoConfirmado(false);
  }, [open, parcela, venda.valorPendente]);

  function escolherForma(forma: string) {
    if (!ehFormaRecebimento(forma)) return;
    // Trocar a forma descarta a adquirente/parcelas/bandeira da anterior (débito e crédito usam tarifas diferentes).
    setEscolha({ forma, adquirenteId: "", parcelas: null, bandeira: "" });
    setPixEscolhaManual(false);
    setAcrescimoConfirmado(false);
  }

  function escolherAdquirente(valorEscolhido: string) {
    if (pix) setPixEscolhaManual(true);
    const id = valorEscolhido === PIX_SEM_ADQUIRENTE ? "" : valorEscolhido;
    const opcao = opcoesAdquirente.find((item) => item.id === id);
    // Uma única opção de parcelas (sempre no débito) já vem escolhida.
    setEscolha((atual) => ({
      ...atual,
      adquirenteId: id,
      parcelas: opcao?.parcelas.length === 1 ? opcao.parcelas[0]! : null,
      bandeira: "",
    }));
    setAcrescimoConfirmado(false);
  }

  const numero = parcela ? parcela.saldo : Number(valor.replace(",", "."));
  // Correção D2 — na baixa o valor é o saldo da parcela (nunca acima dele nem do saldo da venda); no recebimento
  // livre, nunca acima do saldo da venda. O backend confere de novo.
  const valorInvalido =
    !Number.isFinite(numero) ||
    numero <= 0 ||
    numero > venda.valorPendente + 0.005 ||
    (parcela !== null && numero > parcela.saldo + 0.005);
  const pendenciaForma = pendenciaDaEscolha(escolha, opcoesAdquirente);

  // Item 4 — prévia OFICIAL do backend (mesmo cálculo da confirmação) assim que a escolha está completa.
  const previaHabilitada =
    open &&
    !pendente &&
    pendenciaForma === null &&
    !valorInvalido &&
    ehFormaRecebimento(escolha.forma) &&
    aceitaAdquirente(escolha.forma) &&
    Boolean(escolha.adquirenteId);
  const payloadPrevia = ehFormaRecebimento(escolha.forma)
    ? {
        forma: escolha.forma,
        valor: Number(numero.toFixed(2)),
        ...camposDaForma({ ...escolha, forma: escolha.forma }),
      }
    : null;
  const previa = useQuery({
    queryKey: ["vendas", "previa-pagamento", payloadPrevia],
    queryFn: () => vendasApi.previaPagamento(payloadPrevia!),
    enabled: previaHabilitada && payloadPrevia !== null,
    retry: false,
    staleTime: 0,
  });
  // Se o total mudar (ex.: tabela alterada → 409 da confirmação → nova prévia), a confirmação anterior deixa de valer.
  const totalDaPrevia = previa.data?.valorCobrado;
  useEffect(() => {
    setAcrescimoConfirmado(false);
  }, [totalDaPrevia]);
  const acrescimo = previaHabilitada ? (previa.data?.acrescimo ?? 0) : 0;
  const exigeConfirmacao = acrescimo > 0;
  const aguardandoPrevia = previaHabilitada && (previa.isPending || previa.isFetching);
  const invalido =
    pendenciaForma !== null ||
    valorInvalido ||
    aguardandoPrevia ||
    // A prévia que falha bloqueia só os cartões (o backend recusaria); o PIX nunca é bloqueado por ela.
    (previaHabilitada && previa.isError && !pix) ||
    (exigeConfirmacao && !acrescimoConfirmado);
  const novoSaldo = Math.max(
    0,
    Number((venda.valorPendente - (Number.isFinite(numero) ? numero : 0)).toFixed(2)),
  );

  function confirmar() {
    if (!ehFormaRecebimento(escolha.forma)) return;
    const forma = escolha.forma;
    const observacaoLimpa = parcela ? "" : observacao.trim();
    onConfirmar({
      forma,
      valor: Number(numero.toFixed(2)),
      ...camposDaForma({ ...escolha, forma }),
      ...(observacaoLimpa ? { observacao: observacaoLimpa } : {}),
      // Item 4 — o total com acréscimo que foi mostrado e confirmado (o backend recalcula e confere).
      ...(exigeConfirmacao && previa.data
        ? { valorCobradoConfirmado: previa.data.valorCobrado }
        : {}),
    });
  }

  const rotuloParcela = parcela ? `parcela ${parcela.numero}/${parcela.total}` : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-3 font-display text-3xl">
            {parcela ? `Receber ${rotuloParcela}` : "Receber pagamento"}
            <CodigoBadge codigo={venda.codigo} />
          </DialogTitle>
          <DialogDescription>
            {parcela
              ? "Escolha como a parcela foi paga. A baixa é registrada no caixa aberto com essa forma de pagamento."
              : "Registre um recebimento parcial ou total contra o saldo pendente desta venda."}
          </DialogDescription>
        </DialogHeader>

        {pendente ? (
          <AvisoOperacaoPendente
            resumo={`Recebimento de ${formatarMoeda(pendente.payload.valor)} em ${rotuloForma(
              pendente.payload.forma,
            )}${parcela ? ` (${rotuloParcela})` : ""}`}
            enviando={salvando}
            onTentarNovamente={onTentarNovamente}
            onDescartar={onDescartarPendente}
          />
        ) : (
          <div className="space-y-4">
            {parcela ? (
              // Correção D2 — a parcela pode ter recebido parte do valor por um recebimento posterior.
              <dl
                aria-label="Parcela"
                className="space-y-1 rounded-lg border border-border/70 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Valor original da parcela</dt>
                  <dd className="tabular-nums">{formatarMoeda(parcela.valor)}</dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Já recebido</dt>
                  <dd className="tabular-nums">{formatarMoeda(parcela.valorRecebido)}</dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <dt className="font-medium text-foreground">Saldo da parcela</dt>
                  <dd className="font-medium tabular-nums">{formatarMoeda(parcela.saldo)}</dd>
                </div>
              </dl>
            ) : null}
            <dl className="space-y-2 rounded-lg bg-secondary/60 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <dt className="text-sm text-muted-foreground">Saldo atual</dt>
                <dd className="text-base tabular-nums">{formatarMoeda(venda.valorPendente)}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <dt className="text-sm text-muted-foreground">Valor a receber</dt>
                <dd className="text-base font-medium tabular-nums text-success">
                  {Number.isFinite(numero) ? `+ ${formatarMoeda(numero)}` : "—"}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <dt className="text-sm font-medium text-foreground">Novo saldo</dt>
                <dd className="text-xl font-semibold tabular-nums text-primary">
                  {formatarMoeda(novoSaldo)}
                </dd>
              </div>
            </dl>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="receb-valor">Valor *</Label>
                <Input
                  id="receb-valor"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={valor}
                  readOnly={Boolean(parcela)}
                  className={parcela ? "bg-muted/40" : undefined}
                  onChange={(evento) => setValor(evento.target.value)}
                />
                {parcela ? (
                  <p className="text-xs text-muted-foreground">
                    Saldo da parcela (a baixa quita o saldo inteiro). Para receber só uma parte, use
                    “Receber pagamento”.
                  </p>
                ) : valorInvalido && valor ? (
                  <p className="text-xs text-destructive">
                    Informe um valor maior que zero e até o saldo pendente.
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="receb-forma">Forma de pagamento *</Label>
                <Select value={escolha.forma} onValueChange={escolherForma}>
                  <SelectTrigger id="receb-forma">
                    <SelectValue placeholder="Selecione como foi pago" />
                  </SelectTrigger>
                  <SelectContent>
                    {FORMAS_RECEBIMENTO.map((item) => (
                      <SelectItem key={item} value={item}>
                        {rotuloForma(item)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {cartao || (pix && opcoesAdquirente.length > 0) ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="receb-adquirente">
                    {pix ? "Adquirente do PIX (opcional)" : "Adquirente *"}
                  </Label>
                  <Select
                    value={
                      pix && !escolha.adquirenteId && pixEscolhaManual
                        ? PIX_SEM_ADQUIRENTE
                        : escolha.adquirenteId
                    }
                    onValueChange={escolherAdquirente}
                  >
                    <SelectTrigger id="receb-adquirente">
                      <SelectValue
                        placeholder={
                          adquirentes.isPending
                            ? "Carregando…"
                            : pix
                              ? "Sem adquirente (isento)"
                              : "Selecione a adquirente"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {pix ? (
                        <SelectItem value={PIX_SEM_ADQUIRENTE}>Sem adquirente (isento)</SelectItem>
                      ) : null}
                      {opcoesAdquirente.map((opcao) => (
                        <SelectItem key={opcao.id} value={opcao.id}>
                          {opcao.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {adquirentes.isError ? (
                    <p className="text-xs text-destructive">
                      Não foi possível carregar as adquirentes. Feche e abra de novo.
                    </p>
                  ) : cartao && !adquirentes.isPending && opcoesAdquirente.length === 0 ? (
                    <p className="text-xs text-destructive">
                      Nenhuma adquirente ativa tem tarifa para{" "}
                      {rotuloForma(escolha.forma).toLowerCase()}. Configure em Adquirentes.
                    </p>
                  ) : null}
                </div>
                {escolha.forma === "CARTAO_DE_CREDITO" ? (
                  <div className="space-y-2">
                    <Label htmlFor="receb-parcelas">Parcelas no cartão *</Label>
                    <Select
                      value={escolha.parcelas === null ? "" : String(escolha.parcelas)}
                      onValueChange={(valorParcelas) => {
                        setEscolha((atual) => ({
                          ...atual,
                          parcelas: Number(valorParcelas),
                          bandeira: "",
                        }));
                        setAcrescimoConfirmado(false);
                      }}
                      disabled={!adquirenteEscolhida}
                    >
                      <SelectTrigger id="receb-parcelas">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {(adquirenteEscolhida?.parcelas ?? []).map((quantidade) => (
                          <SelectItem key={quantidade} value={String(quantidade)}>
                            {quantidade}x{quantidade > 3 ? " (com acréscimo ao cliente)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                {cartao ? (
                  <div className="space-y-2">
                    <Label htmlFor="receb-bandeira">Bandeira *</Label>
                    <Select
                      value={escolha.bandeira ?? ""}
                      onValueChange={(valorBandeira) => {
                        setEscolha((atual) => ({ ...atual, bandeira: valorBandeira as Bandeira }));
                        setAcrescimoConfirmado(false);
                      }}
                      disabled={bandeirasDisponiveis.length === 0}
                    >
                      <SelectTrigger id="receb-bandeira">
                        <SelectValue placeholder="Selecione a bandeira" />
                      </SelectTrigger>
                      <SelectContent>
                        {bandeirasDisponiveis.map((bandeira) => (
                          <SelectItem key={bandeira} value={bandeira}>
                            {ROTULO_BANDEIRA[bandeira]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            ) : null}

            {previaHabilitada ? (
              <div
                aria-live="polite"
                data-testid="previa-pagamento"
                className="space-y-2 rounded-lg border border-border/70 px-4 py-3 text-sm"
              >
                {previa.isError ? (
                  <p role="alert" className="text-destructive">
                    {mensagemDeErro(
                      previa.error,
                      "Não foi possível calcular a tarifa deste pagamento.",
                    )}
                  </p>
                ) : !previa.data ? (
                  <p className="text-muted-foreground">Calculando a tarifa…</p>
                ) : (
                  <>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                      <dt className="text-muted-foreground">Valor original</dt>
                      <dd className="text-right tabular-nums">
                        {formatarMoeda(previa.data.valorOriginal)}
                      </dd>
                      {previa.data.acrescimo > 0 ? (
                        <>
                          <dt className="text-muted-foreground">Acréscimo do parcelamento</dt>
                          <dd className="text-right tabular-nums">
                            + {formatarMoeda(previa.data.acrescimo)}
                          </dd>
                          <dt className="font-medium">Total a cobrar do cliente</dt>
                          <dd className="text-right font-semibold tabular-nums text-primary">
                            {formatarMoeda(previa.data.valorCobrado)}
                          </dd>
                        </>
                      ) : null}
                      {previa.data.tarifa ? (
                        <>
                          <dt className="text-muted-foreground">Tarifa da adquirente</dt>
                          <dd className="text-right tabular-nums">
                            {formatarMoeda(previa.data.tarifa.valorTarifa)}
                          </dd>
                          <dt className="text-muted-foreground">Líquido estimado</dt>
                          <dd className="text-right tabular-nums">
                            {formatarMoeda(previa.data.tarifa.valorLiquido)}
                          </dd>
                        </>
                      ) : null}
                    </dl>
                    {previa.data.responsavel ? (
                      <p className="text-xs text-muted-foreground">
                        {ROTULO_RESPONSAVEL[previa.data.responsavel]}.
                      </p>
                    ) : null}
                    {exigeConfirmacao ? (
                      <label className="flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          id="receb-confirmar-acrescimo"
                          className="mt-1"
                          checked={acrescimoConfirmado}
                          onChange={(evento) => setAcrescimoConfirmado(evento.target.checked)}
                        />
                        <span>
                          O cliente pagou {formatarMoeda(previa.data.valorCobrado)} na maquininha
                          (inclui o acréscimo do parcelamento).
                        </span>
                      </label>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
            {parcela ? null : (
              <div className="space-y-2">
                <Label htmlFor="receb-observacao">Observação</Label>
                <Textarea
                  id="receb-observacao"
                  rows={2}
                  value={observacao}
                  onChange={(evento) => setObservacao(evento.target.value)}
                  placeholder="Opcional"
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {pendente ? "Fechar" : "Voltar"}
          </Button>
          {pendente ? null : (
            <Button
              disabled={invalido || salvando}
              onClick={confirmar}
              title={pendenciaForma ?? undefined}
            >
              {salvando
                ? "Registrando…"
                : ehFormaRecebimento(escolha.forma)
                  ? `Confirmar recebimento em ${rotuloForma(escolha.forma)}`
                  : "Confirmar recebimento"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
