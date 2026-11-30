import type { Operador } from "@/modules/deu-sede/senha";

// ATENDENTE: só a VENDA do PDV (abas Vender e Comandas). Sem um
// administrador autorizando (senha dele, vale 10 minutos), ela não vê o
// Início, o ADM, o BRASEIRO nem a aba Vendas do PDV (lista e totais).
// Ao entrar, vai direto para o PDV (trava em acessoAtendente.tsx). É trava
// de tela, como as outras senhas por pessoa (o que o banco permite continua
// pelo login).
export function soVenda(operador: Pick<Operador, "papel"> | null | undefined, autorizador: Pick<Operador, "papel"> | null | undefined): boolean {
  return operador?.papel === "atendente" && autorizador?.papel !== "admin";
}

export const TELA_DA_ATENDENTE = "/pdv";
