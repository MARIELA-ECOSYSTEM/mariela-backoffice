import { useEffect, useState } from "react";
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
import { formatarMoeda } from "@/utils/format";
import {
  FORMAS_RECEBIMENTO,
  adquirentesParaCartao,
  camposDaForma,
  ehFormaRecebimento,
  exigeAdquirente,
  pendenciaDaEscolha,
  rotuloForma,
  type EscolhaFormaRecebimento,
  type FormaRecebimento,
} from "@/utils/forma-pagamento";
import type { OperacaoPendente } from "@/utils/operacao-pendente";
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
}

/** Limite de listagem do backend (`GET /adquirentes`, `LIMITE_MAXIMO`). */
const LIMITE_ADQUIRENTES = 100;

const ESCOLHA_VAZIA: EscolhaFormaRecebimento = { forma: "", adquirenteId: "", parcelas: null };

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

  const cartao = ehFormaRecebimento(escolha.forma) && exigeAdquirente(escolha.forma);
  const adquirentes = useAdquirentes(
    { page: 1, limit: LIMITE_ADQUIRENTES },
    { enabled: open && cartao },
  );
  const opcoesAdquirente =
    cartao && ehFormaRecebimento(escolha.forma)
      ? adquirentesParaCartao(adquirentes.data?.adquirentes ?? [], escolha.forma)
      : [];
  const adquirenteEscolhida = opcoesAdquirente.find((opcao) => opcao.id === escolha.adquirenteId);

  useEffect(() => {
    if (!open) return;
    setEscolha(ESCOLHA_VAZIA);
    // Correção D2 — a baixa de parcela cobra o SALDO da parcela (valor original − já recebido).
    setValor(String(parcela ? parcela.saldo : venda.valorPendente).replace(".", ","));
    setObservacao("");
  }, [open, parcela, venda.valorPendente]);

  function escolherForma(forma: string) {
    if (!ehFormaRecebimento(forma)) return;
    // Trocar a forma descarta a adquirente/parcelas da anterior (débito e crédito usam tarifas diferentes).
    setEscolha({ forma, adquirenteId: "", parcelas: null });
  }

  function escolherAdquirente(id: string) {
    const opcao = opcoesAdquirente.find((item) => item.id === id);
    // Uma única opção de parcelas (sempre no débito) já vem escolhida.
    setEscolha((atual) => ({
      ...atual,
      adquirenteId: id,
      parcelas: opcao?.parcelas.length === 1 ? opcao.parcelas[0]! : null,
    }));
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
  const invalido = pendenciaForma !== null || valorInvalido;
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

            {cartao ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="receb-adquirente">Adquirente *</Label>
                  <Select value={escolha.adquirenteId} onValueChange={escolherAdquirente}>
                    <SelectTrigger id="receb-adquirente">
                      <SelectValue
                        placeholder={
                          adquirentes.isPending ? "Carregando…" : "Selecione a adquirente"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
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
                  ) : !adquirentes.isPending && opcoesAdquirente.length === 0 ? (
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
                      onValueChange={(valorParcelas) =>
                        setEscolha((atual) => ({ ...atual, parcelas: Number(valorParcelas) }))
                      }
                      disabled={!adquirenteEscolhida}
                    >
                      <SelectTrigger id="receb-parcelas">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {(adquirenteEscolhida?.parcelas ?? []).map((quantidade) => (
                          <SelectItem key={quantidade} value={String(quantidade)}>
                            {quantidade}x
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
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
