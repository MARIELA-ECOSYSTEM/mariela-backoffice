import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { Copy, Eraser } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AcoesFormulario,
  AlternadorCampo,
  CorpoFormulario,
  SecaoFormulario,
} from "@/components/common/form-layout";
import { Field } from "@/components/common/field";
import { aplicarErrosDeCampo } from "@/lib/erros-formulario";
import type { ModalidadeTarifa, TipoTarifaPix } from "@/types/adquirente";
import {
  LINHAS_GRADE,
  PARCELAS_CREDITO,
  PARCELAS_MAXIMAS_SEM_REPASSE,
  ROTULO_TIPO_PIX,
  TIPOS_TARIFA_PIX,
  chaveCelula,
  copiarLinha,
  erroDaCelula,
  limparLinha,
  percentualEfetivo,
  rotuloLinha,
  type CelulasTarifa,
  type LinhaGrade,
} from "@/utils/tarifas";

const textoMonetario = /^\d+([.,]\d{1,2})?$/;

/**
 * Item 4 — espelha as regras de `AdquirentesService` (mariela-backend): cartões por modalidade × bandeira × parcelas
 * (débito só 1x; crédito 1x–12x; percentual 0–100 com até 2 casas; uma tarifa padrão por modalidade/parcelas); PIX com
 * exatamente um tipo (isento, percentual 0–100 ou valor fixo ≥ 0). O backend continua sendo a autoridade.
 */
const adquirenteSchema = z
  .object({
    nome: z.string().trim().min(1, "Nome é obrigatório.").max(120, "Máximo de 120 caracteres."),
    ativo: z.boolean(),
    observacao: z.string().trim().max(400, "Máximo de 400 caracteres."),
    celulas: z.record(z.string(), z.string()),
    pix: z.object({
      tipo: z.enum(["ISENTO", "PERCENTUAL", "FIXO"]),
      percentual: z.string(),
      valorFixo: z.string(),
    }),
  })
  .superRefine((valores, ctx) => {
    for (const [chave, texto] of Object.entries(valores.celulas)) {
      const erro = erroDaCelula(texto);
      if (erro)
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["celulas", chave], message: erro });
    }
    const { tipo, percentual, valorFixo } = valores.pix;
    if (tipo === "PERCENTUAL") {
      const texto = percentual.trim();
      if (!textoMonetario.test(texto) || Number(texto.replace(",", ".")) > 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pix", "percentual"],
          message: "Informe um percentual de 0 a 100, com até 2 casas.",
        });
      }
    }
    if (tipo === "FIXO" && !textoMonetario.test(valorFixo.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pix", "valorFixo"],
        message: "Informe um valor de R$ 0,00 ou mais, com até 2 casas.",
      });
    }
  });

export type AdquirenteFormValues = z.infer<typeof adquirenteSchema>;

/** Campos cujo nome no backend (`ApiFieldError.field`) corresponde exatamente ao campo do formulário. */
const CAMPOS_MAPEAVEIS = ["nome", "observacao"] as const;

