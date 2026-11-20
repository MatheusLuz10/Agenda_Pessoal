import type { ReactNode } from "react";
import { useInformarTitulo } from "@/components/layout/tituloTela";

// No computador: título grande, explicação e botões. No celular (formato de
// app): o título vai para a barra de cima, a explicação some e os botões
// ficam numa linha que rola para o lado.
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  useInformarTitulo(title);
  return (
    <div className={actions ? "mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:mb-6" : "mb-0 lg:mb-6"}>
      <div className="hidden min-w-0 lg:block">
        <h1 className="text-2xl font-bold tracking-tight text-verde sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-texto-suave sm:text-base">{description}</p>}
      </div>
      {actions && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&>*]:shrink-0">{actions}</div>
      )}
    </div>
  );
}
