import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Image as ImageIcon, Images, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ImagemComReserva } from "@/components/produtos/fotos/galeria-fotos-produto";
import { galeriaEfetiva } from "@/utils/galeria";
import { PlayerVideo } from "@/components/produtos/video/player-video";
import type { Produto } from "@/types/produto";

/**
 * Galeria administrativa do produto (visualização). Fase 7 — fotos de todas as variantes (cada uma com a cor), a capa
 * do produto (principal da primeira cor com fotos — a mesma do PDV) e o vídeo. O gerenciamento (envio, ordem,
 * principal de cada cor, remoção) fica na edição do produto.
 */
export function GaleriaProduto({ produto }: { produto: Produto }) {
  const { imagens, video } = galeriaEfetiva(produto);
  const [indice, setIndice] = useState(0);
  const atual = imagens[Math.min(indice, Math.max(imagens.length - 1, 0))];

  const videoDoProduto = video ? (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">Vídeo do produto</p>
      <PlayerVideo url={video.url} titulo={`Vídeo de ${produto.nome}`} />
    </div>
  ) : null;

  const gerenciar = (
    <Button asChild variant="outline" size="sm" className="w-full">
      <Link to="/produtos/$id/editar" params={{ id: produto.id }}>
        <Images aria-hidden className="size-4" /> Gerenciar fotos
      </Link>
    </Button>
  );

  if (!atual) {
    return (
      <div className="space-y-3">
        <div className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-primary-soft/60 text-primary/60">
          <ImageIcon aria-hidden className="size-8" />
          <p className="font-brand text-[0.65rem] uppercase tracking-[0.18em]">Sem fotos</p>
          <p className="max-w-[16rem] text-center text-xs text-muted-foreground">
            Envie fotos para a galeria de cada cor na edição do produto.
          </p>
        </div>
        {videoDoProduto}
        {gerenciar}
      </div>
    );
  }

  function mover(passo: number) {
    setIndice((anterior) => (anterior + passo + imagens.length) % imagens.length);
  }

  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-border bg-surface">
        <ImagemComReserva
          key={atual.id}
          src={atual.url}
          alt={`${produto.nome} — ${atual.cor}`}
          className="size-full object-cover"
        />
        {atual.capa ? (
          <Badge className="absolute left-2 top-2 bg-primary text-primary-foreground">
            <Star aria-hidden className="size-3" /> Capa do produto
          </Badge>
        ) : atual.principal ? (
          <Badge className="absolute left-2 top-2">
            <Star aria-hidden className="size-3" /> Principal de {atual.cor}
          </Badge>
        ) : null}
        <Badge variant="outline" className="absolute right-2 top-2 border-border bg-card/90">
          {atual.cor}
        </Badge>
        {imagens.length > 1 ? (
          <>
            <Button
              variant="outline"
              size="icon"
              aria-label="Foto anterior"
              onClick={() => mover(-1)}
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-card/90"
            >
              <ChevronLeft aria-hidden className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Próxima foto"
              onClick={() => mover(1)}
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-card/90"
            >
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          </>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {imagens.map((foto, posicao) => (
          <button
            key={foto.id}
            type="button"
            aria-label={`Ver foto ${posicao + 1} (${foto.cor})`}
            aria-current={posicao === indice}
            onClick={() => setIndice(posicao)}
            className={
              posicao === indice
                ? "relative size-16 overflow-hidden rounded-lg border-2 border-primary"
                : "relative size-16 overflow-hidden rounded-lg border border-border transition-colors hover:border-primary/40"
            }
          >
            <ImagemComReserva src={foto.url} alt={foto.cor} className="size-full object-cover" />
            {foto.principal ? (
              <span className="absolute inset-x-0 bottom-0 flex items-center justify-center bg-primary/90 py-0.5 text-primary-foreground">
                <Star aria-hidden className="size-3" />
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {videoDoProduto}
      {gerenciar}
      <p className="text-xs text-muted-foreground">
        Cada cor tem a sua galeria e a sua foto principal. A capa do produto (usada pelo PDV) é a
        principal da primeira cor com fotos.
      </p>
    </div>
  );
}
