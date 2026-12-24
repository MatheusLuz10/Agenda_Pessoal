import { useEffect } from "react";

// Usado no descanso do PDV e na aba Play (TV da loja).

/** Mantém a tela acesa enquanto o componente está na tela. */
export function useTelaAcesa() {
  useEffect(() => {
    type Trava = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Trava> } }).wakeLock;
    if (!wl) return;
    let trava: Trava | null = null;
    let ativo = true;
    const pedir = async () => {
      if (!ativo || document.visibilityState !== "visible") return;
      try {
        trava = await wl.request("screen");
      } catch {
        /* navegador recusou (ex.: bateria fraca) */
      }
    };
    void pedir();
    // a trava cai quando troca de aba/app: pede de novo ao voltar
    const aoVoltar = () => void pedir();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ativo = false;
      document.removeEventListener("visibilitychange", aoVoltar);
      void trava?.release().catch(() => {});
    };
  }, []);
}
