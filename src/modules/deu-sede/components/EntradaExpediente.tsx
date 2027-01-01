import { useState } from "react";
import { Clock, LogIn } from "lucide-react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useEnvio } from "@/modules/deu-sede/data/hooks";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import { devePerguntar, entradasDeHoje, formasComValor, horaDaEntrada, type DadosExpediente, type VendasDoDia } from "@/modules/deu-sede/domain/expediente";
import { dataBR, moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// ABRIR O DIA (0130): ao abrir o PDV, abrir o dia (marcar a entrada) ou só entrar.
// O relógio no topo mostra a hora de hoje, abre depois, lista os dias e
// (fora da atendente) o fluxo de vendas desde a abertura.
// Sem a 0130 no banco, nada aparece e o PDV funciona como antes.

const CHAVE_DISPENSADO = "deusede:expediente-dispensado";

function lerDispensado(): string | null {
  try {
    return sessionStorage.getItem(CHAVE_DISPENSADO);
  } catch {
    return null;
  }
}

function FluxoVendas({ v }: { v: VendasDoDia }) {
  const formas = formasComValor(v);
  const maior = Math.max(1, ...v.por_hora.map((h) => Number(h.total)));
  return (
    <section className="grid gap-3 rounded-xl border border-linha p-3">
      <p className="text-sm text-texto-suave">Vendas desde as {horaDaEntrada(v.inicio)}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="text-xs text-texto-suave">Vendas</p>
          <p className="text-2xl font-bold tabular-nums text-verde">{v.qtd}</p>
        </div>
        <div>
          <p className="text-xs text-texto-suave">Total</p>
          <p className="text-2xl font-bold tabular-nums text-verde">{moeda(v.total)}</p>
        </div>
      </div>
      {formas.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {formas.map((f) => (
            <li key={f.nome} className="flex justify-between">
              <span>{f.nome}</span>
              <strong className="tabular-nums">{moeda(f.valor)}</strong>
            </li>
          ))}
        </ul>
      )}
      {v.por_hora.length > 0 && (
        <ul className="grid gap-1 text-sm" aria-label="Vendas por hora">
          {v.por_hora.map((h) => (
            <li key={h.hora} className="grid grid-cols-[3rem_1fr_auto] items-center gap-2">
              <span className="tabular-nums text-texto-suave">{String(h.hora).padStart(2, "0")}h</span>
              <span className="h-2 rounded bg-amarelo" style={{ width: `${Math.max(4, (Number(h.total) / maior) * 100)}%` }} />
              <span className="tabular-nums">
                {h.qtd} · {moeda(h.total)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {v.ultima_venda_em && <p className="text-xs text-texto-suave">Última venda às {horaDaEntrada(v.ultima_venda_em)}</p>}
    </section>
  );
}

export function EntradaExpediente({ verVendas = false }: { verVendas?: boolean }) {
  const { dados } = useConsulta<DadosExpediente>("expediente_dados", {});
  const { operador } = useSenha();
  const { enviando, erro, enviar } = useEnvio();
  const [dispensado, setDispensado] = useState(lerDispensado);
  const [aberto, setAberto] = useState(false);
  const [guardada, setGuardada] = useState<{ dia: string; hora: string; quem: string } | null>(null);
  if (!dados) return null;

  const quem = operador?.nome ?? "";
  const hoje = entradasDeHoje(dados);
  // marcada sem internet: ainda não voltou do banco
  const naFila = guardada?.dia === dados.dia ? guardada : null;
  const primeira = hoje[0] ? horaDaEntrada(hoje[0].entrada_em) : naFila?.hora;
  const jaMarquei = hoje.some((e) => e.quem === quem) || naFila?.quem === quem;
  const perguntar = !naFila && devePerguntar(dados, dispensado);

  function dispensar() {
    setDispensado(dados!.dia);
    try {
      sessionStorage.setItem(CHAVE_DISPENSADO, dados!.dia);
    } catch {
      /* sem armazenamento: vale enquanto a tela estiver aberta */
    }
  }

  const marcar = () =>
    enviar(async () => {
      try {
        await executar("expediente_marcar", { quem });
      } catch (e) {
        if (!(e instanceof PendenteOffline)) throw e;
        setGuardada({ dia: dados.dia, hora: horaDaEntrada(new Date().toISOString()), quem });
      }
    });

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        title="Abrir o dia e ver as vendas"
        aria-label={primeira ? `Dia aberto às ${primeira}` : "Abrir o dia"}
        className={cn("flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-linha bg-superficie px-2 text-sm font-semibold hover:bg-offwhite", primeira ? "text-verde" : "text-texto-suave")}
      >
        <Clock className="size-5" />
        {primeira && <span className="hidden tabular-nums sm:inline">{primeira}</span>}
      </button>

      {perguntar && !aberto && (
        <Dialogo aberto titulo="Vai abrir o dia?" aoFechar={dispensar}>
          <div className="grid gap-3">
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <Button className="min-h-14 text-base" data-principal disabled={enviando} onClick={() => void marcar()}>
              <LogIn className="size-5" /> {enviando ? "Abrindo..." : "Abrir o dia agora"}
            </Button>
            <Button variant="contorno" className="min-h-14 text-base" disabled={enviando} onClick={dispensar}>
              Só entrar no PDV
            </Button>
            <p className="text-center text-sm text-texto-suave">Dá para abrir depois, no relógio do topo.</p>
          </div>
        </Dialogo>
      )}

      {aberto && (
        <Dialogo aberto titulo={primeira ? `Dia aberto às ${primeira}` : "Abrir o dia"} aoFechar={() => setAberto(false)}>
          <div className="grid gap-4">
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            {naFila && <Aviso tom="atencao">Abertura das {naFila.hora} guardada neste aparelho. Vai sozinha quando a internet voltar.</Aviso>}
            {!jaMarquei && (
              <Button className="min-h-12" data-principal disabled={enviando} onClick={() => void marcar()}>
                <LogIn className="size-5" /> {enviando ? "Abrindo..." : quem ? `Marcar entrada de ${quem}` : "Abrir o dia agora"}
              </Button>
            )}
            {verVendas && dados.vendas && <FluxoVendas v={dados.vendas} />}
            {dados.dias.length === 0 ? (
              <p className="text-sm text-texto-suave">Nenhum dia aberto ainda.</p>
            ) : (
              <ul className="divide-y divide-linha">
                {dados.dias.map((d) => (
                  <li key={d.dia} className="flex items-start justify-between gap-4 py-2.5">
                    <span className="font-medium text-verde">{d.dia === dados.dia ? "Hoje" : dataBR(d.dia)}</span>
                    <span className="grid gap-0.5 text-right text-sm">
                      {d.entradas.map((e) => (
                        <span key={e.quem}>
                          <strong className="text-verde tabular-nums">{horaDaEntrada(e.entrada_em)}</strong>
                          {e.quem && <span className="text-texto-suave"> · {e.quem}</span>}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Dialogo>
      )}
    </>
  );
}
