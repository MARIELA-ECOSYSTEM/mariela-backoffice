import { ImageOff, Package } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ItemVenda } from "@/types/venda";
import { fotoDoItemVenda } from "@/utils/foto-item-venda";

const MOLDURA = "size-16 shrink-0 rounded-lg";

/** Placeholder no mesmo tamanho da miniatura (nenhuma imagem é pedida). */
function Reserva({ rotulo, icone: Icone = Package }: { rotulo: string; icone?: typeof Package }) {
  return (
    <div
      role="img"
      aria-label={rotulo}
      title={rotulo}
      data-testid="foto-item-venda-reserva"
      className={`grid place-items-center bg-primary-soft/50 text-muted-foreground ${MOLDURA}`}
    >
      <Icone aria-hidden className="size-5" />
    </div>
  );
}

/**
 * Miniatura do item na tela da venda: a fotografia principal do produto (atual, ou a histórica depois da exclusão),
 * com ampliação. Erro ao carregar qualquer imagem → fallback, sem quebrar a tela.
 */
export function FotoItemVenda({ item }: { item: ItemVenda }) {
  const foto = fotoDoItemVenda(item);
  const [falhou, setFalhou] = useState(false);
  const [ampliada, setAmpliada] = useState(false);
  const [falhouAmpliada, setFalhouAmpliada] = useState(false);
  const descricao = `${item.nome} — ${item.cor ?? "cor única"}`;

  if (foto.tipo === "sem_foto") return <Reserva rotulo={`${descricao} (sem foto)`} />;
  if (falhou) return <Reserva rotulo={`${descricao} (imagem indisponível)`} icone={ImageOff} />;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFalhouAmpliada(false);
          setAmpliada(true);
        }}
        aria-label={`Ampliar foto de ${descricao}`}
        className={`${MOLDURA} overflow-hidden ring-offset-background transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
      >
        <img
          src={foto.url}
          alt={descricao}
          loading="lazy"
          data-testid="foto-item-venda-miniatura"
          className="size-full object-cover"
          onError={() => setFalhou(true)}
        />
      </button>
      <Dialog open={ampliada} onOpenChange={setAmpliada}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">{item.nome}</DialogTitle>
            <DialogDescription>
              {item.cor ?? "Cor única"}
              {item.tamanho ? ` · ${item.tamanho}` : ""} · fotografia principal do produto
            </DialogDescription>
          </DialogHeader>
          <div className="grid place-items-center">
            {falhouAmpliada ? (
              <div
                role="img"
                aria-label={`${descricao} (imagem indisponível)`}
                className="grid aspect-square w-full max-w-[320px] place-items-center rounded-xl bg-muted text-muted-foreground"
              >
                <ImageOff aria-hidden className="size-8" />
              </div>
            ) : (
              <img
                src={foto.url}
                alt={descricao}
                data-testid="foto-item-venda-ampliada"
                className="h-auto max-h-[70vh] w-auto max-w-full rounded-xl object-contain"
                onError={() => setFalhouAmpliada(true)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
