// Venda em andamento no PDV fica guardada no aparelho: sair do PDV (ou
// fechar o app) não perde o carrinho. Some quando a venda é concluída ou
// cancelada. Sem armazenamento (navegador privado), vale só enquanto a tela
// está aberta.
import type { FormaPagamento, PartePagamento } from "@/modules/deu-sede/data/tipos";
import type { ItemCarrinho } from "@/modules/deu-sede/domain/pdv";

const CHAVE = "deusede.pdv.venda-aberta";

export interface VendaAberta {
  carrinho: ItemCarrinho[];
  desconto: string;
  descontoTipo: "valor" | "porcentagem";
  descontoLiberado: boolean;
  forma: FormaPagamento;
  recebido: string;
  cliente: string;
  /** WhatsApp do cliente (0102, pontos de cliente fiel) */
  fone?: string;
  /** a mesma chave: se a venda já tinha ido para o banco, não duplica */
  chave: string;
  dividir: boolean;
  partes: { forma: PartePagamento["forma"]; valor: string }[];
  entrega: boolean;
  frete: string;
  semAutomatico: boolean;
  /** comanda (0072) sendo recebida: fecha quando a venda for concluída */
  /** parte: só estes itens da comanda (receber parte); sem parte = a comanda toda */
  /** pago: o que já foi pago por valor na comanda (0103); vai junto no pagamento da venda */
  /** observacao: a observação da comanda (0117); vai para a venda quando a comanda toda é recebida */
  comanda?: { id: string; rotulo: string; parte?: { item_id: string; quantidade: number }[]; pago?: { forma: PartePagamento["forma"]; valor: number }[]; observacao?: string | null } | null;
  /** pedido do site (0091) sendo recebido: fica "concluído" quando a venda for concluída */
  pedidoSite?: { id: string; numero: number } | null;
  /** hora em que a venda foi aberta (0112): primeiro item no carrinho, ou a abertura da comanda */
  aberta_em?: string | null;
}

export function lerVendaAberta(): Partial<VendaAberta> | null {
  try {
    const t = localStorage.getItem(CHAVE);
    if (!t) return null;
    const v = JSON.parse(t) as Partial<VendaAberta>;
    return Array.isArray(v.carrinho) ? v : null;
  } catch {
    return null;
  }
}

export function guardarVendaAberta(v: VendaAberta) {
  try {
    // carrinho vazio e nada digitado: não há venda em andamento
    const vazia = v.carrinho.length === 0 && !v.cliente && !v.fone && !v.recebido && !v.desconto && !v.entrega;
    if (vazia) localStorage.removeItem(CHAVE);
    else localStorage.setItem(CHAVE, JSON.stringify(v));
  } catch {
    /* sem armazenamento */
  }
}

export function apagarVendaAberta() {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* sem armazenamento */
  }
}
