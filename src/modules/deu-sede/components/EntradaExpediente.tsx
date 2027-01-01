import { useEffect, useState } from "react";
import { LogIn, LogOut } from "lucide-react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useEnvio } from "@/modules/deu-sede/data/hooks";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import { dataCompleta, dataCurta, entradasDeHoje, horaComSegundos, horaDaEntrada, type DadosExpediente } from "@/modules/deu-sede/domain/expediente";
import { useSenha } from "@/modules/deu-sede/senha";

// No topo do PDV: a data e a hora de Brasília passando ao vivo e os botões
// "Iniciar dia" / "Finalizar dia" (0130). Só registra as horas: não lança nada
// no caixa nem mexe nas vendas. Início, fim e horas trabalhadas aparecem só no
// relatório (aba Vendas). Sem a 0130 no banco, os botões não aparecem.

export function RelogioPdv() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hidden text-right leading-tight sm:block" title="Horário de Brasília">
      <p className="text-lg font-bold tabular-nums text-verde">{horaComSegundos(agora)}</p>
      <p className="text-xs text-texto-suave">
        <span className="xl:hidden">{dataCurta(agora)}</span>
        <span className="hidden first-letter:uppercase xl:inline">{dataCompleta(agora)}</span>
      </p>
    </div>
  );
}

type NaFila = { dia: string; hora: string; acao: "iniciar" | "finalizar" };

export function BotoesDia() {
  const { dados } = useConsulta<DadosExpediente>("expediente_dados", {});
  const { operador } = useSenha();
  const { enviando, erro, enviar } = useEnvio();
  const [confirmarFim, setConfirmarFim] = useState(false);
  const [guardada, setGuardada] = useState<NaFila | null>(null);
  if (!dados) return null;

  const quem = operador?.nome ?? "";
  const naFila = guardada?.dia === dados.dia ? guardada : null;
  const inicioIso = entradasDeHoje(dados)[0]?.entrada_em;
  const iniciado = !!inicioIso || naFila?.acao === "iniciar";
  const finalizado = !!dados.fechado_em || naFila?.acao === "finalizar";

  const acao = (fn: "expediente_marcar" | "expediente_fechar") =>
    enviar(async () => {
      try {
        await executar(fn, { quem });
      } catch (e) {
        if (!(e instanceof PendenteOffline)) throw e;
        // sem internet: fica no aparelho e vai com a hora real
        setGuardada({ dia: dados.dia, hora: horaDaEntrada(new Date().toISOString()), acao: fn === "expediente_marcar" ? "iniciar" : "finalizar" });
      }
      setConfirmarFim(false);
    });

  if (finalizado) return null;

  return (
    <>
      {!iniciado ? (
        <Button className="h-10" data-principal disabled={enviando} onClick={() => void acao("expediente_marcar")} title="Guardar a hora em que o dia começou">
          <LogIn className="size-5" /> <span className="hidden sm:inline">{enviando ? "Iniciando..." : "Iniciar dia"}</span>
        </Button>
      ) : (
        <Button variant="contorno" className="h-10" disabled={enviando} onClick={() => setConfirmarFim(true)} title={inicioIso ? `Dia iniciado às ${horaDaEntrada(inicioIso)}` : "Dia iniciado"}>
          <LogOut className="size-5" /> <span className="hidden sm:inline">Finalizar dia</span>
        </Button>
      )}

      {confirmarFim && (
        <Dialogo aberto titulo="Finalizar o dia agora?" aoFechar={() => setConfirmarFim(false)}>
          <div className="grid gap-3">
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <p className="text-sm text-texto-suave">
              {inicioIso ? `Dia iniciado às ${horaDaEntrada(inicioIso)}. ` : ""}Depois de finalizar não dá para trocar a hora. Não mexe no caixa.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="contorno" className="min-h-12" disabled={enviando} onClick={() => setConfirmarFim(false)}>
                Voltar
              </Button>
              <Button className="min-h-12" data-principal disabled={enviando} onClick={() => void acao("expediente_fechar")}>
                {enviando ? "Finalizando..." : "Finalizar dia"}
              </Button>
            </div>
          </div>
        </Dialogo>
      )}
      {erro && !confirmarFim && <span className="sr-only">{erro}</span>}
    </>
  );
}
