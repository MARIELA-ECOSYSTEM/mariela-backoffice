import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { custoEstimadoPorPreco } from "@/utils/formacao-preco";
import { formatarMoeda } from "@/utils/format";
import type { CustoAbertura } from "@/types/produto";
import type { EstadoCustoAbertura } from "@/utils/custo-abertura";

/**
 * Aquisições (spec v3, seção 11.8) — custo da ABERTURA de estoque: estimado (padrão, preço ÷ 2,4), real informado ou
 * desconhecido ("não estimar"). O backend aplica a mesma regra e congela o custo na primeira entrada.
 */
export function EscolhaCustoAbertura({
  precoVenda,
  estado,
  onChange,
}: {
  precoVenda: number;
  estado: EstadoCustoAbertura;
  onChange: (estado: EstadoCustoAbertura) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-border/70 p-3">
      <legend className="px-1 text-sm font-medium">Custo da abertura de estoque</legend>
      <p className="text-xs text-muted-foreground">
        Vale para a primeira entrada deste produto (sem aquisição) e não muda depois.
      </p>
      <RadioGroup
        value={estado.modo}
        onValueChange={(valor) => onChange({ ...estado, modo: valor as CustoAbertura["modo"] })}
        className="space-y-1"
      >
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="estimado" /> Estimado (preço ÷ 2,4 ={" "}
          {formatarMoeda(custoEstimadoPorPreco(precoVenda))})
        </label>
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="real" /> Informar o custo real
        </label>
        <label className="flex items-center gap-2 text-sm">
          <RadioGroupItem value="desconhecido" /> Não estimar (custo desconhecido)
        </label>
      </RadioGroup>
      {estado.modo === "real" ? (
        <Input
          aria-label="Custo unitário real da abertura"
          inputMode="decimal"
          placeholder="0,00"
          value={estado.custoReal}
          onChange={(e) => onChange({ ...estado, custoReal: e.target.value })}
        />
      ) : null}
    </fieldset>
  );
}
