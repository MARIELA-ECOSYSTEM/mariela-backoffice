import { useMemo, useState } from "react";
import { Info, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SeletorComCriacao } from "@/components/common/seletor-com-criacao";
import { lerValor, textoDeValor } from "@/utils/valor-digitado";
import { useDefinirItemAquisicao, useUltimoCusto } from "@/hooks/use-aquisicoes";
import { mensagemDeErro } from "@/services/api/client";
import { ApiError } from "@/types/api";
import type { Aquisicao, ItemAquisicao, ModoPreco } from "@/types/aquisicao";
import { formatarData, formatarMoeda } from "@/utils/format";
import { ErroFormacaoPreco, formarPreco } from "@/utils/formacao-preco";

interface LinhaCombinacao {
  chave: number;
  cor: string;
  tamanho: string;
  quantidade: string;
}

let sequenciaLinha = 0;
const novaLinha = (cor = "", tamanho = "", quantidade = ""): LinhaCombinacao => ({
  chave: ++sequenciaLinha,
  cor,
  tamanho,
  quantidade,
});

/** Produto mínimo para o editor: o item existente ou o produto recém-escolhido/cadastrado. */
export interface ProdutoDoItem {
  id: string;
  codProduto: string;
  nome: string;
  categoria: string;
}

/**
 * Aquisições (spec v3, seções 9.4–9.6) — item da aquisição: custo unitário, os DOIS caminhos de preço (percentual sobre
 * o custo OU preço final; o campo âncora prevalece e o outro é derivado) com prévia local pela MESMA função do backend,
 * o último custo do modelo (A-4, só informativo) e a grade de combinações cor × tamanho com as quantidades-alvo.
 * Numa aquisição confirmada, salvar ajusta o estoque pela diferença; reduzir abaixo do que já saiu → 409 com o mínimo.
 */
