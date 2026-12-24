// CERVEJA 600ML SÓ PARA CONSUMO NO LOCAL (pedido do dono em 20/12): as
// cervejas de garrafa 600ml aparecem no site, mas são só para beber na loja.
// Nelas não tem entrega: se o carrinho tem uma delas, o pedido todo fica
// para a loja (o cliente vê o aviso e pode tirar a 600ml para pedir entrega).
//
// Como o app sabe que é 600ml: é cerveja (no nome ou na categoria) e tem
// "600ml" no nome/categoria ou 600 ml no volume cadastrado. Chopp de vinho
// e refrigerante 600ml não entram (não são cerveja).

const normal = (t: string | null | undefined) =>
  (t ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export interface ProdutoParaConsumoNoLocal {
  nome: string;
  categoria?: string | null;
  volume?: number | string | null;
  unidade_medida?: string | null;
}

/** true quando o produto é cerveja de 600ml: só para consumo no local, sem entrega. */
export function soConsumoNoLocal(p: ProdutoParaConsumoNoLocal): boolean {
  const texto = `${normal(p.nome)} ${normal(p.categoria)}`;
  if (!/\bcervejas?\b/.test(texto)) return false;
  if (/\b600\s*ml\b/.test(texto)) return true;
  const v = Number(p.volume);
  const u = normal(p.unidade_medida).trim();
  return (u === "ml" && v === 600) || (u === "l" && v === 0.6);
}

/** O carrinho tem algum item só para consumo no local? (aí não tem entrega) */
export const temConsumoNoLocal = (itens: { consumoNoLocal?: boolean }[]) => itens.some((i) => !!i.consumoNoLocal);

export const TEXTO_CONSUMO_NO_LOCAL = "Consumo no local";
export const TEXTO_SEM_ENTREGA = "Só para beber aqui na loja. Não vai na entrega.";
export const AVISO_CARRINHO_CONSUMO_NO_LOCAL =
  "Cerveja 600ml é só para consumo no local, então este pedido fica na loja (sem entrega). Quer receber os outros itens em casa? Tire a 600ml do carrinho.";
/** vai na observação do pedido que cai no PDV */
export const OBS_CONSUMO_NO_LOCAL = "Consumo no local (cerveja 600ml)";
