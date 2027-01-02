import { lerAcessoGuardado } from "@/pages/motoboy/sessao";

// ÍCONE FIXADO (30/12): quem fixou o app fora da tela das entregas abre em "/".
// Se o motoboy já entrou neste aparelho, vai direto para as entregas, sem
// passar pela tela inicial. Só ao ABRIR o app: quem usa a administração neste
// aparelho e sai continua caindo na tela inicial.
let abriuPeloIcone = typeof window !== "undefined" && window.location.pathname === "/";

export const deveAbrirEntregas = () => abriuPeloIcone && Boolean(lerAcessoGuardado());
export function administracaoEntrou() {
  abriuPeloIcone = false;
}

// Pedido do dono (30/12): o cliente que entrou com WhatsApp e senha também
// reabre direto no site; o "Sair" do site apaga a marca e volta para a tela
// inicial. Lê a mesma chave de contato/sessaoCliente.ts sem importar o site
// inteiro para o pacote principal.
const CLIENTE_ENTROU = "deusede.site.entrou";
export function deveAbrirSite() {
  if (!abriuPeloIcone) return false;
  try {
    return localStorage.getItem(CLIENTE_ENTROU) !== null;
  } catch {
    return false;
  }
}
