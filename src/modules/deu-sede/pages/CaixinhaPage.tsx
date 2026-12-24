import { useMemo, useState } from "react";
import { Check, PiggyBank, Undo2 } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { diasAcumulados, lerCaixinha, situacaoDoDia, type DadosCaixinha, type DiaCaixinha, type RetiradaCaixinha } from "@/modules/deu-sede/domain/caixinha";
import { dataBR, dataHoraBR, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { lerFormaSaida, ROTULO_FORMA_SAIDA, type FormaSaida } from "@/modules/deu-sede/domain/formaSaida";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// CAIXINHA DO LUCRO (0108): quanto tirar do caixa e guardar, dia por dia.
// "Retirei" lança a saída no caixa. O que não foi retirado vai acumulando.

export function CaixinhaPage() {
  const { dados, erro } = useConsulta<DadosCaixinha>("caixinha_dados", {});
  const d = useMemo(() => (dados ? lerCaixinha(dados) : null), [dados]);
  return (
    <>
      <PageHeader title="Caixinha do lucro" description="Quanto tirar do caixa e guardar. Vendeu, separa o lucro primeiro." />
      {d ? <Painel d={d} erroConsulta={erro} /> : erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
    </>
  );
}

function Painel({ d, erroConsulta }: { d: DadosCaixinha; erroConsulta?: string }) {
  const { confirmarComSenha, pedirSenha, operador } = useSenha();
  const [forma, setForma] = useState<FormaSaida>("pix");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const atrasados = diasAcumulados(d);

  async function gravar(acao: () => Promise<unknown>, sucesso: string) {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      await acao();
      setAviso(sucesso);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function retirar(valor: number, dia?: DiaCaixinha) {
    const rotulo = `Retirar ${moeda(valor)} do caixa (${ROTULO_FORMA_SAIDA[forma]}) para a caixinha`;
    if (!(await confirmarComSenha(rotulo))) return;
    const chave = crypto.randomUUID();
    await gravar(
      () => executar("caixinha_retirar", { chave, forma, valor, dia: dia?.dia ?? null, quem: operador?.nome ?? "" }),
      `Retirado: ${moeda(valor)} saíram do caixa em ${ROTULO_FORMA_SAIDA[forma]} e foram para a caixinha.`,
    );
  }

  async function desfazer(r: RetiradaCaixinha) {
    if (!(await pedirSenha("cancelar_venda"))) return;
    if (!window.confirm(`Desfazer a retirada de ${moeda(r.valor)}? O valor volta para o caixa e o dia volta a ficar pendente.`)) return;
    await gravar(() => executar("estornar_saida_caixa", { id: r.id }), "Retirada desfeita: o valor voltou para o caixa.");
  }

  return (
    <div className="grid gap-4">
      {erroConsulta && <Aviso tom="atencao">{erroConsulta}</Aviso>}
      <Card className="grid gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <p className="text-sm text-texto-suave">Você pode tirar agora</p>
            <p className="text-4xl font-bold text-verde tabular-nums sm:text-5xl">{moeda(d.pendente)}</p>
            <p className="mt-1 text-sm text-texto-suave">
              {d.pendente <= 0 ? "Nada pendente. Tudo guardado." : atrasados > 0 ? `Acumulou: ${atrasados} ${atrasados === 1 ? "dia anterior" : "dias anteriores"} sem retirar.` : "Só o de hoje."}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-8 text-sm">
            <div>
              <dt className="text-texto-suave">Já guardado</dt>
              <dd className="text-lg font-semibold text-verde tabular-nums">{moeda(d.guardado)}</dd>
            </div>
            <div>
              <dt className="text-texto-suave">Saldo do caixa</dt>
              <dd className={cn("text-lg font-semibold tabular-nums", d.saldo_caixa < d.pendente ? "text-perigo" : "text-verde")}>{moeda(d.saldo_caixa)}</dd>
            </div>
          </dl>
        </div>
        {d.pendente > 0 && (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,18rem)_auto] sm:items-center sm:justify-start">
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Retirada em">
              {(["pix", "dinheiro"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={forma === f}
                  onClick={() => setForma(f)}
                  className={cn("min-h-11 rounded-xl border px-2 text-sm font-medium", forma === f ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                >
                  {ROTULO_FORMA_SAIDA[f]}
                </button>
              ))}
            </div>
            <Button className="min-h-11" disabled={ocupado} onClick={() => void retirar(d.pendente)}>
              <Check className="size-4" /> Retirei {moeda(d.pendente)}
            </Button>
          </div>
        )}
        {d.saldo_caixa < d.pendente && <Aviso tom="atencao">O caixa tem menos do que a caixinha pede. Retire só alguns dias ou confira o saldo.</Aviso>}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-3 text-base font-semibold text-verde">Dia por dia</h2>
        {d.dias.length === 0 ? (
          <Vazio icone={PiggyBank} titulo="Nenhuma venda ainda">
            Quando entrar venda, o dia aparece aqui.
          </Vazio>
        ) : (
          <ul className="grid gap-2">
            {d.dias.map((x) => {
              const s = situacaoDoDia(x);
              return (
                <li key={x.dia} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-linha px-3 py-2.5">
                  <span className="min-w-40 flex-1">
                    <span className="block font-semibold text-verde">
                      {dataBR(x.dia)}
                      {x.dia === d.hoje && <Badge className="ml-2 align-middle">hoje</Badge>}
                    </span>
                    <span className="block text-xs text-texto-suave tabular-nums">
                      vendeu {moeda(x.vendas)} · {numero(x.percentual, 2)}%
                      {x.falta > 0 && x.retirado > 0 ? ` · já tirou ${moeda(x.retirado)}` : ""}
                    </span>
                  </span>
                  <strong className="text-lg text-verde tabular-nums">{moeda(s === "pendente" ? x.falta : x.retirado)}</strong>
                  {s === "pendente" ? (
                    <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => void retirar(x.falta, x)} aria-label={`Retirei ${moeda(x.falta)} do dia ${dataBR(x.dia)}`}>
                      Retirei
                    </Button>
                  ) : (
                    <span className="flex min-h-11 items-center gap-1 text-sm font-medium text-sucesso">
                      {s === "retirado" && (
                        <>
                          <Check className="size-4" /> Retirado
                        </>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {d.retiradas.length > 0 && (
        <Card className="p-4 sm:p-5">
          <h2 className="mb-3 text-base font-semibold text-verde">Retiradas</h2>
          <ul className="grid gap-1.5">
            {d.retiradas.map((r) => {
              const { forma: f } = lerFormaSaida(r.descricao);
              return (
                <li key={r.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", r.desfeita && "opacity-60")}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("font-medium text-verde tabular-nums", r.desfeita && "line-through")}>{moeda(r.valor)}</span>
                    {f && <Badge className="ml-1.5 align-middle">{ROTULO_FORMA_SAIDA[f]}</Badge>}
                    <span className="block text-xs text-texto-suave">
                      {dataHoraBR(r.created_at)} · {r.dias} {r.dias === 1 ? "dia" : "dias"}
                    </span>
                  </span>
                  {r.desfeita ? (
                    <Badge>desfeita</Badge>
                  ) : (
                    <button
                      type="button"
                      disabled={ocupado}
                      aria-label={`Desfazer a retirada de ${moeda(r.valor)}`}
                      title="Desfazer"
                      onClick={() => void desfazer(r)}
                      className="flex size-11 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite"
                    >
                      <Undo2 className="size-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Percentual atual={d.percentual} ocupado={ocupado} salvar={(v) => gravar(() => executar("caixinha_percentual_salvar", { percentual: v }), `Pronto: de hoje em diante separa ${numero(v, 2)}%.`)} />
    </div>
  );
}

function Percentual({ atual, ocupado, salvar }: { atual: number; ocupado: boolean; salvar: (v: number) => Promise<void> }) {
  const [texto, setTexto] = useState(paraCampo(atual));
  const v = lerDecimal(texto);
  const valido = v !== null && !Number.isNaN(v) && v > 0 && v <= 50;
  return (
    <Card className="flex flex-wrap items-center gap-3 p-4 text-sm sm:p-5">
      <label htmlFor="caixinha-pct" className="min-w-48 flex-1">
        <span className="block font-semibold text-verde">Quanto separar das vendas (%)</span>
        <span className="text-texto-suave">Mudou? Vale de hoje em diante. Os dias anteriores não mudam.</span>
      </label>
      <Input id="caixinha-pct" inputMode="decimal" className="w-24" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <Button variant="contorno" className="min-h-11" disabled={ocupado || !valido || v === atual} onClick={() => valido && void salvar(v)}>
        Salvar
      </Button>
    </Card>
  );
}
