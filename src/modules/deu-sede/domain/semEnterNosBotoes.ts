import type { KeyboardEvent } from "react";

// PDV e comanda: Enter NUNCA aciona botão. (Na pesquisa, Enter lança só o
// produto escolhido com as setas: ver BuscaProdutoPdv.)
// A tela entra em descanso e o Enter é a tecla usada para acordá-la; se o foco
// tinha ficado num botão (ex.: "+ 1 un", "+" do carrinho), o navegador
// "clicava" nele e o item entrava sozinho. Aqui o Enter em botão é ignorado.
// Janelas abertas por cima (pagamento, desconto, confirmar...) continuam
// aceitando Enter normalmente.
export function semEnterNosBotoes(e: KeyboardEvent) {
  if (e.key !== "Enter") return;
  const alvo = e.target as HTMLElement | null;
  if (!alvo || alvo.closest('[role="dialog"]')) return;
  if (alvo.closest('button, a, [role="button"]')) {
    e.preventDefault();
    e.stopPropagation();
  }
}