function GradeTarifas({
  modalidade,
  celulas,
  erros,
  onAlterar,
  onCopiarPadrao,
  onLimpar,
}: {
  modalidade: ModalidadeTarifa;
  celulas: CelulasTarifa;
  erros: Record<string, { message?: string } | undefined> | undefined;
  onAlterar: (chave: string, valor: string) => void;
  onCopiarPadrao: (linha: LinhaGrade) => void;
  onLimpar: (linha: LinhaGrade) => void;
}) {
  const parcelas = modalidade === "debito" ? [1] : PARCELAS_CREDITO;
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table
        className="w-full border-collapse text-sm"
        aria-label={`Tarifas de ${modalidade === "debito" ? "débito" : "crédito"}`}
      >
        <thead>
          <tr className="bg-surface/70">
            <th className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-brand text-[0.6rem] uppercase tracking-[0.14em] text-muted-foreground">
              Bandeira
            </th>
            {parcelas.map((n) => (
              <th
                key={n}
                className={`px-1 py-2 text-center font-brand text-[0.6rem] uppercase tracking-[0.14em] ${
                  modalidade === "credito" && n > PARCELAS_MAXIMAS_SEM_REPASSE
                    ? "text-primary"
                    : "text-muted-foreground"
                }`}
              >
                {n}x
              </th>
            ))}
            <th className="px-2 py-2">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {LINHAS_GRADE.map((linha) => (
            <tr
              key={linha}
              className={
                linha === "PADRAO"
                  ? "border-b-2 border-border bg-primary-soft/30"
                  : "border-t border-border"
              }
            >
              <th
                scope="row"
                className="sticky left-0 z-10 whitespace-nowrap bg-card px-3 py-1.5 text-left text-xs font-medium"
              >
                {rotuloLinha(linha)}
              </th>
              {parcelas.map((n) => {
                const chave = chaveCelula(modalidade, linha, n);
                const efetivo = percentualEfetivo(celulas, modalidade, linha, n);
                const erro = erros?.[chave]?.message;
                return (
                  <td key={n} className="px-1 py-1">
                    <Input
                      id={`tarifa-${chave}`}
                      aria-label={`${rotuloLinha(linha)} ${modalidade === "debito" ? "débito" : "crédito"} ${n}x (%)`}
                      aria-invalid={erro ? true : undefined}
                      title={
                        erro ??
                        (efetivo?.herdado
                          ? `Herda a tarifa padrão: ${String(efetivo.percentual).replace(".", ",")}%`
                          : undefined)
                      }
                      inputMode="decimal"
                      className={`h-8 w-16 px-1.5 text-center text-xs tabular-nums ${erro ? "border-destructive" : ""}`}
                      placeholder={
                        efetivo?.herdado ? String(efetivo.percentual).replace(".", ",") : "—"
                      }
                      value={celulas[chave] ?? ""}
                      onChange={(evento) => onAlterar(chave, evento.target.value)}
                    />
                  </td>
                );
              })}
              <td className="whitespace-nowrap px-2 py-1">
                {linha === "PADRAO" ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`Copiar a tarifa padrão para ${rotuloLinha(linha)}`}
                    title="Copiar a tarifa padrão para esta bandeira"
                    onClick={() => onCopiarPadrao(linha)}
                  >
                    <Copy aria-hidden className="size-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label={`Limpar ${rotuloLinha(linha)}`}
                  title="Limpar a linha"
                  onClick={() => onLimpar(linha)}
                >
                  <Eraser aria-hidden className="size-3.5" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdquirenteDialog({
  open,
  onOpenChange,
  edicao,
  valoresIniciais,
  salvando,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edicao: boolean;
  valoresIniciais: AdquirenteFormValues;
  salvando: boolean;

  onSubmit: (valores: AdquirenteFormValues) => Promise<void>;
}) {
  const form = useForm<AdquirenteFormValues>({
    resolver: zodResolver(adquirenteSchema),
    defaultValues: valoresIniciais,
  });
  const errors = form.formState.errors;
  const [aba, setAba] = useState<ModalidadeTarifa>("credito");
  // Guarda síncrona via ref: `salvando` só reflete a submissão em andamento após o próximo render (Etapa 20.17).
  const enviandoRef = useRef(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      form.reset(valoresIniciais);
      setErroGeral(null);
    }
  }, [open, valoresIniciais, form]);

  const celulas = form.watch("celulas");
  const pix = form.watch("pix");

  function alterarCelulas(novas: CelulasTarifa) {
    form.setValue("celulas", novas, { shouldDirty: true });
    if (form.formState.isSubmitted) void form.trigger("celulas");
  }

  async function enviar(valores: AdquirenteFormValues) {
    if (enviandoRef.current) return;

    enviandoRef.current = true;
    setErroGeral(null);
    try {
      await onSubmit(valores);
    } catch (error) {
      aplicarErrosDeCampo(error, form, CAMPOS_MAPEAVEIS);
      // Erros da tabela/PIX vindos do backend (ex.: combinação repetida) aparecem junto da grade.
      const campos = (error as { errors?: { field?: string; message?: string }[] })?.errors ?? [];
      const daTabela = campos.find(
        (item) => item.field === "tabelaTarifas" || item.field === "pix",
      );
      if (daTabela?.message) setErroGeral(daTabela.message);
    } finally {
      enviandoRef.current = false;
    }
  }

  const errosCelulas = errors.celulas as
    Record<string, { message?: string } | undefined> | undefined;
  const qtdErros = errosCelulas ? Object.values(errosCelulas).filter(Boolean).length : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar adquirente" : "Nova adquirente"}</DialogTitle>
          <DialogDescription>
            Adquirente (ex.: Cielo, Stone, Rede), as tarifas de cartão por bandeira e parcelas e a
            tarifa PIX.
          </DialogDescription>
        </DialogHeader>

        <CorpoFormulario id="adquirente-form" onSubmit={form.handleSubmit(enviar)}>
          <SecaoFormulario titulo="Dados da adquirente">
            <Field id="nome" label="Nome" obrigatorio erro={errors.nome?.message}>
              <Input id="nome" placeholder="Cielo" {...form.register("nome")} />
            </Field>

            <Field id="observacao" label="Observação" erro={errors.observacao?.message}>
              <Textarea
                id="observacao"
                rows={2}
                placeholder="Opcional"
                {...form.register("observacao")}
              />
            </Field>

            <AlternadorCampo
              id="ativo"
              titulo="Adquirente ativa"
              descricao="Adquirentes inativas não ficam disponíveis no recebimento de vendas."
              checked={form.watch("ativo")}
              onChange={(valor) => form.setValue("ativo", valor)}
            />
          </SecaoFormulario>

          <div className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
            <div className="min-w-0">
              <Label>Tarifas de cartão (%)</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                A linha <strong>Padrão</strong> vale para toda bandeira sem tarifa própria (o valor
                herdado aparece apagado na célula). Célula vazia sem padrão = a combinação não é
                aceita. Crédito de 1x a 3x: a loja absorve a tarifa; de{" "}
                {PARCELAS_MAXIMAS_SEM_REPASSE + 1}x a 12x (colunas destacadas) o cliente paga o
                acréscimo que cobre a tarifa.
              </p>
            </div>
            <Tabs value={aba} onValueChange={(valor) => setAba(valor as ModalidadeTarifa)}>
              <TabsList>
                <TabsTrigger value="debito">Débito</TabsTrigger>
                <TabsTrigger value="credito">Crédito</TabsTrigger>
              </TabsList>
              {(["debito", "credito"] as const).map((modalidade) => (
                <TabsContent key={modalidade} value={modalidade} className="pt-3">
                  <GradeTarifas
                    modalidade={modalidade}
                    celulas={celulas}
                    erros={errosCelulas}
                    onAlterar={(chave, valor) => alterarCelulas({ ...celulas, [chave]: valor })}
                    onCopiarPadrao={(linha) =>
                      alterarCelulas(copiarLinha(celulas, modalidade, "PADRAO", linha))
                    }
                    onLimpar={(linha) => alterarCelulas(limparLinha(celulas, modalidade, linha))}
                  />
                </TabsContent>
              ))}
            </Tabs>
            {qtdErros > 0 ? (
              <p role="alert" className="text-xs text-destructive">
                {qtdErros === 1
                  ? "Uma célula tem valor inválido"
                  : `${qtdErros} células têm valor inválido`}{" "}
                (0 a 100%, até 2 casas). Passe o mouse sobre a célula destacada para ver o motivo.
              </p>
            ) : null}
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
            <div>
              <Label>Tarifa PIX</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Uma única forma de cobrança. O valor fixo é cobrado uma vez por transação. A tarifa
                PIX é sempre absorvida pela loja.
              </p>
            </div>
            <RadioGroup
              value={pix.tipo}
              onValueChange={(valor) => {
                // Trocar o tipo descarta o valor do outro: nunca sobra resíduo de outra modalidade.
                form.setValue(
                  "pix",
                  { tipo: valor as TipoTarifaPix, percentual: "", valorFixo: "" },
                  { shouldDirty: true },
                );
              }}
              className="flex flex-wrap gap-4"
              aria-label="Tipo de tarifa PIX"
            >
              {TIPOS_TARIFA_PIX.map((tipo) => (
                <div key={tipo} className="flex items-center gap-2">
                  <RadioGroupItem id={`pix-${tipo}`} value={tipo} />
                  <Label htmlFor={`pix-${tipo}`} className="font-normal">
                    {ROTULO_TIPO_PIX[tipo]}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            {pix.tipo === "PERCENTUAL" ? (
              <Field
                id="pix-percentual"
                label="Percentual (%)"
                obrigatorio
                erro={errors.pix?.percentual?.message}
              >
                <Input
                  id="pix-percentual"
                  inputMode="decimal"
                  placeholder="0,99"
                  className="max-w-40"
                  {...form.register("pix.percentual")}
                />
              </Field>
            ) : null}
            {pix.tipo === "FIXO" ? (
              <Field
                id="pix-valorFixo"
                label="Valor fixo por transação (R$)"
                obrigatorio
                erro={errors.pix?.valorFixo?.message}
              >
                <Input
                  id="pix-valorFixo"
                  inputMode="decimal"
                  placeholder="0,50"
                  className="max-w-40"
                  {...form.register("pix.valorFixo")}
                />
              </Field>
            ) : null}
          </div>

          {erroGeral ? (
            <p role="alert" className="text-sm text-destructive">
              {erroGeral}
            </p>
          ) : null}
        </CorpoFormulario>

        <DialogFooter>
          <AcoesFormulario
            formId="adquirente-form"
            salvando={salvando}
            onCancelar={() => onOpenChange(false)}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
