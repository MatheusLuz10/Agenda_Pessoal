// Pesquisa do PDV e da comanda com o teclado: ↓ e ↑ escolhem o produto da
// lista e Enter adiciona. Sem escolher com a seta, Enter não faz nada (0 risco
// de lançar item quando a tela acorda ou o leitor de código manda Enter).

/** Escolha parada há mais tempo que isso não vale mais: Enter só desmarca. */
export const VALIDADE_ESCOLHA_MS = 30_000;

/** Próxima posição ao apertar a seta. -1 = nenhum escolhido; não dá a volta na lista. */
export function moverEscolha(atual: number, total: number, passo: 1 | -1): number {
  if (total <= 0) return -1;
  if (atual < 0) return passo === 1 ? 0 : -1;
  return Math.min(total - 1, Math.max(0, atual + passo));
}

/** Primeiro item à mostra para que o escolhido apareça na lista de `tamanho` linhas. */
export function inicioDaLista(inicio: number, escolhido: number, tamanho: number): number {
  if (escolhido < 0) return inicio;
  if (escolhido < inicio) return escolhido;
  if (escolhido >= inicio + tamanho) return escolhido - tamanho + 1;
  return inicio;
}

/** A escolha ainda vale para o Enter? */
export function escolhaVale(escolhidaEm: number, agora: number): boolean {
  return agora - escolhidaEm <= VALIDADE_ESCOLHA_MS;
}
