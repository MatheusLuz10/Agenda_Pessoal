import { useState } from "react";
import { Gift, TrendingUp, Undo2 } from "lucide-react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar } from "@/modules/deu-sede/data/cliente";
import type { Caixinha } from "@/modules/deu-sede/domain/caixinha";
import { folgaDoGiro, type PlanoCaixinha, type UsoCaixinha } from "@/modules/deu-sede/domain/caixinhaPlano";
import { dataBR, dataHoraBR, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";

// Segunda parte das Caixinhas (0110). Nada daqui lança no caixa: o dinheiro
// já saiu do caixa quando foi retirado para a caixinha.

export type Gravar = (acao: () => Promise<unknown>, sucesso: string) => Promise<void>;

/** Prêmio do trimestre: metade do lucro guardado. */
export function Premio({ p, ocupado, gravar, quem }: { p: PlanoCaixinha["premio"]; ocupado: boolean; gravar: Gravar; quem: string }) {
  const pode = p.liberado && p.tirado === null && p.valor > 0;
  return (
    <Card className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
      <Gift className="size-8 shrink-0 text-verde" />
      <div className="min-w-0 flex-1 basis-52">
        <h2 className="text-base font-semibold text-verde">Prêmio do trimestre</h2>
        {pode ? (
          <p className="text-sm text-texto-suave">
            Metade do lucro guardado: <strong className="text-verde tabular-nums">{moeda(p.valor)}</strong>. A outra metade fica de reserva.
          </p>
        ) : (
          <p className="text-sm text-texto-suave">
            {p.tirado !== null ? `Você já tirou ${moeda(p.tirado)} neste trimestre. ` : ""}
            Próximo em {dataBR(p.proximo)}: metade do lucro que estiver guardado.
          </p>
        )}
      </div>
      {pode && (
        <Button
          className="min-h-11"
          disabled={ocupado}
          onClick={() => {
            if (window.confirm(`Tirar o prêmio de ${moeda(p.valor)} da caixinha Lucro?`))
              void gravar(() => executar("caixinha_usar", { chave: crypto.randomUUID(), tipo: "premio", valor: p.valor, quem }), `Prêmio de ${moeda(p.valor)} tirado da caixinha Lucro. Parabéns!`);
          }}
        >
          Tirei o prêmio
        </Button>
      )}
    </Card>
  );
}

/** Lucro subindo aos poucos, um degrau por trimestre. */
export function Subida({ d, ocupado, gravar }: { d: PlanoCaixinha; ocupado: boolean; gravar: Gravar }) {
  const [passo, setPasso] = useState(paraCampo(d.plano.passo));
  const [teto, setTeto] = useState(paraCampo(d.plano.teto));
  const folga = folgaDoGiro(d.giro);
  const valores = { passo: lerDecimal(passo), teto: lerDecimal(teto) };
  const mudou = valores.passo !== d.plano.passo || valores.teto !== d.plano.teto;
  const salvar = (extra: object, sucesso: string) => gravar(() => executar("caixinha_plano_salvar", { ativa: d.plano.ativa, ...valores, ...extra }), sucesso);
  return (
    <Card className="grid gap-3 p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-verde">
            <TrendingUp className="size-5" /> Lucro subindo aos poucos
          </h2>
          <p className="text-texto-suave">Sobe sozinho no começo de cada trimestre.</p>
        </div>
        <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => void salvar({ ativa: !d.plano.ativa }, d.plano.ativa ? "Subida desligada. O lucro fica no percentual de hoje." : "Subida ligada.")}>
          {d.plano.ativa ? "Desligar" : "Ligar"}
        </Button>
      </div>
      {d.plano.ativa && d.plano.degraus.length > 0 && (
        <ol className="flex flex-wrap gap-2">
          {d.plano.degraus.map((x, i) => (
            <li key={x.dia} className={cn("rounded-xl border px-3 py-2", i === 0 ? "border-verde" : "border-linha")}>
              <span className="block text-lg font-semibold text-verde tabular-nums">{numero(x.percentual, 2)}%</span>
              <span className="block text-xs text-texto-suave tabular-nums">{dataBR(x.dia)}</span>
            </li>
          ))}
        </ol>
      )}
      {d.plano.ativa && !d.plano.degraus.length && <p className="text-texto-suave">O lucro já chegou no limite de {numero(d.plano.teto, 2)}%.</p>}
      {!d.plano.ativa && <p className="text-texto-suave">Desligada: o lucro não sobe sozinho.</p>}
      {d.giro.vendas > 0 && (
        <Aviso tom={folga < 0 ? "atencao" : "sucesso"}>
          Últimos 30 dias: vendeu {moeda(d.giro.vendas)} e comprou {moeda(d.giro.compras)} de mercadoria.{" "}
          {folga < 0 ? `Tirando as caixinhas, faltaram ${moeda(-folga)}. Melhor adiar a subida.` : `Tirando as caixinhas, sobraram ${moeda(folga)}.`}
        </Aviso>
      )}
      {d.plano.ativa && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid w-28 gap-1">
            <span className="font-medium text-verde">Sobe (%)</span>
            <Input inputMode="decimal" value={passo} onChange={(e) => setPasso(e.target.value)} />
          </label>
          <label className="grid w-28 gap-1">
            <span className="font-medium text-verde">Até (%)</span>
            <Input inputMode="decimal" value={teto} onChange={(e) => setTeto(e.target.value)} />
          </label>
          <Button variant="contorno" className="min-h-11" disabled={ocupado || !mudou || valores.passo === null || valores.teto === null} onClick={() => void salvar({}, "Subida salva.")}>
            Salvar
          </Button>
          {d.plano.degraus.length > 0 && (
            <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => void salvar({ adiar: true }, "Subida adiada em 3 meses.")}>
              Adiar 3 meses
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

/** "Usei": paguei uma conta com o dinheiro da caixinha. */
export function UsarDialogo({ caixinha, guardado, ocupado, aoFechar, gravar, quem }: { caixinha: Caixinha; guardado: number; ocupado: boolean; aoFechar: () => void; gravar: Gravar; quem: string }) {
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const v = lerDecimal(valor);
  const ok = v !== null && v > 0 && v <= guardado && descricao.trim() !== "";
  return (
    <Dialogo aberto titulo={`Usei da caixinha ${caixinha.nome}`} aoFechar={aoFechar}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          aoFechar();
          void gravar(() => executar("caixinha_usar", { chave: crypto.randomUUID(), tipo: "uso", caixinha: caixinha.id, valor: v, descricao, quem }), `Anotado: ${moeda(v)} usados da caixinha ${caixinha.nome}.`);
        }}
      >
        <p className="text-sm text-texto-suave">
          Tem {moeda(guardado)} guardados. Não lance esta conta no caixa: o dinheiro já saiu de lá.
        </p>
        <Campo rotulo="Valor">{(id) => <Input id={id} inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />}</Campo>
        <Campo rotulo="Com o quê?">{(id) => <Input id={id} maxLength={120} placeholder="Ex.: aluguel de janeiro" value={descricao} onChange={(e) => setDescricao(e.target.value)} />}</Campo>
        {v !== null && v > guardado && <Aviso tom="erro">A caixinha tem só {moeda(guardado)}.</Aviso>}
        <Button type="submit" className="min-h-11" disabled={ocupado || !ok}>
          Anotar
        </Button>
      </form>
    </Dialogo>
  );
}

export function Usos({ usos, ocupado, desfazer }: { usos: UsoCaixinha[]; ocupado: boolean; desfazer: (u: UsoCaixinha) => void }) {
  if (!usos.length) return null;
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 text-base font-semibold text-verde">O que saiu das caixinhas</h2>
      <ul className="grid gap-1.5">
        {usos.map((u) => (
          <li key={u.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", u.desfeito && "opacity-60")}>
            <span className="min-w-0 flex-1">
              <span className={cn("font-medium text-verde tabular-nums", u.desfeito && "line-through")}>
                {u.descricao} · {moeda(u.valor)}
              </span>
              <span className="block text-xs text-texto-suave">
                {u.nome} · {dataHoraBR(u.criado_em)}
              </span>
            </span>
            {u.desfeito ? (
              <Badge>desfeito</Badge>
            ) : (
              <button type="button" disabled={ocupado} aria-label={`Desfazer ${u.descricao}, ${moeda(u.valor)}`} title="Desfazer" onClick={() => desfazer(u)} className="flex size-11 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite">
                <Undo2 className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
