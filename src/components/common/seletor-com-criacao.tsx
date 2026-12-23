import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAdicionarItemLista, useConfiguracoes } from "@/hooks/use-configuracoes";
import { mensagemDeErro } from "@/services/api/client";
import { ApiError } from "@/types/api";
import type { ListaConfiguravel } from "@/types/configuracoes";

const ROTULOS: Record<ListaConfiguravel, { singular: string; artigo: string }> = {
  categorias: { singular: "categoria", artigo: "a" },
  cores: { singular: "cor", artigo: "a" },
  tamanhos: { singular: "tamanho", artigo: "o" },
};

/** Normalização usada só para achar o valor já existente depois de um 409 (o backend é quem normaliza de verdade). */
function normalizar(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Aquisições (spec v3, seção 9.3) — select de categoria, cor ou tamanho com "+ Adicionar". Reutiliza EXATAMENTE o
 * serviço, as regras e as permissões de Configurações (`POST /configuracoes/:lista`): o backend normaliza e recusa
 * duplicidade (409); nesse caso o valor já existente é selecionado em vez de mostrar erro.
 */
export function SeletorComCriacao({
  id,
  lista,
  valor,
  onChange,
  placeholder,
  ariaLabel,
  opcoes: opcoesFixas,
  desabilitado,
}: {
  id: string;
  lista: ListaConfiguravel;
  valor: string;
  onChange: (valor: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  /** Opções a exibir (padrão: a lista inteira das configurações). */
  opcoes?: string[];
  desabilitado?: boolean;
}) {
  const { data: configuracoes } = useConfiguracoes();
  const adicionar = useAdicionarItemLista();
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState("");
  const rotulo = ROTULOS[lista];
  const todas = (configuracoes?.[lista] as string[] | undefined) ?? [];
  const opcoes = opcoesFixas ?? todas;

  async function salvar() {
    const texto = novo.trim();
    if (!texto) return;
    try {
      const atualizado = await adicionar.mutateAsync({ lista, valor: texto });
      const lista2 = (atualizado[lista] as string[] | undefined) ?? [];
      const criado = lista2.find((item) => normalizar(item) === normalizar(texto)) ?? texto;
      onChange(criado);
      toast.success(
        `${rotulo.singular[0]!.toUpperCase()}${rotulo.singular.slice(1)} "${criado}" cadastrad${rotulo.artigo}.`,
      );
      setAberto(false);
      setNovo("");
    } catch (erro) {
      if (erro instanceof ApiError && erro.statusCode === 409) {
        const existente = todas.find((item) => normalizar(item) === normalizar(texto));
        if (existente) {
          onChange(existente);
          setAberto(false);
          setNovo("");
          toast.info(`"${existente}" já existia e foi selecionad${rotulo.artigo}.`);
          return;
        }
      }
      toast.error(
        mensagemDeErro(erro, `Não foi possível cadastrar ${rotulo.artigo} ${rotulo.singular}.`),
      );
    }
  }

  return (
    <div className="flex gap-2">
      <Select
        {...(valor ? { value: valor } : {})}
        onValueChange={onChange}
        {...(desabilitado ? { disabled: true } : {})}
      >
        <SelectTrigger id={id} aria-label={ariaLabel ?? rotulo.singular} className="flex-1">
          <SelectValue
            placeholder={placeholder ?? `Selecione ${rotulo.artigo} ${rotulo.singular}`}
          />
        </SelectTrigger>
        <SelectContent>
          {opcoes.map((opcao) => (
            <SelectItem key={opcao} value={opcao}>
              {opcao}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={() => setAberto(true)}
        aria-label={`Adicionar ${rotulo.singular}`}
        title={`Adicionar ${rotulo.singular}`}
        {...(desabilitado ? { disabled: true } : {})}
      >
        <Plus aria-hidden className="size-4" />
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Nov{rotulo.artigo} {rotulo.singular}
            </DialogTitle>
            <DialogDescription>
              Fica disponível em todo o sistema (mesma lista de Configurações).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`${id}-novo`}>Nome</Label>
            <Input
              id={`${id}-novo`}
              value={novo}
              autoFocus
              onChange={(e) => setNovo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void salvar();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void salvar()}
              disabled={adicionar.isPending || !novo.trim()}
            >
              {adicionar.isPending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
              Adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
