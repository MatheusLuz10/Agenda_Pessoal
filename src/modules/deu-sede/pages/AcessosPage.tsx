import { useState } from "react";
import { Bike, Eye, Lock, ShoppingBag, Users, type LucideIcon } from "lucide-react";
import { FiltroPeriodo } from "@/modules/deu-sede/components/FiltroPeriodo";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { periodoDoAtalho, type Periodo } from "@/modules/deu-sede/domain/periodo";
import { cn } from "@/lib/utils";

// ACESSOS (0125): quem abriu o site, as entregas e a administração.

type Tipo = "cliente" | "visitante" | "motoboy" | "administracao";
interface Dados {
  totais: { clientes: number; motoboys: number; visitantes: number; administracao: number };
  acessos: { id: string; tipo: Tipo; nome: string | null; quando: string }[];
}

const TIPOS: { tipo: Tipo; total: keyof Dados["totais"]; rotulo: string; texto: string; icone: LucideIcon }[] = [
  { tipo: "cliente", total: "clientes", rotulo: "Clientes", texto: "abriu o site", icone: ShoppingBag },
  { tipo: "visitante", total: "visitantes", rotulo: "Visitas sem cadastro", texto: "abriu o site", icone: Eye },
  { tipo: "motoboy", total: "motoboys", rotulo: "Motoboys", texto: "abriu as entregas", icone: Bike },
  { tipo: "administracao", total: "administracao", rotulo: "Entradas na administração", texto: "entrou na administração", icone: Lock },
];

export function AcessosPage() {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("hoje"));
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const { dados, erro } = useConsulta<Dados>("acessos_listar", { de: periodo.de, ate: periodo.ate, tipo: tipo ?? undefined });
  return (
    <>
      <PageHeader title="Acessos" description="Quem abriu o site, as entregas e a administração." />
      <div className="grid gap-4">
        <FiltroPeriodo valor={periodo} aoMudar={setPeriodo} comHoje />
        {erro && <Aviso tom={dados ? "atencao" : "erro"}>{erro}</Aviso>}
        {!dados && !erro && <Carregando />}
        {dados && (
          <>
            {/* tocar num quadro mostra só aquele grupo; tocar de novo volta tudo */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {TIPOS.map((t) => (
                <button
                  key={t.tipo}
                  type="button"
                  aria-pressed={tipo === t.tipo}
                  onClick={() => setTipo((v) => (v === t.tipo ? null : t.tipo))}
                  className={cn("grid gap-1 rounded-xl border p-3 text-left", tipo === t.tipo ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                >
                  <span className="flex items-center gap-1.5 text-sm">
                    <t.icone className="size-4 shrink-0" /> {t.rotulo}
                  </span>
                  <strong className="text-2xl tabular-nums">{dados.totais[t.total]}</strong>
                </button>
              ))}
            </div>
            <Card className="grid gap-3 p-4">
              {dados.acessos.length === 0 ? (
                <Vazio icone={Users} titulo="Nenhum acesso">
                  Ninguém entrou neste período.
                </Vazio>
              ) : (
                <ul className="grid gap-1.5">
                  {dados.acessos.map((a) => {
                    const t = TIPOS.find((x) => x.tipo === a.tipo)!;
                    return (
                      <li key={a.id} className="flex items-center gap-3 rounded-xl border border-linha px-3 py-2 text-sm">
                        <t.icone className="size-5 shrink-0 text-texto-suave" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-verde">
                            <strong>{a.nome ?? "Visitante sem cadastro"}</strong> {t.texto}
                          </span>
                          <span className="block text-xs text-texto-suave">{dataHoraBR(a.quando)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {dados.acessos.length >= 300 && <p className="text-xs text-texto-suave">Mostrando os 300 mais recentes. Diminua o período para ver o resto.</p>}
            </Card>
            <p className="text-xs text-texto-suave">A mesma pessoa conta uma vez a cada 10 minutos. Os acessos do site contam a partir de 30/12/2026.</p>
          </>
        )}
      </div>
    </>
  );
}
