import { useState } from "react";
import { Check, ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Select } from "@/modules/deu-sede/components/ui/input";
import { executar, GravacaoNaoAutorizada, useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataBR, dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { contar, DIAS, periodoDaHora, PERIODOS, type DadosRotinas, type ItemRotina, type PeriodoRotina } from "@/modules/deu-sede/domain/rotinas";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// ROTINAS (0111): o que fazer em cada parte do dia. Zera sozinha às 6h.

export function RotinasPage() {
  const { dados, erro } = useConsulta<DadosRotinas>("rotinas_dados", {});
  return (
    <>
      <PageHeader title="Rotinas" description="O que fazer em cada parte do dia." />
      {dados ? <Lista d={dados} /> : erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
    </>
  );
}

function Lista({ d }: { d: DadosRotinas }) {
  const { operador } = useSenha();
  const [periodo, setPeriodo] = useState<PeriodoRotina>(() => periodoDaHora(Number(d.hora)));
  const [editando, setEditando] = useState(false);
  const [item, setItem] = useState<ItemRotina | "novo" | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function gravar(id: string, acao: () => Promise<unknown>) {
    setErro(null);
    setOcupado(id);
    try {
      await acao();
    } catch (e) {
      if (!(e instanceof GravacaoNaoAutorizada)) setErro((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  const dia = contar(d.itens);
  const daParte = contar(d.itens, periodo);
  const itens = d.itens.filter((i) => i.periodo === periodo && (editando || i.hoje));
  return (
    <div className="grid max-w-3xl gap-4">
      <Card className="grid gap-2 p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-texto-suave">Hoje, {dataBR(d.dia)}</p>
          <p className="font-semibold text-verde tabular-nums">
            {dia.feitos} de {dia.total} feitos
          </p>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-offwhite" role="progressbar" aria-label="Rotina de hoje" aria-valuemin={0} aria-valuemax={dia.total} aria-valuenow={dia.feitos}>
          <div className="h-full rounded-full bg-verde transition-[width]" style={{ width: `${dia.total ? (dia.feitos / dia.total) * 100 : 0}%` }} />
        </div>
      </Card>

      <Segmentado<PeriodoRotina>
        rotulo="Parte do dia"
        opcoes={PERIODOS.map((p) => {
          const c = contar(d.itens, p.valor);
          return { valor: p.valor, rotulo: c.total > 0 && c.feitos === c.total ? `${p.rotulo} ✓` : p.rotulo };
        })}
        valor={periodo}
        aoMudar={setPeriodo}
      />

      <Card className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-verde">
            {PERIODOS.find((p) => p.valor === periodo)?.rotulo}{" "}
            <span className="font-normal text-texto-suave tabular-nums">
              {daParte.feitos}/{daParte.total}
            </span>
          </h2>
          <Button variant="contorno" className="min-h-11" onClick={() => setEditando((v) => !v)}>
            {editando ? (
              "Pronto"
            ) : (
              <>
                <Pencil className="size-4" /> Editar lista
              </>
            )}
          </Button>
        </div>
        {erro && (
          <Aviso tom="erro" className="mb-3">
            {erro}
          </Aviso>
        )}
        {itens.length === 0 ? (
          <Vazio icone={ListChecks} titulo="Nada nesta parte do dia">
            Toque em "Editar lista" para acrescentar.
          </Vazio>
        ) : (
          <ul className="grid gap-2">
            {itens.map((i) =>
              editando ? (
                <li key={i.id} className="flex items-center gap-1 rounded-xl border border-linha py-1 pr-1 pl-3">
                  <span className="min-w-0 flex-1 text-sm text-verde">
                    {i.texto}
                    {i.dia_semana !== null && <Badge className="ml-2 align-middle">{DIAS[i.dia_semana]}</Badge>}
                  </span>
                  <button type="button" aria-label={`Mudar ${i.texto}`} onClick={() => setItem(i)} className="flex size-11 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite">
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Tirar ${i.texto}`}
                    disabled={ocupado === i.id}
                    onClick={() => {
                      if (window.confirm(`Tirar "${i.texto}" da rotina?`)) void gravar(i.id, () => executar("rotina_item_tirar", { id: i.id }));
                    }}
                    className="flex size-11 items-center justify-center rounded-lg text-perigo hover:bg-offwhite"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ) : (
                <li key={i.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={!!i.feito_em}
                    disabled={ocupado === i.id}
                    onClick={() => void gravar(i.id, () => executar("rotina_marcar", { id: i.id, feito: !i.feito_em, quem: operador?.nome ?? "" }))}
                    className={cn("flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left disabled:opacity-60", i.feito_em ? "border-linha bg-offwhite/60" : "border-linha bg-superficie hover:bg-offwhite/60")}
                  >
                    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg border-2", i.feito_em ? "border-verde bg-verde text-creme" : "border-texto-suave/50")}>{i.feito_em && <Check className="size-5" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block font-medium", i.feito_em ? "text-texto-suave line-through" : "text-verde")}>{i.texto}</span>
                      {i.feito_em && (
                        <span className="block text-xs text-texto-suave">
                          {dataHoraBR(i.feito_em).slice(-5)}
                          {i.quem ? ` · ${i.quem}` : ""}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
        {editando && (
          <Button className="mt-3 min-h-11" onClick={() => setItem("novo")}>
            <Plus className="size-4" /> Acrescentar
          </Button>
        )}
      </Card>
      {item && <ItemDialogo item={item === "novo" ? null : item} periodo={periodo} aoFechar={() => setItem(null)} gravar={(v) => gravar("dialogo", () => executar("rotina_item_salvar", v))} />}
    </div>
  );
}

function ItemDialogo({ item, periodo, aoFechar, gravar }: { item: ItemRotina | null; periodo: PeriodoRotina; aoFechar: () => void; gravar: (v: object) => Promise<void> }) {
  const [texto, setTexto] = useState(item?.texto ?? "");
  const [parte, setParte] = useState<PeriodoRotina>(item?.periodo ?? periodo);
  const [dia, setDia] = useState(item?.dia_semana == null ? "" : String(item.dia_semana));
  return (
    <Dialogo aberto titulo={item ? "Mudar item" : "Novo item"} aoFechar={aoFechar}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim().length < 2) return;
          aoFechar();
          void gravar({ id: item?.id ?? null, texto, periodo: parte, dia_semana: dia === "" ? null : Number(dia) });
        }}
      >
        <Campo rotulo="O que fazer">{(id) => <Input id={id} maxLength={120} placeholder="Ex.: limpar o balcão" value={texto} onChange={(e) => setTexto(e.target.value)} />}</Campo>
        <Campo rotulo="Parte do dia">
          {(id) => (
            <Select id={id} value={parte} onChange={(e) => setParte(e.target.value as PeriodoRotina)}>
              {PERIODOS.map((p) => (
                <option key={p.valor} value={p.valor}>
                  {p.rotulo}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <Campo rotulo="Quando">
          {(id) => (
            <Select id={id} value={dia} onChange={(e) => setDia(e.target.value)}>
              <option value="">Todo dia</option>
              {DIAS.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <Button type="submit" className="min-h-11" disabled={texto.trim().length < 2}>
          Salvar
        </Button>
      </form>
    </Dialogo>
  );
}
