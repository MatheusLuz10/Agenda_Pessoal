import { CHAVE_CLIENTE, guardar, ler } from "@/pages/contato/usePedido";

// CLIENTE CONECTADO (0124): entrou com WhatsApp e senha neste aparelho. Só
// tira a barra "Seja nosso cliente" e preenche o pedido; o site não mostra
// pedido antigo nem outro dado da conta.
const CHAVE = "deusede.site.entrou";

export interface ClienteSite {
  nome: string;
  telefone: string;
  bairro: string;
}

export const clienteEntrou = () => ler<string | null>(CHAVE, null) !== null;

export function guardarEntrada(c: ClienteSite) {
  // outro cliente no mesmo aparelho: não aproveita o endereço de quem usou antes
  const antes = ler<Partial<ClienteSite>>(CHAVE_CLIENTE, {});
  guardar(CHAVE_CLIENTE, antes.telefone?.replace(/\D/g, "") === c.telefone ? { ...antes, ...c } : c);
  guardar(CHAVE, c.telefone);
}

/** "Sair": esquece a conta e os dados preenchidos neste aparelho. O carrinho fica. */
export function sairDoSite() {
  if (!clienteEntrou()) return;
  guardar(CHAVE, null);
  guardar(CHAVE_CLIENTE, null);
}
