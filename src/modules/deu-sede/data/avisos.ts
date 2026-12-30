import { useConsulta } from "@/modules/deu-sede/data/cliente";

/** Quantas coisas pedem atenção em cada aba do DEU SEDE! (chave = módulo). */
export type Avisos = Partial<Record<"pedidos" | "contas" | "recebimentos" | "estoque" | "produtos" | "motoboys", number>>;

/** Motoboys que se cadastraram pelo site e esperam aprovação (0128, só administrador). */
export interface MotoboysNovos {
  total: number;
  motoboys: { id: string; nome: string; bairro: string; criado_em: string }[];
}

// Bolinha vermelha do menu. Recarrega depois de qualquer gravação e ao
// voltar para a aba; sem a migração 0016 no banco, simplesmente não mostra.
export function useAvisos(ativo = true): Avisos {
  const { dados } = useConsulta<Avisos>("avisos", ativo ? {} : null);
  // 0128: bolinha em "Motoboys" enquanto houver candidato esperando aprovação.
  // Sem a migração no banco, simplesmente não aparece.
  const { dados: motoboys } = useConsulta<MotoboysNovos>("motoboys_novos", ativo ? {} : null);
  const novos = Number(motoboys?.total ?? 0);
  if (!novos) return dados ?? {};
  return { ...(dados ?? {}), motoboys: novos };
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
    case "motoboys":
      return `${n} ${um ? "motoboy novo se cadastrou e espera" : "motoboys novos se cadastraram e esperam"} aprovação`;
    case "pedidos":
      return `${n} ${um ? "pedido feito e ainda não enviado" : "pedidos feitos e ainda não enviados"} ao fornecedor`;
    default:
      return `${n} ${um ? "aviso" : "avisos"}`;
  }
}
