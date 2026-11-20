import { CircleAlert } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { textoAviso, useAvisos, type Avisos } from "@/modules/deu-sede/data/avisos";

// No topo da tela que tem a bolinha vermelha no menu: diz o que ela está
// avisando e, quando dá, mostra só esses itens. Some quando resolve.
export function AvisoDaAba({ chave, aoMostrar, mostrando }: { chave: keyof Avisos; aoMostrar?: () => void; mostrando?: boolean }) {
  const avisos = useAvisos();
  const n = Number(avisos[chave] ?? 0);
  if (!n) return null;
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
      <span className="size-2.5 shrink-0 rounded-full bg-red-500 ring-2 ring-red-500/25" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">
        <CircleAlert className="mr-1 inline size-4 align-[-3px]" />
        {textoAviso(chave, n)}. A bolinha some quando resolver.
      </span>
      {aoMostrar && !mostrando && (
        <Button size="sm" variant="contorno" onClick={aoMostrar}>
          Mostrar quais
        </Button>
      )}
    </div>
  );
}
