import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ImageOff,
  Images,
  Loader2,
  RefreshCw,
  Replace,
  Star,
  Trash2,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import {
  useDefinirMidiaPrincipal,
  useGaleria,
  useRemoverMidia,
  useReordenarMidias,
} from "@/hooks/use-galeria";
import { useFilaFotos } from "@/hooks/use-fila-fotos";
import { useMontado } from "@/hooks/use-montado";
import { mensagemDeErro } from "@/services/api/client";
import { classificarErroMidia } from "@/services/midia/envio-midia";
import { imagensDaVariante } from "@/utils/galeria";
import type { GaleriaProduto, MidiaProduto } from "@/types/media";
import type { Produto } from "@/types/produto";
import type { Variante } from "@/types/variante";
import { LIMITE_IMAGENS, ordemComTroca } from "./fila-fotos";
import { PendenciasMidia } from "./pendencias-midia";
import { ACEITAR_IMAGENS, SeletorFotos } from "./seletor-fotos";

/**
 * Gerenciamento das FOTOS de um produto existente (edição). Fase 7 — uma galeria POR VARIANTE (cor): cada uma com a
 * sua fila de envio, o seu limite (10), a sua ordem e a sua foto principal. A galeria exibida é SEMPRE a confirmada
 * pelo backend (`GET /produtos/:id/midias`): principal, ordem, substituição e remoção só mudam a tela depois da
 * resposta. O vídeo do produto é gerenciado em `VideoProduto`.
 */
export function GaleriaFotosProduto({ produto }: { produto: Produto }) {
  const { data: galeria, isPending, isError, refetch } = useGaleria(produto.id);

  if (produto.variantes.length === 0) {
    return (
      <div className="space-y-3" aria-label="Galeria de fotos do produto">
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          As fotos ficam em cada cor do produto. Cadastre uma variante para enviar fotos.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link to="/produtos/$id/variantes" params={{ id: produto.id }}>
            Cadastrar variantes
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6" aria-label="Galeria de fotos do produto">
      {isPending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Carregando galeria…
        </p>
      ) : isError || !galeria ? (
        <Alert variant="destructive" role="alert">
          <AlertTriangle aria-hidden className="size-4" />
          <AlertTitle>Não foi possível carregar a galeria</AlertTitle>
          <AlertDescription>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => void refetch()}
            >
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        produto.variantes.map((variante) => (
          <GaleriaFotosVariante
            key={variante.id}
            produto={produto}
            variante={variante}
            galeria={galeria}
          />
        ))
      )}
      <PendenciasMidia produtoId={produto.id} nomeProduto={produto.nome} />
    </div>
  );
}

