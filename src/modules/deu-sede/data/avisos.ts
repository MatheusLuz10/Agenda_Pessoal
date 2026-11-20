import { useConsulta } from "@/modules/deu-sede/data/cliente";

/** Quantas coisas pedem atenção em cada aba do DEU SEDE! (chave = módulo). */
export type Avisos = Partial<Record<"pedidos" | "contas" | "recebimentos" | "estoque" | "produtos", number>>;

// Bolinha vermelha do menu. Recarrega depois de qualquer gravação e ao
// voltar para a aba; sem a migração 0016 no banco, simplesmente não mostra.
export function useAvisos(ativo = true): Avisos {
  const { dados } = useConsulta<Avisos>("avisos", ativo ? {} : null);
  return dados ?? {};
}

export function totalAvisos(a: Avisos): number {
  return Object.values(a).reduce<number>((s, n) => s + (Number(n) || 0), 0);
}

/** O que cada bolinha avisa (ela fica acesa até resolver). */
export function textoAviso(chave: string, n: number): string | undefined {
  if (!n) return undefined;
  const um = n === 1;
  switch (chave) {
    case "produtos":
      return `${n} ${um ? "produto tem" : "produtos têm"} estoque e ${um ? "está" : "estão"} sem preço de venda`;
    case "estoque":
      return `${n} ${um ? "produto está" : "produtos estão"} abaixo do estoque mínimo`;
    case "contas":
      return `${n} ${um ? "parcela vencida ou vencendo" : "parcelas vencidas ou vencendo"} hoje`;
    case "recebimentos":
      return `${n} ${um ? "pedido a caminho" : "pedidos a caminho"}: falta conferir a entrega`;
    case "pedidos":
      return `${n} ${um ? "pedido feito e ainda não enviado" : "pedidos feitos e ainda não enviados"} ao fornecedor`;
    default:
      return `${n} ${um ? "aviso" : "avisos"}`;
  }
}
