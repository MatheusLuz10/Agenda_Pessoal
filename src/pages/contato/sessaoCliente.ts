import { CHAVE_CLIENTE, CHAVE_ULTIMO, guardar, ler } from "@/pages/contato/usePedido";

// CLIENTE CONECTADO (0124): entrou com WhatsApp e senha neste aparelho. Só
// tira a barra "Seja nosso cliente", preenche o pedido e mostra os pedidos dele.
const CHAVE = "deusede.site.entrou";

export interface ClienteSite {
  nome: string;
  telefone: string;
  bairro: string;
}

const CHAVE_ACESSO = "deusede.site.acesso";
/** Chave de quem entrou (0125): diz quem abriu o site e abre "Meus pedidos" (0126). */
export const acessoDoCliente = () => ler<string | null>(CHAVE_ACESSO, null);

export const clienteEntrou = () => ler<string | null>(CHAVE, null) !== null;

export function guardarEntrada(c: ClienteSite, acesso?: string) {
  // outro cliente no mesmo aparelho: não aproveita o endereço de quem usou antes
  const antes = ler<Partial<ClienteSite>>(CHAVE_CLIENTE, {});
  guardar(CHAVE_CLIENTE, antes.telefone?.replace(/\D/g, "") === c.telefone ? { ...antes, ...c } : c);
  guardar(CHAVE, c.telefone);
  guardar(CHAVE_ACESSO, acesso ?? null);
}

/** "Sair": esquece a conta e os dados preenchidos neste aparelho. O carrinho fica. */
export function sairDoSite() {
  if (!clienteEntrou()) return;
  guardar(CHAVE_ULTIMO, null);
  guardar(CHAVE, null);
  guardar(CHAVE_ACESSO, null);
  guardar(CHAVE_CLIENTE, null);
}