/** Galeria de UMA variante: fotos confirmadas (ordem, principal, substituição, remoção) e a fila de envio dela. */
export function GaleriaFotosVariante({
  produto,
  variante,
  galeria,
}: {
  produto: Produto;
  variante: Variante;
  galeria: GaleriaProduto;
}) {
  const imagens = imagensDaVariante(galeria, variante.id);
  const principalId =
    galeria.variantes.find((v) => v.varianteId === variante.id)?.midiaPrincipalId ?? null;
  const fila = useFilaFotos({
    imagensNaGaleria: imagens.length,
    produtoId: produto.id,
    varianteId: variante.id,
  });

  const definirPrincipal = useDefinirMidiaPrincipal(produto.id);
  const reordenar = useReordenarMidias(produto.id);
  const remover = useRemoverMidia(produto.id);
  const [ordemNaoSalva, setOrdemNaoSalva] = useState<string[] | null>(null);
  const ocupadoRef = useRef(false);
  // Resposta que chega depois de a tela sair não vira aviso na tela de outro produto.
  const montado = useMontado();

  async function salvarOrdem(ids: string[]) {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    try {
      await reordenar.mutateAsync({ varianteId: variante.id, midiaIds: ids });
      setOrdemNaoSalva(null);
      if (montado.current) toast.success("Ordem das fotos salva.");
    } catch (erro) {
      // A tela continua mostrando a ordem CONFIRMADA; a tentada fica guardada para nova tentativa.
      setOrdemNaoSalva(ids);
      if (montado.current)
        toast.error(mensagemDeErro(erro, "Não foi possível salvar a nova ordem."));
    } finally {
      ocupadoRef.current = false;
    }
  }

  async function marcarPrincipal(midiaId: string) {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    try {
      await definirPrincipal.mutateAsync(midiaId);
      if (montado.current) toast.success(`Foto principal de ${variante.cor} atualizada.`);
    } catch (erro) {
      if (montado.current)
        toast.error(mensagemDeErro(erro, "Não foi possível definir a foto principal."));
    } finally {
      ocupadoRef.current = false;
    }
  }

  async function removerFoto(midiaId: string) {
    try {
      const resposta = await remover.mutateAsync(midiaId);
      if (!montado.current) return;
      if (resposta.arquivoPendente) {
        toast.warning(
          "A foto saiu da galeria, mas o arquivo ainda não foi apagado do armazenamento. Tente remover de novo mais tarde.",
        );
      } else {
        toast.success("Foto removida.");
      }
    } catch (erro) {
      const f = classificarErroMidia(erro, "reconciliacao");
      if (montado.current) toast.error(f.mensagem || "Não foi possível remover a foto.");
      throw erro; // mantém o diálogo aberto; a foto continua na tela
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-border p-4"
      aria-label={`Fotos da cor ${variante.cor}`}
      data-variante-id={variante.id}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Images aria-hidden className="size-4 text-muted-foreground" />
        <h3 className="font-medium">{variante.cor}</h3>
        <span className="text-muted-foreground">
          <strong>{imagens.length}</strong> de {LIMITE_IMAGENS} fotos
        </span>
      </div>

      {imagens.length > 0 ? (
        <ul
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          aria-label={`Fotos de ${variante.cor}`}
        >
          {imagens.map((m, i) => (
            <CartaoFoto
              key={m.id}
              midia={m}
              posicao={i + 1}
              total={imagens.length}
              principal={principalId === m.id}
              descricao={`${produto.nome} — ${variante.cor}`}
              ocupado={definirPrincipal.isPending || reordenar.isPending}
              onPrincipal={() => void marcarPrincipal(m.id)}
              onMover={(passo) => {
                const vizinha = imagens[i + passo];
                if (vizinha) void salvarOrdem(ordemComTroca(imagens, m.id, vizinha.id));
              }}
              onSubstituir={(arquivo) => {
                const itens = fila.adicionar([arquivo], m.id);
                if (itens.length) void fila.enviarTodos(produto.id);
              }}
              onRemover={() => removerFoto(m.id)}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {variante.cor} ainda não tem fotos.
        </p>
      )}

      {ordemNaoSalva ? (
        <Alert variant="destructive" role="alert">
          <AlertTriangle aria-hidden className="size-4" />
          <AlertTitle>A nova ordem não foi salva</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>A galeria mostra a ordem que está salva no servidor.</p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={reordenar.isPending}
                onClick={() => void salvarOrdem(ordemNaoSalva)}
              >
                <RefreshCw aria-hidden className="size-3.5" /> Tentar salvar de novo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setOrdemNaoSalva(null)}
              >
                Descartar
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <SeletorFotos
        fila={fila}
        produtoId={produto.id}
        imagensNaGaleria={imagens.length}
        rotulo={variante.cor}
      />
    </section>
  );
}

/** `<img>` com reserva visual quando a imagem não carrega (arquivo indisponível, por exemplo). */
export function ImagemComReserva({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [falhou, setFalhou] = useState(false);
  if (falhou) {
    return (
      <div
        className={`flex items-center justify-center bg-muted text-muted-foreground ${className}`}
        role="img"
        aria-label={`${alt} (imagem indisponível)`}
      >
        <ImageOff aria-hidden className="size-5" />
      </div>
    );
  }
  return (
    <img src={src} alt={alt} loading="lazy" className={className} onError={() => setFalhou(true)} />
  );
}

function CartaoFoto({
  midia,
  posicao,
  total,
  principal,
  descricao,
  ocupado,
  onPrincipal,
  onMover,
  onSubstituir,
  onRemover,
}: {
  midia: MidiaProduto;
  posicao: number;
  total: number;
  principal: boolean;
  descricao: string;
  ocupado: boolean;
  onPrincipal: () => void;
  onMover: (passo: -1 | 1) => void;
  onSubstituir: (arquivo: File) => void;
  onRemover: () => Promise<void>;
}) {
  const substituirRef = useRef<HTMLInputElement>(null);
  const rotulo = `Foto ${posicao} de ${total}${principal ? " (principal)" : ""}`;
  return (
    <li
      className="space-y-2 rounded-lg border border-border bg-card p-2"
      aria-label={rotulo}
      data-midia-id={midia.id}
    >
      <div className="relative aspect-square overflow-hidden rounded-md bg-muted">
        <ImagemComReserva
          src={midia.url}
          alt={`${descricao} — foto ${posicao}`}
          className="size-full object-cover"
        />
        {principal ? (
          <Badge className="absolute left-1.5 top-1.5 gap-1">
            <Star aria-hidden className="size-3" /> Principal
          </Badge>
        ) : null}
        <span className="absolute bottom-1.5 right-1.5 rounded bg-card/90 px-1.5 text-xs">
          {posicao}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-7"
          aria-label={`Mover foto ${posicao} para antes`}
          disabled={posicao === 1 || ocupado}
          onClick={() => onMover(-1)}
        >
          <ArrowLeft aria-hidden className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-7"
          aria-label={`Mover foto ${posicao} para depois`}
          disabled={posicao === total || ocupado}
          onClick={() => onMover(1)}
        >
          <ArrowRight aria-hidden className="size-3.5" />
        </Button>
        {principal ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2"
            disabled={ocupado}
            onClick={onPrincipal}
            aria-label={`Tornar a foto ${posicao} a principal`}
          >
            <Star aria-hidden className="size-3.5" /> Principal
          </Button>
        )}
        <input
          ref={substituirRef}
          type="file"
          accept={ACEITAR_IMAGENS}
          className="sr-only"
          aria-label={`Arquivo para substituir a foto ${posicao}`}
          data-testid={`substituir-${midia.id}`}
          onChange={(e) => {
            const arquivo = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (arquivo) onSubstituir(arquivo);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-7"
          aria-label={`Substituir a foto ${posicao}`}
          onClick={() => substituirRef.current?.click()}
        >
          <Replace aria-hidden className="size-3.5" />
        </Button>
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-destructive"
              aria-label={`Remover a foto ${posicao}`}
            >
              <Trash2 aria-hidden className="size-3.5" />
            </Button>
          }
          titulo={`Remover a foto ${posicao}?`}
          descricao={
            principal
              ? "Ela é a foto principal desta cor: depois de removida, a primeira foto restante passa a ser a principal. O arquivo é apagado do armazenamento."
              : "A foto sai da galeria desta cor e o arquivo é apagado do armazenamento."
          }
          confirmarLabel="Remover"
          onConfirm={onRemover}
        />
      </div>
    </li>
  );
}
