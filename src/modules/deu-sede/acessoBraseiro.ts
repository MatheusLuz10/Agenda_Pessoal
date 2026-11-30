import type { Operador } from "@/modules/deu-sede/senha";

// BRASEIRO: aparece para os ADMINISTRADORES (quem está usando é
// administrador, ou um administrador autorizou com a senha dele nos últimos
// 10 minutos). Para a atendente sem autorização, some o atalho, a tela e o
// que é do Braseiro nos Registros, Avisos e Consumo pessoal.
export function veBraseiro(operador: Pick<Operador, "papel"> | null | undefined, autorizador?: Pick<Operador, "papel"> | null): boolean {
  return operador?.papel === "admin" || autorizador?.papel === "admin";
}
