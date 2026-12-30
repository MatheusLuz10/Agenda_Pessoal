import { useEffect, useState } from "react";

// Cadastros de motoboy novo que este aparelho já viu (0128): "Já vi" no aviso
// do topo ou abrir a tela Motoboys. Fica só no aparelho; não mexe no banco.

const CHAVE_VISTOS = "deusede:motoboys-novos-vistos";

export function lerVistos(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_VISTOS) ?? "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Marca estes cadastros como vistos neste aparelho (o aviso do topo some). */
export function marcarMotoboysVistos(ids: string[]) {
  if (!ids.length) return;
  try {
    const todos = [...new Set([...lerVistos(), ...ids])].slice(-200);
    localStorage.setItem(CHAVE_VISTOS, JSON.stringify(todos));
    window.dispatchEvent(new Event(CHAVE_VISTOS));
  } catch {
    /* sem armazenamento */
  }
}

export function useVistos(): string[] {
  const [vistos, setVistos] = useState(lerVistos);
  useEffect(() => {
    const atualizar = () => setVistos(lerVistos());
    window.addEventListener(CHAVE_VISTOS, atualizar);
    window.addEventListener("storage", atualizar);
    return () => {
      window.removeEventListener(CHAVE_VISTOS, atualizar);
      window.removeEventListener("storage", atualizar);
    };
  }, []);
  return vistos;
}
