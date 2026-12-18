import type { ReactNode } from "react";
import { AlertTriangle, CircleCheck, Info, LoaderCircle, OctagonAlert, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PREFIXO_OFFLINE } from "@/modules/deu-sede/data/offline";
import { ehAlertaDeEmergencia, PREFIXO_EMERGENCIA } from "@/modules/deu-sede/domain/lucroMinimo";

type Tom = "info" | "sucesso" | "atencao" | "erro";

const tons: Record<Tom, { classe: string; icone: LucideIcon }> = {
  info: { classe: "border-linha bg-offwhite/70 text-verde", icone: Info },
  sucesso: { classe: "border-sucesso/30 bg-sucesso/10 text-sucesso", icone: CircleCheck },
  atencao: { classe: "border-amarelo/50 bg-amarelo/15 text-marrom", icone: AlertTriangle },
  erro: { classe: "border-perigo/30 bg-perigo/10 text-perigo", icone: XCircle },
};

export function Aviso({ tom = "info", children, className }: { tom?: Tom; children: ReactNode; className?: string }) {
  // "Sem internet: guardado neste aparelho…" não é erro: a ação vai ser enviada
  if (tom === "erro" && typeof children === "string" && children.startsWith(PREFIXO_OFFLINE)) tom = "atencao";
  // venda/preço sem lucro (0098): aviso de emergência em destaque, em qualquer tela
  if (ehAlertaDeEmergencia(children)) return <AlertaEmergencia className={className}>{children.slice(PREFIXO_EMERGENCIA.length).replace(/^:\s*/, "")}</AlertaEmergencia>;
  const { classe, icone: Icone } = tons[tom];
  return (
    <div role={tom === "erro" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm", classe, className)}>
      <Icone className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function AlertaEmergencia({ children, className, titulo = "Alerta de emergência" }: { children: ReactNode; className?: string; titulo?: string }) {
  return (
    <div role="alert" aria-live="assertive" className={cn("flex gap-3 rounded-xl border-2 border-perigo bg-perigo px-4 py-3.5 text-sm text-white shadow-lg", className)}>
      <OctagonAlert className="mt-0.5 size-6 shrink-0 animate-pulse" />
      <div className="min-w-0">
        <p className="text-base font-bold uppercase tracking-wide">{titulo}</p>
        <div className="mt-0.5 font-medium">{children}</div>
      </div>
    </div>
  );
}

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-texto-suave" role="status">
      <LoaderCircle className="size-5 animate-spin" /> {texto}
    </div>
  );
}

export function Vazio({ icone: Icone, titulo, children }: { icone: LucideIcon; titulo: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-linha px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-offwhite text-marrom">
        <Icone className="size-6" />
      </span>
      <p className="font-semibold text-verde">{titulo}</p>
      {children && <div className="max-w-sm text-sm text-texto-suave">{children}</div>}
    </div>
  );
}
