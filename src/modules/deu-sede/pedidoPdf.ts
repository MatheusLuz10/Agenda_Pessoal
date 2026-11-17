// PDF do pedido de compra (mesmo visual dos relatórios: identificação da
// DEU SEDE!, data e totais), para mandar ao fornecedor ou imprimir.
import { exportarPdf, type Relatorio } from "@/modules/deu-sede/exportar";
import type { PedidoDetalhe } from "@/modules/deu-sede/data/tipos";
import { dataBR, descreverEmbalagem, moeda } from "@/modules/deu-sede/domain/formatos";
import { itemAOrcar } from "@/modules/deu-sede/domain/status";

export function relatorioDoPedido(p: PedidoDetalhe): Relatorio {
  // produto sem preço vai como solicitação de orçamento
  const aOrcar = p.itens.filter(itemAOrcar).length;
  const soOrcamento = aOrcar > 0 && aOrcar === p.itens.length;
  const resumo: [string, string][] = [
    [aOrcar ? "Total (itens com preço)" : "Total do pedido", moeda(p.valor_total)],
    ["Produtos", String(p.itens.length)],
  ];
  if (aOrcar) resumo.push(["Solicitação de orçamento", `${aOrcar} ${aOrcar === 1 ? "produto sem preço" : "produtos sem preço"}`]);
  if (Number(p.frete) > 0) resumo.push(["Frete", moeda(p.frete)]);
  if (Number(p.total_descontos) > 0) resumo.push(["Descontos", moeda(p.total_descontos)]);
  const filtros = [`Fornecedor: ${p.fornecedor_nome}`];
  if (p.condicao_pagamento) filtros.push(`Pagamento: ${p.condicao_pagamento}`);
  if (p.previsao_entrega) filtros.push(`Entrega prevista: ${dataBR(p.previsao_entrega)}`);
  return {
    titulo: `${soOrcamento ? "Solicitação de orçamento" : "Pedido de compra"} ${p.numero_formatado}`,
    empresa: p.empresa?.nome || "DEU SEDE!",
    periodo: `Data do pedido: ${dataBR(p.data_pedido)}`,
    filtros,
    resumo,
    tabelas: [
      {
        titulo: "Produtos",
        colunas: [
          { titulo: "Produto" },
          { titulo: "Embalagem" },
          { titulo: "Qtd.", formato: "numero" },
          { titulo: "Valor/emb.", formato: "moeda" },
          { titulo: "Total", formato: "moeda" },
        ],
        linhas: p.itens.map((i) => [
          i.produto_nome,
          descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem),
          Number(i.quantidade_embalagens),
          itemAOrcar(i) ? "a orçar" : Number(i.preco_embalagem),
          itemAOrcar(i) ? "a orçar" : Number(i.subtotal),
        ]),
        totais: [aOrcar ? "Total (com preço)" : "Total", null, null, null, Number(p.valor_total)],
      },
    ],
    observacao:
      [p.observacoes, aOrcar ? `Produtos "a orçar": por favor, envie o valor de ${aOrcar === 1 ? "dele" : "cada um"}.` : null].filter(Boolean).join(" ") ||
      undefined,
  };
}

export function gerarPdfPedido(p: PedidoDetalhe) {
  return exportarPdf(relatorioDoPedido(p));
}
