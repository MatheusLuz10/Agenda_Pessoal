import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Bike } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { rota } from "@/modules/deu-sede/config/modules";
import { recarregarConsulta, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { MotoboysNovos } from "@/modules/deu-sede/data/avisos";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { marcarMotoboysVistos, useVistos } from "@/modules/deu-sede/data/motoboysVistos";
import { useSenha } from "@/modules/deu-sede/senha";

// ALERTA DE MOTOBOY NOVO (0128): topo da área ADM, só para administrador.
// Mostra quem se cadastrou pelo site e ainda espera aprovação. "Já vi" (ou
// abrir a tela Motoboys) esconde o aviso NESTE aparelho; a bolinha vermelha
// do menu "Motoboys" continua até aprovar ou recusar.

const CONFERIR_A_CADA_MS = 60_000;

export function AlertaMotoboyNovo() {
  const { operador, autorizador } = useSenha();
  const ehAdmin = operador?.papel === "admin" || !!autorizador;
  const { dados } = useConsulta<MotoboysNovos>("motoboys_novos", ehAdmin ? {} : null);
  const vistos = useVistos();

  // confere de novo a cada minuto com a tela aberta, para avisar na hora
  useEffect(() => {
    if (!ehAdmin) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) recarregarConsulta("motoboys_novos");
    }, CONFERIR_A_CADA_MS);
    return () => clearInterval(t);
  }, [ehAdmin]);

  const novos = (dados?.motoboys ?? []).filter((m) => !vistos.includes(m.id));
  if (!ehAdmin || !novos.length) return null;
  const um = novos.length === 1;
  return (
    <div role="alert" className="mb-4 flex gap-3 rounded-xl border-2 border-amarelo bg-amarelo/20 px-4 py-3 text-sm text-marrom">
      <Bike className="mt-0.5 size-6 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold">{um ? "Motoboy novo se cadastrou" : `${novos.length} motoboys novos se cadastraram`}</p>
        <ul className="mt-1 flex flex-col gap-0.5">
          {novos.map((m) => (
            <li key={m.id}>
              <strong>{m.nome}</strong>
              {m.bairro ? ` (${m.bairro})` : ""} · {dataHoraBR(m.criado_em)}
            </li>
          ))}
        </ul>
        <p className="mt-1">{um ? "Ele espera" : "Eles esperam"} a sua aprovação.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link to={rota("motoboys")} className="inline-flex h-9 items-center rounded-lg bg-verde px-3 font-semibold text-creme">
            Abrir Motoboys
          </Link>
          <Button size="sm" variant="contorno" onClick={() => marcarMotoboysVistos(novos.map((m) => m.id))}>
            Já vi
          </Button>
        </div>
      </div>
    </div>
  );
}
