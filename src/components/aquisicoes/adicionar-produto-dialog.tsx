import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProdutoForm } from "@/components/produtos/produto-form";
import { AvisoOperacaoPendente } from "@/components/common/aviso-operacao-pendente";
import { useCadastroProduto } from "@/hooks/use-cadastro-produto";
import { useProdutos } from "@/hooks/use-produtos";
import { SEM_ESTOQUE } from "@/lib/filtros/produtos-facetas";
import type { ProdutoDoItem } from "@/components/aquisicoes/item-aquisicao-dialog";
import type { Produto } from "@/types/produto";
import { formatarMoeda } from "@/utils/format";

/**
 * Aquisições (spec v3, seção 9.1) — inclui um produto na aquisição: cadastro NOVO (o mesmo `ProdutoForm` e a mesma
 * orquestração `useCadastroProduto` da página Produtos) ou um produto EXISTENTE ainda sem estoque e sem aquisição
 * (cada produto é um lote; o backend recusa os inelegíveis com 409). Depois da escolha, abre o editor do item.
 */
export function AdicionarProdutoDialog({
  aberto,
  onOpenChange,
  idsNaAquisicao,
  onEscolhido,
}: {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  idsNaAquisicao: string[];
  onEscolhido: (produto: ProdutoDoItem) => void;
}) {
  const [aba, setAba] = useState("novo");
  const [busca, setBusca] = useState("");
  const cadastro = useCadastroProduto({
    mensagemSucesso: "Produto cadastrado. Agora informe custo, preço e quantidades.",
    onCriado: (produto) => escolher(produto),
  });
  const consulta = useProdutos({
    busca: busca.trim() || undefined,
    facetas: { estoque: [SEM_ESTOQUE] },
  });
  const elegiveis = (consulta.data?.produtos ?? []).filter(
    (p) => !p.aquisicaoId && !p.custo?.definidoEm && !idsNaAquisicao.includes(p.id),
  );

  function escolher(produto: Produto) {
    onEscolhido({
      id: produto.id,
      codProduto: produto.codProduto,
      nome: produto.nome,
      categoria: produto.categoria,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Adicionar produto à aquisição</DialogTitle>
          <DialogDescription>
            Cada produto é um lote: uma nova compra do mesmo modelo é um novo cadastro.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={aba} onValueChange={setAba}>
          <TabsList>
            <TabsTrigger value="novo">Novo produto</TabsTrigger>
            <TabsTrigger value="existente">Produto já cadastrado</TabsTrigger>
          </TabsList>
          <TabsContent value="novo" className="pt-4">
            {cadastro.incerta ? (
              <AvisoOperacaoPendente
                resumo={`Cadastro do produto “${cadastro.incerta.payload.nome}”`}
                enviando={cadastro.enviando}
                onTentarNovamente={cadastro.tentarNovamente}
                onDescartar={cadastro.descartarPendente}
              />
            ) : null}
            <div hidden={Boolean(cadastro.incerta)}>
              <ProdutoForm
                onSubmit={cadastro.enviar}
                enviando={cadastro.enviando}
                onCancel={() => onOpenChange(false)}
              />
            </div>
          </TabsContent>
          <TabsContent value="existente" className="space-y-3 pt-4">
            <div className="relative">
              <Search
                aria-hidden
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                className="pl-9"
                placeholder="Buscar por nome ou código"
                aria-label="Buscar produto"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Só aparecem produtos sem estoque, sem custo definido e fora de outra aquisição.
            </p>
            {consulta.isPending ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : elegiveis.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum produto elegível encontrado.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {elegiveis.slice(0, 30).map((produto) => (
                  <li key={produto.id} className="flex items-center justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{produto.nome}</span>
                      <span className="text-xs text-muted-foreground">
                        {produto.codProduto} · {produto.categoria} ·{" "}
                        {formatarMoeda(produto.precoVenda)}
                      </span>
                    </span>
                    <Button size="sm" variant="outline" onClick={() => escolher(produto)}>
                      Usar este
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
