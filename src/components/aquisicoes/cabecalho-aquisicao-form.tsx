import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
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
import { ApiError } from "@/types/api";
import { lerValor, textoDeValor } from "@/utils/valor-digitado";
import { UFS, type Aquisicao, type CabecalhoAquisicaoPayload } from "@/types/aquisicao";

function hojeLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Aquisições (spec v3, seção 9.2) — cabeçalho da compra: data, local, cidade, UF, valor operacional (frete, passagem…)
 * e observação. Usado na criação do rascunho e na edição (rascunho ou confirmada). Erros de campo vêm do backend.
 */
export function CabecalhoAquisicaoForm({
  aquisicao,
  enviando,
  rotuloEnviar,
  onSubmit,
  onCancel,
}: {
  aquisicao?: Aquisicao;
  enviando: boolean;
  rotuloEnviar: string;
  onSubmit: (payload: CabecalhoAquisicaoPayload) => Promise<void>;
  onCancel: () => void;
}) {
  const [data, setData] = useState(aquisicao?.data.slice(0, 10) ?? hojeLocal());
  const [local, setLocal] = useState(aquisicao?.local ?? "");
  const [cidade, setCidade] = useState(aquisicao?.cidade ?? "");
  const [uf, setUf] = useState(aquisicao?.uf ?? "");
  const [valorOperacional, setValorOperacional] = useState(
    textoDeValor(aquisicao?.valorOperacional || null),
  );
  const [complemento, setComplemento] = useState(aquisicao?.complementoOperacional ?? "");
  const [observacao, setObservacao] = useState(aquisicao?.observacao ?? "");
  const [erros, setErros] = useState<Record<string, string>>({});

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const locais: Record<string, string> = {};
    if (!data) locais["data"] = "Informe a data da compra.";
    else if (data > hojeLocal()) locais["data"] = "A data da compra não pode estar no futuro.";
    if (!local.trim()) locais["local"] = "Informe o local da compra.";
    if (!cidade.trim()) locais["cidade"] = "Informe a cidade.";
    if (!uf) locais["uf"] = "Informe a UF.";
    const operacional = lerValor(valorOperacional);
    if (operacional !== null && (Number.isNaN(operacional) || operacional < 0))
      locais["valorOperacional"] = "Valor inválido.";
    setErros(locais);
    if (Object.keys(locais).length) return;
    try {
      await onSubmit({
        data,
        local: local.trim(),
        cidade: cidade.trim(),
        uf,
        valorOperacional: operacional ?? 0,
        complementoOperacional: complemento.trim() || null,
        observacao: observacao.trim() || null,
      });
    } catch (erro) {
      if (erro instanceof ApiError && erro.errors.length) {
        setErros(Object.fromEntries(erro.errors.map((e) => [e.field, e.message])));
      }
    }
  }

  const erro = (campo: string) =>
    erros[campo] ? (
      <p className="text-xs text-destructive" role="alert">
        {erros[campo]}
      </p>
    ) : null;

  return (
    <form onSubmit={(e) => void enviar(e)} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="aq-data">Data da compra</Label>
          <Input
            id="aq-data"
            type="date"
            max={hojeLocal()}
            value={data}
            onChange={(e) => setData(e.target.value)}
          />
          {erro("data")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aq-local">Local (loja, feira, fornecedor)</Label>
          <Input
            id="aq-local"
            value={local}
            maxLength={80}
            onChange={(e) => setLocal(e.target.value)}
          />
          {erro("local")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aq-cidade">Cidade</Label>
          <Input
            id="aq-cidade"
            value={cidade}
            maxLength={80}
            onChange={(e) => setCidade(e.target.value)}
          />
          {erro("cidade")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aq-uf">UF</Label>
          <Select {...(uf ? { value: uf } : {})} onValueChange={setUf}>
            <SelectTrigger id="aq-uf" aria-label="UF">
              <SelectValue placeholder="Selecione" />
            </SelectTrigger>
            <SelectContent>
              {UFS.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {erro("uf")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aq-operacional">Valor operacional (R$)</Label>
          <Input
            id="aq-operacional"
            inputMode="decimal"
            placeholder="0,00"
            value={valorOperacional}
            onChange={(e) => setValorOperacional(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Frete, passagem, alimentação… Não entra no custo das peças.
          </p>
          {erro("valorOperacional")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aq-complemento">Detalhe do operacional</Label>
          <Input
            id="aq-complemento"
            value={complemento}
            maxLength={500}
            onChange={(e) => setComplemento(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="aq-observacao">Observação</Label>
        <Textarea
          id="aq-observacao"
          value={observacao}
          maxLength={1000}
          onChange={(e) => setObservacao(e.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={enviando}>
          Cancelar
        </Button>
        <Button type="submit" disabled={enviando}>
          {enviando ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
          {rotuloEnviar}
        </Button>
      </div>
    </form>
  );
}
