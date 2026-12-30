/** O visual de Ano Novo some sozinho depois de 03/01/2027. */
export const ANO_NOVO_LIGADO = Date.now() < new Date("2027-01-04T00:00:00-03:00").getTime();
