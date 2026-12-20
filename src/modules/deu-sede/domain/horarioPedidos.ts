// HORÁRIO DE PEDIDOS DO SITE: o cliente vê as bebidas a qualquer hora, mas
// as entregas (e os pedidos pelo site) só acontecem das 18h às 23h, no
// horário de Uruará/Belém. Fora disso o carrinho mostra um aviso com o botão
// "Falar com atendente".

export const HORARIO_PEDIDOS = { inicio: 18, fim: 23 } as const;

export const TEXTO_HORARIO_PEDIDOS = `das ${HORARIO_PEDIDOS.inicio}h às ${HORARIO_PEDIDOS.fim}h`;

/** Hora (com minutos em fração) no horário de Belém: UTC-3, sem horário de verão. */
export function horaNaLoja(agora: Date = new Date()): number {
  const minutosUtc = agora.getUTCHours() * 60 + agora.getUTCMinutes();
  const minutosLoja = (minutosUtc - 3 * 60 + 24 * 60) % (24 * 60);
  return minutosLoja / 60;
}

/** O site aceita pedido agora? Das 18:00 até 22:59. */
export function aceitaPedidoAgora(agora: Date = new Date()): boolean {
  const h = horaNaLoja(agora);
  return h >= HORARIO_PEDIDOS.inicio && h < HORARIO_PEDIDOS.fim;
}

export const MENSAGEM_ATENDENTE = "Olá! Vi o site da Deu Sede fora do horário de entrega e queria falar com um atendente.";
