import {
  ArrowDownRight,
  ArrowUpRight,
  Image as ImageIcon,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Produto } from "@/types/produto";
import type { TamanhoVariante, Variante } from "@/types/variante";
import { ImagemComReserva } from "@/components/produtos/fotos/galeria-fotos-produto";
import { fotoDaVariante } from "@/utils/galeria";

export function VarianteCard({
  produto,
  variante,
  onEditar,
  onAdicionarTamanho,
  onEntrada,
  onSaida,
  onExcluir,
  onExcluirTamanho,
}: {
  produto: Produto;
  variante: Variante;
  onEditar: (variante: Variante) => void;
  onAdicionarTamanho: (variante: Variante) => void;
  onEntrada: (variante: Variante) => void;
  onSaida: (variante: Variante) => void;
  onExcluir: (variante: Variante) => void;
  onExcluirTamanho: (variante: Variante, tamanho: TamanhoVariante) => void;
}) {
  const semTamanhos = variante.tamanhos.length === 0;
  // Fase 7 — a miniatura é a foto principal da galeria desta cor.
  const foto = fotoDaVariante(produto, variante);

  return (
    <Card className="transition-shadow duration-200 hover:shadow-raised">
      <CardContent className="flex flex-col gap-5 py-5 lg:flex-row">
        <div className="flex gap-4">
          {foto ? (
            <ImagemComReserva
              src={foto}
              alt={`${produto.nome} — ${variante.cor}`}
              className="h-32 w-24 rounded-sm border border-border object-cover"
            />
          ) : (
            <span
              aria-label="Sem foto"
              className="flex h-32 w-24 items-center justify-center rounded-sm border border-dashed border-border-strong bg-surface text-muted-foreground/60"
            >
              <ImageIcon aria-hidden className="size-6" />
            </span>
          )}
          <div className="min-w-40">
            <p className="font-display text-2xl leading-tight">{variante.cor}</p>
            <p className="font-brand text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">
              {variante.codVariante}
            </p>

            <p className="mt-2 text-sm">
              <span className="tabular-nums font-medium">{variante.quantidadeVariante}</span> peças
              na variante
            </p>
          </div>
        </div>

        <div className="flex-1">
          <p className="text-eyebrow mb-2">Tamanhos</p>
          {semTamanhos ? (
            <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              Nenhum tamanho cadastrado nesta variante.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {variante.tamanhos.map((tamanho) => (
                <Badge
                  key={tamanho.id}
                  variant="outline"
                  className={cn(
                    "pr-1",
                    tamanho.quantidade === 0
                      ? "border-destructive/30 bg-destructive/5 text-destructive"
                      : "border-border bg-secondary",
                  )}
                >
                  {tamanho.tamanho} · {tamanho.quantidade}
                  <button
                    type="button"
                    aria-label={`Excluir tamanho ${tamanho.tamanho}`}
                    className="flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/12 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    onClick={() => onExcluirTamanho(variante, tamanho)}
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onEditar(variante)}>
              <Pencil aria-hidden className="size-3.5" /> Editar variante
            </Button>
            <Button variant="outline" size="sm" onClick={() => onAdicionarTamanho(variante)}>
              <Plus aria-hidden className="size-3.5" /> Adicionar tamanhos
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={semTamanhos}
              onClick={() => onEntrada(variante)}
            >
              <ArrowUpRight aria-hidden className="size-3.5" /> Entrada
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={semTamanhos}
              onClick={() => onSaida(variante)}
            >
              <ArrowDownRight aria-hidden className="size-3.5" /> Saída
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => onExcluir(variante)}
            >
              <Trash2 aria-hidden className="size-3.5" /> Excluir
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
