import type { Operador } from "@/modules/deu-sede/senha";

// ATENDENTE: só a VENDA do PDV (abas Vender e Comandas). Sem um
// administrador autorizando (senha dele, vale 20 minutos), ela não vê o
// Início, o ADM, o BRASEIRO nem a aba Vendas do PDV (lista e totais).
// Ao entrar, vai direto para o PDV (trava em acessoAtendente.tsx). É trava
// de tela, como as outras senhas por pessoa (o que o banco permite continua
// pelo login).
// DEZ/2026: a atendente passou a VER todas as telas (só consulta). Qualquer
// alteração fora da venda pede a senha de um administrador (trava em
// senha.tsx, antes de gravar). Por isso soVenda agora é sempre false.
export function soVenda(operador?: Pick<Operador, "papel"> | null, autorizador?: Pick<Operador, "papel"> | null): boolean {
  void operador;
  void autorizador;
  return false;
}

/** Atendente sem um administrador autorizando (só consulta, não altera). */
export function semAdmin(operador: Pick<Operador, "papel"> | null | undefined, autorizador: Pick<Operador, "papel"> | null | undefined): boolean {
  return operador?.papel === "atendente" && autorizador?.papel !== "admin";
}

export const TELA_DA_ATENDENTE = "/pdv";
