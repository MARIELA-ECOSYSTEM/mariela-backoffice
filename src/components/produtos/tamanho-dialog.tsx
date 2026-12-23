import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { EscolhaCustoAbertura } from "@/components/produtos/escolha-custo-abertura";
import {
  CUSTO_ABERTURA_PADRAO,
  custoAberturaDoEstado,
  pedeCustoAbertura,
} from "@/utils/custo-abertura";
import type { CustoAbertura, Produto } from "@/types/produto";
import { useConfiguracoes } from "@/hooks/use-configuracoes";
import { useAdicionarTamanhos } from "@/hooks/use-variantes";
import { tamanhoSchema } from "@/schemas/produto.schema";
import { mensagemDeErro } from "@/services/api/client";
import { ApiError } from "@/types/api";
import { conflitoTamanhoUnico, tamanhosDaVariante } from "@/utils/tamanho";
import type { Variante } from "@/types/variante";

interface LinhaTamanho {
  selecionado: boolean;
  quantidade: string;
}

/**
 * Fase 8.6 (A-03) — adiciona VÁRIOS tamanhos da variante numa operação atômica (`POST …/tamanhos/lote`): todos
 * entram, ou nenhum. Cada tamanho disponível (cadastrado nas configurações e ainda não usado na variante) é uma linha
 * com seleção e quantidade inicial. A regra do tamanho único "U" é conferida sobre a seleção inteira antes do envio
 * (mesma regra do backend); um erro de campo do backend (`tamanhos.<i>.…`) aparece na linha correspondente.
 */
