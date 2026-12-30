// ENTRADA DO SITE (pedido do dono em 29/12): "Você tem mais de 18 anos?".
// Vale enquanto a aba está aberta; ao abrir o site de novo, pergunta outra vez.
const CHAVE = "deusede.site.maior18";

export function lerMaiorDeIdade(): boolean {
  try {
    return sessionStorage.getItem(CHAVE) === "sim";
  } catch {
    return false;
  }
}

export function guardarMaiorDeIdade() {
  try {
    sessionStorage.setItem(CHAVE, "sim");
  } catch {
    /* sem armazenamento: vale enquanto a página está aberta */
  }
}
