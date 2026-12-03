import { corrigirAoDigitar, corrigirTexto } from "@/lib/correcaoTexto";

// Liga a correção automática da escrita em TODOS os campos de texto do app
// (inclusive os que forem criados depois), sem mexer em cada tela:
//   * ao terminar uma palavra (espaço ou pontuação), corrige essa palavra;
//   * ao sair do campo, corrige o texto todo e tira espaços sobrando;
//   * liga a verificação ortográfica do navegador/teclado em português e a
//     letra maiúscula no começo da frase (teclado do celular).
// Fica de fora: senha, e-mail, telefone, números, datas, busca, códigos
// (campo com inputMode numérico) e qualquer campo com data-sem-correcao.

type Campo = HTMLInputElement | HTMLTextAreaElement;

const TIPOS_TEXTO = new Set(["text", ""]);
const MODOS_FORA = new Set(["numeric", "decimal", "tel", "email", "url", "search", "none"]);
const AUTOCOMPLETE_FORA = /email|username|password|tel|url|cc-|postal|one-time-code/;

function campoCorrigivel(el: EventTarget | null): Campo | null {
  if (el instanceof HTMLTextAreaElement) return el.readOnly || el.disabled || el.closest("[data-sem-correcao]") ? null : el;
  if (!(el instanceof HTMLInputElement)) return null;
  if (!TIPOS_TEXTO.has(el.type) || el.readOnly || el.disabled) return null;
  if (MODOS_FORA.has(el.inputMode)) return null;
  if (AUTOCOMPLETE_FORA.test(el.autocomplete || "")) return null;
  if (el.closest("[data-sem-correcao]")) return null;
  return el;
}

/** Troca o valor de um jeito que o React percebe (como se a pessoa digitasse). */
function trocarValor(el: Campo, valor: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, valor);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

let ligada = false;

export function ligarCorrecaoAutomatica() {
  if (ligada || typeof document === "undefined") return;
  ligada = true;

  document.addEventListener("focusin", (e) => {
    const el = campoCorrigivel(e.target);
    if (!el) return;
    el.spellcheck = true;
    if (!el.lang) el.lang = "pt-BR";
    if (!el.hasAttribute("autocorrect")) el.setAttribute("autocorrect", "on");
    // teclado do celular começa a frase com letra maiúscula
    if (!el.hasAttribute("autocapitalize")) el.setAttribute("autocapitalize", "sentences");
  });

  document.addEventListener("input", (e) => {
    const ie = e as InputEvent;
    if (!ie.isTrusted || ie.inputType !== "insertText" || !ie.data || !/[\s,.;:!?)]$/.test(ie.data)) return;
    const el = campoCorrigivel(e.target);
    if (!el || el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
    if (!corrigirAoDigitar(el.value, el.selectionStart)) return;
    // depois do React tratar a tecla
    queueMicrotask(() => {
      const atual = corrigirAoDigitar(el.value, el.selectionStart ?? el.value.length);
      if (!atual) return;
      trocarValor(el, atual.texto);
      el.setSelectionRange(atual.cursor, atual.cursor);
    });
  });

  document.addEventListener("focusout", (e) => {
    const el = campoCorrigivel(e.target);
    if (!el || !el.value) return;
    const novo = corrigirTexto(el.value, el instanceof HTMLTextAreaElement);
    if (novo !== el.value) trocarValor(el, novo);
  });
}