export function TamanhoDialog({
  produtoId,
  produto,
  variante,
  open,
  onOpenChange,
}: {
  produtoId: string;
  /** Aquisições — decide o aviso de produto de aquisição e a escolha do custo da abertura (1ª entrada). */
  produto?: Pick<Produto, "aquisicaoId" | "custo" | "precoVenda">;
  variante: Variante | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: configuracoes } = useConfiguracoes();
  const adicionar = useAdicionarTamanhos(produtoId);

  const disponiveis = useMemo(
    () =>
      (configuracoes?.tamanhos ?? []).filter(
        (tamanho) => !(variante?.tamanhos ?? []).some((t) => t.tamanho === tamanho),
      ),
    [configuracoes?.tamanhos, variante?.tamanhos],
  );
  const [linhas, setLinhas] = useState<Record<string, LinhaTamanho>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [custo, setCusto] = useState(CUSTO_ABERTURA_PADRAO);
  const deAquisicao = Boolean(produto?.aquisicaoId);
  const exigeCusto = pedeCustoAbertura(produto);

  useEffect(() => {
    if (!open) return;
    setLinhas({});
    setErros({});
    setErroGeral(null);
    setCusto(CUSTO_ABERTURA_PADRAO);
  }, [open]);

  const linha = (tamanho: string): LinhaTamanho =>
    linhas[tamanho] ?? { selecionado: false, quantidade: "0" };
  const atualizar = (tamanho: string, parcial: Partial<LinhaTamanho>) =>
    setLinhas((atual) => ({ ...atual, [tamanho]: { ...linha(tamanho), ...parcial } }));
  const selecionados = disponiveis.filter((tamanho) => linha(tamanho).selecionado);

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!variante) return;
    setErroGeral(null);
    const novosErros: Record<string, string> = {};
    if (selecionados.length === 0) {
      setErroGeral("Selecione ao menos um tamanho.");
      return;
    }
    const existentes = tamanhosDaVariante(variante);
    const aceitos: string[] = [];
    const validos: { tamanho: string; quantidade: number }[] = [];
    for (const tamanho of selecionados) {
      // Mesmo schema (e mesmas mensagens) do formulário de um tamanho.
      const validado = tamanhoSchema.safeParse({ tamanho, quantidade: linha(tamanho).quantidade });
      if (!validado.success) {
        novosErros[tamanho] = validado.error.issues[0]?.message ?? "Quantidade inválida.";
        continue;
      }
      validos.push(validado.data);
      const conflito = conflitoTamanhoUnico([...existentes, ...aceitos], tamanho);
      if (conflito) novosErros[tamanho] = conflito;
      else aceitos.push(tamanho);
    }
    setErros(novosErros);
    if (Object.keys(novosErros).length > 0) return;

    const tamanhos = validos;
    const somaInicial = tamanhos.reduce((total, t) => total + t.quantidade, 0);
    let custoAbertura: CustoAbertura | undefined;
    if (exigeCusto && somaInicial > 0) {
      const escolha = custoAberturaDoEstado(custo);
      if (typeof escolha === "string") {
        setErroGeral(escolha);
        return;
      }
      custoAbertura = escolha;
    }
    try {
      await adicionar.mutateAsync({
        varianteId: variante.id,
        payload: { tamanhos, ...(custoAbertura ? { custoAbertura } : {}) },
      });
      toast.success(
        tamanhos.length === 1
          ? "Tamanho adicionado com sucesso."
          : `${tamanhos.length} tamanhos adicionados com sucesso.`,
      );
      onOpenChange(false);
    } catch (error) {
      // Erros por item (`tamanhos.<i>.tamanho|quantidade`) vão para a linha do tamanho correspondente.
      if (error instanceof ApiError) {
        const porLinha: Record<string, string> = {};
        for (const campo of error.errors) {
          const indice = /^tamanhos\.(\d+)\./.exec(campo.field)?.[1];
          const tamanho = indice === undefined ? undefined : tamanhos[Number(indice)]?.tamanho;
          if (tamanho) porLinha[tamanho] = campo.message;
        }
        setErros(porLinha);
      }
      toast.error(mensagemDeErro(error, "Não foi possível adicionar os tamanhos."));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Adicionar tamanhos</DialogTitle>
          <DialogDescription>
            Variante {variante?.cor ?? "—"}. Marque os tamanhos e a quantidade inicial de cada um
            (pode ser zero). Use <strong>U</strong> para produtos de tamanho único.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(evento) => void enviar(evento)} className="space-y-4" noValidate>
          {disponiveis.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todos os tamanhos cadastrados nas configurações já estão nesta variante.
            </p>
          ) : (
            <ul className="space-y-2" aria-label="Tamanhos disponíveis">
              {disponiveis.map((tamanho) => {
                const atual = linha(tamanho);
                return (
                  <li
                    key={tamanho}
                    data-tamanho={tamanho}
                    className="rounded-lg border border-border/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-3">
                      <Checkbox
                        id={`tamanho-${tamanho}`}
                        aria-label={`Incluir o tamanho ${tamanho}`}
                        checked={atual.selecionado}
                        onCheckedChange={(valor) =>
                          atualizar(tamanho, { selecionado: valor === true })
                        }
                      />
                      <label htmlFor={`tamanho-${tamanho}`} className="w-12 text-sm font-semibold">
                        {tamanho}
                      </label>
                      <Input
                        aria-label={`Quantidade inicial do tamanho ${tamanho}`}
                        type="number"
                        min="0"
                        step="1"
                        className="h-9 w-28"
                        disabled={!atual.selecionado}
                        value={atual.quantidade}
                        onChange={(e) => atualizar(tamanho, { quantidade: e.target.value })}
                      />
                    </div>
                    {erros[tamanho] ? (
                      <p role="alert" className="mt-1 text-xs text-destructive">
                        {erros[tamanho]}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {deAquisicao ? (
            <p className="text-xs text-muted-foreground">
              Este produto pertence a uma aquisição: cadastre os tamanhos com quantidade 0 — as
              peças entram pela aquisição.
            </p>
          ) : null}
          {exigeCusto ? (
            <EscolhaCustoAbertura
              precoVenda={produto?.precoVenda ?? 0}
              estado={custo}
              onChange={setCusto}
            />
          ) : null}
          {erroGeral ? (
            <p role="alert" className="text-sm text-destructive">
              {erroGeral}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={adicionar.isPending || disponiveis.length === 0}>
              {adicionar.isPending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
              {selecionados.length > 1 ? `Adicionar ${selecionados.length} tamanhos` : "Adicionar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
