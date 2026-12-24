import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { moverMesa } from "@/modules/deu-sede/domain/comandas";

// ORGANIZAR MESAS (0107): arrastar e soltar com o dedo (celular/tablet) ou
// com o mouse. Usa os eventos de "pointer", que valem para os dois.
// Enquanto arrasta, as outras mesas abrem espaço na hora; ao soltar, chama
// aoSoltar com a ordem nova (quem chama guarda no banco).
// Pelo teclado: setas movem a mesa uma casa.

/** o que rola a tela por trás da grade (a página ou uma caixa com rolagem) */
function rolavel(el: Element | null): Element {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

export function useArrastarMesas(ordem: number[], aoSoltar: (nova: number[]) => void) {
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [previa, setPrevia] = useState<number[] | null>(null);
  const lista = previa ?? ordem;
  const atual = useRef<{ mesa: number; inicial: number[]; lista: number[]; x: number; y: number; caixa: Element; timer: number; soltar: () => void } | null>(null);

  // perto da beirada da tela, rola sozinho (para levar a mesa lá para baixo)
  function rolarSePerto() {
    const a = atual.current;
    if (!a) return;
    const topo = a.caixa === document.scrollingElement || a.caixa === document.documentElement ? 0 : a.caixa.getBoundingClientRect().top;
    const fundo = a.caixa === document.scrollingElement || a.caixa === document.documentElement ? window.innerHeight : a.caixa.getBoundingClientRect().bottom;
    const passo = a.y < topo + 70 ? -14 : a.y > fundo - 70 ? 14 : 0;
    if (passo) {
      a.caixa.scrollBy(0, passo);
      mirar(a.x, a.y);
    }
  }

  function mirar(x: number, y: number) {
    const a = atual.current;
    if (!a) return;
    const alvo = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-mesa]");
    const mesaAlvo = Number(alvo?.dataset.mesa);
    if (!mesaAlvo || mesaAlvo === a.mesa) return;
    const nova = moverMesa(a.lista, a.mesa, a.lista.indexOf(mesaAlvo));
    if (nova !== a.lista) {
      a.lista = nova;
      setPrevia(nova);
    }
  }

  function terminar(salvar: boolean) {
    const a = atual.current;
    if (!a) return;
    window.clearInterval(a.timer);
    a.soltar();
    atual.current = null;
    setArrastando(null);
    setPrevia(null);
    if (salvar && a.lista.some((m, i) => m !== a.inicial[i])) aoSoltar(a.lista);
  }

  // saiu da tela no meio do arraste: não deixa o timer rodando
  useEffect(
    () => () => {
      if (atual.current) {
        window.clearInterval(atual.current.timer);
        atual.current.soltar();
      }
    },
    [],
  );

  function props(mesa: number) {
    return {
      "data-mesa": mesa,
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (atual.current) terminar(false);
        e.preventDefault();
        // o resto do arraste é ouvido na janela: enquanto as mesas trocam de
        // lugar na tela, o botão que está sendo arrastado também muda de lugar
        const id = e.pointerId;
        const mover = (ev: globalThis.PointerEvent) => {
          const a = atual.current;
          if (!a || ev.pointerId !== id) return;
          a.x = ev.clientX;
          a.y = ev.clientY;
          mirar(ev.clientX, ev.clientY);
        };
        const soltou = (ev: globalThis.PointerEvent) => ev.pointerId === id && terminar(true);
        const cancelou = (ev: globalThis.PointerEvent) => ev.pointerId === id && terminar(false);
        window.addEventListener("pointermove", mover);
        window.addEventListener("pointerup", soltou);
        window.addEventListener("pointercancel", cancelou);
        atual.current = {
          mesa,
          inicial: lista,
          lista,
          x: e.clientX,
          y: e.clientY,
          caixa: rolavel(e.currentTarget),
          timer: window.setInterval(rolarSePerto, 16),
          soltar: () => {
            window.removeEventListener("pointermove", mover);
            window.removeEventListener("pointerup", soltou);
            window.removeEventListener("pointercancel", cancelou);
          },
        };
        setArrastando(mesa);
      },
      onKeyDown(e: KeyboardEvent<HTMLElement>) {
        const passo = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
        if (!passo || atual.current) return;
        e.preventDefault();
        const i = lista.indexOf(mesa);
        const nova = moverMesa(lista, mesa, i + passo);
        if (nova !== lista) aoSoltar(nova);
      },
    };
  }

  return { lista, arrastando, props };
}
