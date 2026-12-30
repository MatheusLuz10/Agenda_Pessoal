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
