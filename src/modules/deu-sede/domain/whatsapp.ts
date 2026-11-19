import type { PedidoDetalhe } from "@/modules/deu-sede/data/tipos";
import { dataBR, descreverEmbalagem, moeda, numero, somenteDigitos } from "@/modules/deu-sede/domain/formatos";
import { itemAOrcar } from "@/modules/deu-sede/domain/status";

/** Número no padrão internacional do WhatsApp (55 + DDD + número). */
export function numeroWhatsapp(texto: string | null | undefined): string | null {
  const d = somenteDigitos(texto);
  if (d.length < 10 || d.length > 13) return null;
  return d.startsWith("55") && d.length >= 12 ? d : `55${d}`;
}

export function linkWhatsapp(numeroDestino: string, texto: string): string {
  return `https://wa.me/${numeroDestino}?text=${encodeURIComponent(texto)}`;
}

/** Mensagem do pedido para o fornecedor (o usuário revisa e envia). */
export function mensagemPedido(p: PedidoDetalhe): string {
  const empresa = p.empresa?.nome || "DEU SEDE!";
  const linhas: string[] = [];
  // produto sem preço vai como solicitação de orçamento
  const aOrcar = p.itens.filter(itemAOrcar).length;
  const soOrcamento = aOrcar > 0 && aOrcar === p.itens.length;
  linhas.push(soOrcamento ? `*Solicitação de orçamento ${p.numero_formatado}*` : `*Pedido de compra ${p.numero_formatado}*`);
  linhas.push(`${empresa}`);
  linhas.push(`Data: ${dataBR(p.data_pedido)}`);
  linhas.push(`Fornecedor: ${p.fornecedor_nome}`);
  linhas.push("");
  linhas.push("*Itens*");
  p.itens.forEach((i, n) => {
    linhas.push(`${n + 1}. ${i.produto_nome}`);
    if (itemAOrcar(i)) {
      linhas.push(`   ${numero(i.quantidade_embalagens)} × ${descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem)} — *solicito orçamento*`);
      return;
    }
    linhas.push(
      `   ${numero(i.quantidade_embalagens)} × ${descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem)} — ${moeda(i.preco_embalagem)} cada`,
    );
    if (Number(i.desconto_valor) > 0) linhas.push(`   Desconto: ${moeda(i.desconto_valor)}`);
    linhas.push(`   Subtotal: ${moeda(i.subtotal)}`);
  });
  linhas.push("");
  if (!soOrcamento) {
    linhas.push(`Soma dos itens${aOrcar ? " com preço" : ""}: ${moeda(p.valor_bruto)}`);
    if (Number(p.total_descontos) > 0) linhas.push(`Descontos: − ${moeda(p.total_descontos)}`);
    linhas.push(`Frete: ${Number(p.frete) > 0 ? moeda(p.frete) : "sem frete"}`);
    linhas.push(`*Total${aOrcar ? " (itens com preço)" : ""}: ${moeda(p.valor_total)}*`);
  }
  if (aOrcar) {
    linhas.push(
      `*Solicitação de orçamento:* ${aOrcar === 1 ? "1 item está" : `${aOrcar} itens estão`} sem preço. Por favor, envie o valor de ${aOrcar === 1 ? "dele" : "cada um"}.`,
    );
  }
  if (p.condicao_pagamento) linhas.push(`Pagamento: ${p.condicao_pagamento}`);
  if (p.previsao_entrega) linhas.push(`Entrega prevista: ${dataBR(p.previsao_entrega)}`);
  if (p.fornecedor?.condicoes_comerciais) linhas.push(`Condições combinadas: ${p.fornecedor.condicoes_comerciais}`);
  if (p.observacoes) linhas.push(`Observações: ${p.observacoes}`);
  linhas.push("");
  linhas.push(soOrcamento ? "Por favor, envie o orçamento. Obrigado!" : "Por favor, confirme o recebimento deste pedido. Obrigado!");
  return linhas.join("\n");
}

/** O que vai na lista simples do pedido (o usuário escolhe). */
export interface OpcoesLista {
  embalagem: boolean;
  valor: boolean;
  total: boolean;
}

/**
 * Só a lista do pedido: quantidade e nome (e, se marcado, embalagem, valor
 * do fornecedor e o total), sem cabeçalho nem condições.
 */
export function listaPedido(p: PedidoDetalhe, o: OpcoesLista): string {
  const linhas = p.itens.map((i) => {
    const partes = [`${numero(i.quantidade_embalagens)}${o.embalagem ? ` × ${descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem)}` : ""} — ${i.produto_nome}`];
    if (o.valor) partes.push(itemAOrcar(i) ? "(a orçar)" : `(${moeda(i.preco_embalagem)} cada = ${moeda(i.subtotal)})`);
    return partes.join(" ");
  });
  if (o.total && o.valor) linhas.push("", `*Total: ${moeda(p.valor_total)}*`);
  return linhas.join("\n");
}
