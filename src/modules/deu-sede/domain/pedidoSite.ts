// Pedido do site (0091) → carrinho do PDV: o produto cadastrado com o preço
// que o cliente viu (se mudou depois, fica o preço do pedido, digitado no
// item); produto que sumiu do cadastro entra como "Outro".
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import type { PedidoSite } from "@/modules/deu-sede/domain/entrega";
import { itemOutro, precoTabela, type ItemCarrinho } from "@/modules/deu-sede/domain/pdv";

export function pedidoSiteParaCarrinho(p: Pick<PedidoSite, "itens">, produtos: ProdutoPdv[]): ItemCarrinho[] {
  const porId = new Map(produtos.map((x) => [x.produto_id, x]));
  return (p.itens ?? []).map((i) => {
    const qtd = Number(i.quantidade);
    const preco = Number(i.preco);
    const prod = porId.get(i.produto_id);
    if (!prod) return itemOutro(i.embalagem ? `${i.nome} (${i.embalagem})` : i.nome, preco, qtd, null);
    const tabela = precoTabela(prod, i.unidade_venda);
    return {
      chave: crypto.randomUUID(),
      produto: prod,
      unidade_venda: i.unidade_venda,
      quantidade: qtd,
      preco_manual: tabela !== null && Math.abs(tabela - preco) < 0.005 ? null : preco,
      desconto: 0,
      desconto_tipo: "valor",
    };
  });
}
