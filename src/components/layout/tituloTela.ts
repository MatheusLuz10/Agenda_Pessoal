import { useEffect, useSyncExternalStore } from "react";

// Título da tela aberta, para a barra de cima do celular (formato de app).
// O PageHeader de cada tela informa o título; a barra mostra.
let titulo: string | null = null;
const ouvintes = new Set<() => void>();

function definir(t: string | null) {
  if (titulo === t) return;
  titulo = t;
  ouvintes.forEach((f) => f());
}

export function useTituloDaTela(): string | null {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => titulo,
    () => null,
  );
}

/** A tela diz qual é o título dela enquanto estiver aberta. */
export function useInformarTitulo(t: string) {
  useEffect(() => {
    definir(t);
    return () => definir(null);
  }, [t]);
}
