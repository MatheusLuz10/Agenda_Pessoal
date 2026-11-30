// BRASEIRO: só aparece para o Matheus Luz (a pessoa da senha no "Quem está
// usando?"). Para os outros, some o atalho, a tela, as promoções e o que é
// do Braseiro nos Registros, Avisos e Consumo pessoal.
export const NOME_DONO_BRASEIRO = "Matheus Luz";

export function veBraseiro(operadorNome: string | null | undefined): boolean {
  return operadorNome === NOME_DONO_BRASEIRO;
}