export function ItemAquisicaoDialog({
  aquisicao,
  produto,
  item,
  aberto,
  onOpenChange,
}: {
  aquisicao: Aquisicao;
  produto: ProdutoDoItem;
  item: ItemAquisicao | null;
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
}) {
  const definir = useDefinirItemAquisicao(aquisicao.id);
  const ultimo = useUltimoCusto(produto.nome, produto.categoria, aquisicao.id);
  const [custo, setCusto] = useState(textoDeValor(item?.custoUnitario));
  const [modo, setModo] = useState<ModoPreco>(item?.modoPreco ?? "percentual");
  const [percentual, setPercentual] = useState(
    textoDeValor(item?.percentualAcrescimo ?? (item ? null : 100)),
  );
  const [preco, setPreco] = useState(textoDeValor(item?.precoSugerido));
  const [linhas, setLinhas] = useState<LinhaCombinacao[]>(() =>
    item?.combinacoes.length
      ? item.combinacoes.map((c) => novaLinha(c.cor, c.tamanho, String(c.quantidade)))
      : [novaLinha()],
  );
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const produtoExcluido = item?.produtoExiste === false;

  const quantidadeTotal = linhas.reduce((t, l) => t + (Number.parseInt(l.quantidade, 10) || 0), 0);

  const previa = useMemo(() => {
    const custoN = lerValor(custo);
    if (custoN === null) return { erro: null, resultado: null };
    try {
      const resultado = formarPreco({
        custoUnitario: custoN,
        modoPreco: modo,
        percentualAcrescimo: modo === "percentual" ? lerValor(percentual) : null,
        precoSugerido: modo === "preco" ? lerValor(preco) : null,
        quantidade: quantidadeTotal,
      });
      return { erro: null, resultado };
    } catch (erro) {
      return {
        erro: erro instanceof ErroFormacaoPreco ? erro.message : "Valores inválidos.",
        resultado: null,
      };
    }
  }, [custo, modo, percentual, preco, quantidadeTotal]);

  function alterarLinha(chave: number, parcial: Partial<LinhaCombinacao>) {
    setLinhas((atual) => atual.map((l) => (l.chave === chave ? { ...l, ...parcial } : l)));
  }

  async function salvar() {
    setErroGeral(null);
    if (!previa.resultado) {
      setErroGeral(previa.erro ?? "Informe o custo unitário.");
      return;
    }
    const combinacoes = linhas
      .filter((l) => l.cor || l.tamanho || l.quantidade)
      .map((l) => ({
        cor: l.cor,
        tamanho: l.tamanho,
        quantidade: Number.parseInt(l.quantidade, 10),
      }));
    if (
      combinacoes.some(
        (c) => !c.cor || !c.tamanho || !Number.isInteger(c.quantidade) || c.quantidade < 1,
      )
    ) {
      setErroGeral(
        "Cada linha precisa de cor, tamanho e quantidade (inteiro ≥ 1). Para zerar uma combinação, remova a linha.",
      );
      return;
    }
    try {
      await definir.mutateAsync({
        produtoId: produto.id,
        payload: {
          custoUnitario: previa.resultado.custoUnitario,
          modoPreco: modo,
          ...(modo === "percentual"
            ? { percentualAcrescimo: lerValor(percentual) }
            : { precoSugerido: lerValor(preco) }),
          quantidadeTotal: combinacoes.reduce((t, c) => t + c.quantidade, 0),
          combinacoes,
          versao: aquisicao.versao,
        },
      });
      toast.success(
        aquisicao.situacao === "confirmada"
          ? "Item atualizado; o estoque foi ajustado pela diferença."
          : "Item salvo no rascunho.",
      );
      onOpenChange(false);
    } catch (erro) {
      if (
        erro instanceof ApiError &&
        erro.detalhes?.["motivo"] === "QUANTIDADE_ABAIXO_DO_MOVIMENTADO"
      ) {
        const d = erro.detalhes;
        setErroGeral(
          `${String(d["cor"])} / ${String(d["tamanho"])}: a quantidade mínima é ${String(d["minimo"])} (unidades que já saíram do estoque).`,
        );
        return;
      }
      if (erro instanceof ApiError && erro.detalhes?.["motivo"] === "AQUISICAO_ALTERADA") {
        setErroGeral(
          "A aquisição foi alterada em outra tela. Os dados foram recarregados; confira e salve de novo.",
        );
        return;
      }
      setErroGeral(mensagemDeErro(erro, "Não foi possível salvar o item."));
    }
  }

  const r = previa.resultado;
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {produto.codProduto} — {produto.nome}
          </DialogTitle>
          <DialogDescription>
            {aquisicao.situacao === "confirmada"
              ? "Aquisição confirmada: as quantidades informadas são o novo total; o estoque é ajustado pela diferença."
              : "Rascunho: nada entra no estoque até a confirmação."}
          </DialogDescription>
        </DialogHeader>

        {ultimo.data ? (
          <div
            className="flex items-start gap-2 rounded-md border border-border bg-surface/60 p-3 text-sm"
            role="note"
          >
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              Última compra deste modelo: custo{" "}
              <strong>{formatarMoeda(ultimo.data.custoUnitario)}</strong>, preço sugerido{" "}
              {formatarMoeda(ultimo.data.precoSugerido)} — {ultimo.data.codAquisicao},{" "}
              {formatarData(ultimo.data.data)}, {ultimo.data.local} ({ultimo.data.cidade}/
              {ultimo.data.uf}). Só referência: nada é aplicado automaticamente.
            </span>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="item-custo">Custo unitário (R$)</Label>
            <Input
              id="item-custo"
              inputMode="decimal"
              placeholder="0,00"
              value={custo}
              onChange={(e) => setCusto(e.target.value)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Formação do preço</Label>
            <RadioGroup
              value={modo}
              onValueChange={(v) => setModo(v as ModoPreco)}
              className="flex flex-wrap gap-4"
            >
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="percentual" /> Percentual sobre o custo
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="preco" /> Preço final desejado
              </label>
            </RadioGroup>
            {modo === "percentual" ? (
              <Input
                aria-label="Percentual de acréscimo"
                inputMode="decimal"
                placeholder="100"
                value={percentual}
                onChange={(e) => setPercentual(e.target.value)}
              />
            ) : (
              <Input
                aria-label="Preço final"
                inputMode="decimal"
                placeholder="0,00"
                value={preco}
                onChange={(e) => setPreco(e.target.value)}
              />
            )}
          </div>
        </div>

        <div
          className="grid gap-2 rounded-md border border-border p-3 text-sm sm:grid-cols-4"
          aria-live="polite"
        >
          {r ? (
            <>
              <span>
                Preço sugerido{" "}
                <strong className="tabular-nums">{formatarMoeda(r.precoSugerido)}</strong>
              </span>
              <span>
                Acréscimo{" "}
                {r.percentualAcrescimo === null
                  ? "—"
                  : `${String(r.percentualAcrescimo).replace(".", ",")}%`}
              </span>
              <span>Custo total {formatarMoeda(r.custoTotal)}</span>
              <span>Receita potencial {formatarMoeda(r.receitaPotencial)}</span>
            </>
          ) : (
            <span className="text-muted-foreground sm:col-span-4">
              {previa.erro ?? "Informe o custo e o preço para ver a prévia."}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Cores e tamanhos</Label>
            <span className="text-sm text-muted-foreground">Total: {quantidadeTotal} peça(s)</span>
          </div>
          {produtoExcluido ? (
            <p className="text-sm text-muted-foreground">
              O produto foi excluído: as quantidades ficam só para consulta.
            </p>
          ) : null}
          {linhas.map((linha, indice) => (
            <div
              key={linha.chave}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto] items-center gap-2"
            >
              <SeletorComCriacao
                id={`cor-${linha.chave}`}
                lista="cores"
                valor={linha.cor}
                onChange={(cor) => alterarLinha(linha.chave, { cor })}
                ariaLabel={`Cor da linha ${indice + 1}`}
                desabilitado={produtoExcluido}
              />
              <SeletorComCriacao
                id={`tam-${linha.chave}`}
                lista="tamanhos"
                valor={linha.tamanho}
                onChange={(tamanho) => alterarLinha(linha.chave, { tamanho })}
                ariaLabel={`Tamanho da linha ${indice + 1}`}
                desabilitado={produtoExcluido}
              />
              <Input
                aria-label={`Quantidade da linha ${indice + 1}`}
                inputMode="numeric"
                value={linha.quantidade}
                disabled={produtoExcluido}
                onChange={(e) =>
                  alterarLinha(linha.chave, { quantidade: e.target.value.replace(/\D/g, "") })
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover linha ${indice + 1}`}
                disabled={produtoExcluido || linhas.length === 1}
                onClick={() => setLinhas((atual) => atual.filter((l) => l.chave !== linha.chave))}
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          ))}
          {produtoExcluido ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLinhas((atual) => [...atual, novaLinha()])}
            >
              <Plus aria-hidden className="size-4" /> Adicionar combinação
            </Button>
          )}
        </div>

        {erroGeral ? (
          <p className="text-sm text-destructive" role="alert">
            {erroGeral}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={definir.isPending}
          >
            Cancelar
          </Button>
          <Button onClick={() => void salvar()} disabled={definir.isPending}>
            {definir.isPending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
            Salvar item
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
