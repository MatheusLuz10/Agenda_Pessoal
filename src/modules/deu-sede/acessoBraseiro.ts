import type { Operador } from "@/modules/deu-sede/senha";

// BRASEIRO: aparece para os ADMINISTRADORES (quem está usando é
// administrador, ou um administrador autorizou com a senha dele nos últimos
// 20 minutos). Para a atendente sem autorização, some o atalho, a tela e o
// que é do Braseiro nos Registros, Avisos e Consumo pessoal.
//
// BRASEIRO_OCULTO = true: o Braseiro inteiro some do app para TODOS (menu,
// atalhos do PDV e do Início, /braseiro, Registros, Avisos e Consumo pessoal).
// Os dados continuam guardados no banco. Para voltar, troque para false.
export const BRASEIRO_OCULTO = true;

export function veBraseiro(operador: Pick<Operador, "papel"> | null | undefined, autorizador?: Pick<Operador, "papel"> | null): boolean {
  if (BRASEIRO_OCULTO) return false;
  return operador?.papel === "admin" || autorizador?.papel === "admin";
}
