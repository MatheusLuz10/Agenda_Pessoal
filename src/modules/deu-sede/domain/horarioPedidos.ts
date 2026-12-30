// HORÁRIO DO SITE (pedido do dono em 29/12), sempre no horário de Uruará/Belém:
//   retirada na loja: terça a quinta e domingo 14h à 1h; sexta e sábado 14h às 4h
//   entrega:          18h à meia-noite, nos dias em que a loja abre
// Segunda a loja não abre. O cliente vê os produtos a qualquer hora.
// O banco confere igual (deusede.site_aberto, 0117): mudou aqui, muda lá.

export const HORARIO_ENTREGA = { inicio: 18, fim: 24 } as const;
export const TEXTO_HORARIO_ENTREGA = "das 18h à meia-noite";
export const TEXTO_HORARIO_LOJA = ["Terça a quinta e domingo: 14h à 1h", "Sexta e sábado: 14h às 4h"] as const;

const FUSO_MIN = -3 * 60;
const HORA_MS = 60 * 60000;

/**
 * Dia da semana (0 = domingo) e hora do expediente. O dia só vira às 6h da
 * manhã: 1h da madrugada de quarta ainda é a terça, com hora 25.
 */
export function expediente(agora: Date = new Date()): { dia: number; hora: number } {
  const local = agora.getTime() + FUSO_MIN * 60000;
  const d = new Date(local - 6 * HORA_MS);
  const inicio = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return { dia: d.getUTCDay(), hora: (local - inicio) / HORA_MS };
}

/** A loja está aberta (dá para pedir e retirar)? */
export function lojaAberta(agora: Date = new Date()): boolean {
  const { dia, hora } = expediente(agora);
  if (dia === 1) return false;
  return hora >= 14 && hora < (dia === 5 || dia === 6 ? 28 : 25);
}

/** Está no horário de entrega? */
export function entregaAberta(agora: Date = new Date()): boolean {
  const { dia, hora } = expediente(agora);
  return dia !== 1 && hora >= HORARIO_ENTREGA.inicio && hora < HORARIO_ENTREGA.fim;
}

export const MENSAGEM_ATENDENTE = "Olá! Vi o site da Deu Sede com a loja fechada e queria falar com um atendente.";
