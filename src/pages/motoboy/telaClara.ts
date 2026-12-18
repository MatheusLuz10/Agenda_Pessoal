import { useEffect } from "react";

/** Telas públicas do motoboy: sempre claras (como o site) e com título na aba. */
export function useTelaClara(titulo: string) {
  useEffect(() => {
    document.title = titulo;
    const html = document.documentElement;
    const escuro = html.classList.contains("dark");
    html.classList.remove("dark");
    return () => {
      if (escuro) html.classList.add("dark");
    };
  }, [titulo]);
}
