import { FUSO_LOJA, hojeISO } from "@/modules/deu-sede/domain/formatos";
import { useState, useSyncExternalStore } from "react";
import { CloudOff, RefreshCw, TriangleAlert, Trash2, UploadCloud } from "lucide-react";
import { filaOffline } from "@/modules/deu-sede/data/cliente";
import type { EstadoOffline, ItemFila } from "@/modules/deu-sede/data/offline";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { cn } from "@/lib/utils";

const VAZIO: EstadoOffline = { online: true, sincronizando: false, pendentes: [], recusados: [], dadosDe: null, ultimoEnvio: null };
const nada = () => () => undefined;

function useEstadoOffline(): EstadoOffline {
  return useSyncExternalStore(filaOffline?.assinar ?? nada, filaOffline?.ler ?? (() => VAZIO));
}

const hora = (ms: number) => {
  const d = new Date(ms);
  const mesmoDia = hojeISO(d) === hojeISO();
  const h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO_LOJA });
  return mesmoDia ? `de hoje, ${h}` : `de ${d.toLocaleDateString("pt-BR", { timeZone: FUSO_LOJA })} ${h}`;
};
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: FUSO_LOJA });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Faixa do modo offline: sem internet, enviando, ações esperando envio e
 * ações que o banco recusou (com a lista para tentar de novo ou descartar).
 * Não aparece quando está tudo em dia.
 */
export function StatusOffline({ compacto }: { compacto?: boolean }) {
  const e = useEstadoOffline();
  const [aberto, setAberto] = useState(false);
  if (!filaOffline) return null;
  const nPend = e.pendentes.length;
  const nRec = e.recusados.length;
  if (e.online && !nPend && !nRec && e.dadosDe === null) return null;

  let tom = "border-amarelo/40 bg-amarelo/15 text-marrom";
  let icone = <CloudOff className="size-4 shrink-0" />;
  let texto: React.ReactNode;
  if (!e.online) {
    texto = (
      <>
        <strong>Sem internet.</strong> {e.dadosDe !== null && `Mostrando os dados guardados ${hora(e.dadosDe)}. `}
        O que você fizer fica guardado neste aparelho e é enviado sozinho quando a internet voltar.
        {nPend > 0 && <strong> {plural(nPend, "ação esperando", "ações esperando")} envio.</strong>}
      </>
    );
  } else if (e.sincronizando) {
    icone = <RefreshCw className="size-4 shrink-0 animate-spin" />;
    texto = <>Enviando {plural(nPend, "ação feita", "ações feitas")} sem internet…</>;
  } else if (nPend) {
    icone = <UploadCloud className="size-4 shrink-0" />;
    texto = <>{plural(nPend, "ação esperando", "ações esperando")} envio.</>;
  } else if (e.dadosDe !== null) {
    texto = <>Mostrando dados guardados {hora(e.dadosDe)}. Atualizando…</>;
  }
  if (nRec) tom = "border-perigo/30 bg-perigo/10 text-perigo";

  return (
    <>
      <div
        role="status"
        className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-xs sm:text-sm", tom, compacto && "rounded-xl border")}
      >
        <span className="flex min-w-0 flex-1 items-start gap-2">
          {nRec ? <TriangleAlert className="size-4 shrink-0" /> : icone}
          <span className="min-w-0">
            {texto}
            {nRec > 0 && (
              <>
                {texto ? " " : ""}
                <strong>{plural(nRec, "ação não foi aceita", "ações não foram aceitas")} pelo sistema.</strong>
              </>
            )}
          </span>
        </span>
        <span className="flex shrink-0 gap-2">
          {e.online && nPend > 0 && !e.sincronizando && (
            <button type="button" className="font-semibold underline" onClick={() => void filaOffline!.sincronizar()}>
              Enviar agora
            </button>
          )}
          {(nPend > 0 || nRec > 0) && (
            <button type="button" className="font-semibold underline" onClick={() => setAberto(true)}>
              Ver
            </button>
          )}
        </span>
      </div>
      <Pendencias aberto={aberto} aoFechar={() => setAberto(false)} estado={e} />
    </>
  );
}

function Pendencias({ aberto, aoFechar, estado }: { aberto: boolean; aoFechar: () => void; estado: EstadoOffline }) {
  const [descartar, setDescartar] = useState<ItemFila | null>(null);
  return (
    <Dialogo
      aberto={aberto}
      titulo="Ações feitas sem internet"
      aoFechar={aoFechar}
      rodape={
        <Button variant="contorno" onClick={aoFechar}>
          Fechar
        </Button>
      }
    >
      {estado.recusados.length > 0 && (
        <section className="mb-4">
          <h3 className="mb-1 font-semibold text-perigo">Não aceitas pelo sistema</h3>
          <p className="mb-2 text-sm text-texto-suave">
            Foram feitas sem internet, mas o sistema não aceitou na hora de enviar. Corrija o motivo (ex.: dar entrada no
            estoque) e toque em "Tentar de novo".
          </p>
          <ul className="flex flex-col gap-2">
            {estado.recusados.map((i) => (
              <li key={i.chave} className="rounded-xl border border-perigo/30 bg-perigo/5 p-3 text-sm">
                <p className="font-semibold text-verde">{i.rotulo}</p>
                <p className="text-xs text-texto-suave">Feita em {quando(i.feito_em)}</p>
                <p className="mt-1 text-perigo">{i.erro}</p>
                {descartar?.chave === i.chave ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-texto">Descartar mesmo? Ela não será registrada.</span>
                    <Button
                      size="sm"
                      variant="perigo"
                      onClick={() => {
                        void filaOffline!.descartar(i.chave);
                        setDescartar(null);
                      }}
                    >
                      Sim, descartar
                    </Button>
                    <Button size="sm" variant="contorno" onClick={() => setDescartar(null)}>
                      Não
                    </Button>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void filaOffline!.tentarDeNovo(i.chave)} disabled={!estado.online}>
                      <RefreshCw className="size-4" /> Tentar de novo
                    </Button>
                    <Button size="sm" variant="contorno" onClick={() => setDescartar(i)}>
                      <Trash2 className="size-4" /> Descartar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {estado.pendentes.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold text-verde">Esperando envio</h3>
          <p className="mb-2 text-sm text-texto-suave">
            Serão enviadas na ordem, sozinhas, assim que houver internet. As telas mostram os dados de antes delas (as vendas
            já descontam o estoque).
          </p>
          <ul className="flex flex-col gap-1.5">
            {estado.pendentes.map((i) => (
              <li key={i.chave} className="flex items-baseline justify-between gap-3 rounded-lg bg-offwhite/70 px-3 py-2 text-sm">
                <span className="min-w-0 break-words text-verde">{i.rotulo}</span>
                <span className="shrink-0 text-xs text-texto-suave">{quando(i.feito_em)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!estado.pendentes.length && !estado.recusados.length && <p className="text-sm text-texto-suave">Nada esperando envio.</p>}
    </Dialogo>
  );
}
