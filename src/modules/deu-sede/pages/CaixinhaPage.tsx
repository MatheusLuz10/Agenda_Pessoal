import { useMemo, useState } from "react";
import { Check, FileText, PiggyBank, SlidersHorizontal, Undo2 } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { lerCaixinha, semanaDaRetirada, somarPercentuais, type Caixinha, type DadosCaixinha, type RetiradaCaixinha } from "@/modules/deu-sede/domain/caixinha";
import { lerPlano, type PlanoCaixinha } from "@/modules/deu-sede/domain/caixinhaPlano";
import { Subida, UsarDialogo, Usos } from "@/modules/deu-sede/pages/CaixinhaPlano";
import { RelatorioDiaDialogo } from "@/modules/deu-sede/pages/CaixinhaRelatorio";
import { dataBR, dataHoraBR, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { lerFormaSaida, ROTULO_FORMA_SAIDA, type FormaSaida } from "@/modules/deu-sede/domain/formaSaida";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// CAIXINHAS (0108): quanto tirar do caixa e guardar em cada caixinha.
// Vai somando dia por dia; na segunda mostra o total da semana que fechou.
// "Retirei" lança uma saída no caixa para cada caixinha.

// soma em centavos para não sobrar ,0000001
const somar = (v: number[]) => Math.round(v.reduce((t, x) => t + Math.round(x * 100), 0)) / 100;

// o dinheiro destas é da pessoa: não tem "Usei"
const DE_PESSOA = ["matheus", "eron"];

export function CaixinhaPage() {
  const { operador } = useSenha();
  // particular: só no login do Matheus Luz (quem abre pelo link não busca os dados)
  if (operador?.nome !== "Matheus Luz")
    return (
      <>
        <PageHeader title="Caixinhas" />
        <Aviso tom="atencao">Esta aba é só do Matheus Luz. Entre com o login dele.</Aviso>
      </>
    );
  return <Conteudo />;
}

function Conteudo() {
  const { dados, erro } = useConsulta<DadosCaixinha>("caixinha_dados", {});
  const d = useMemo(() => (dados ? lerCaixinha(dados) : null), [dados]);
  return (
    <>
      <PageHeader title="Caixinhas" description="Soma todo dia. Na segunda, você retira o total da semana." />
      {d ? <Painel d={d} erroConsulta={erro} /> : erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
    </>
  );
}

function Painel({ d, erroConsulta }: { d: DadosCaixinha; erroConsulta?: string }) {
  const { confirmarComSenha, pedirSenha, operador } = useSenha();
  const consultaPlano = useConsulta<PlanoCaixinha>("caixinha_plano_dados", {});
  const plano = useMemo(() => (consultaPlano.dados ? lerPlano(consultaPlano.dados) : null), [consultaPlano.dados]);
  const [usando, setUsando] = useState<Caixinha | null>(null);
  const [relatorio, setRelatorio] = useState<string | null>(null);
  const quem = operador?.nome ?? "";
  const [forma, setForma] = useState<FormaSaida>("pix");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const semana = semanaDaRetirada(d);
  const deCada = (c: Caixinha) => (semana.fechada ? c.a_retirar : c.pendente);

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

  async function retirar(valor: number, alvo: { caixinha?: Caixinha; dia?: string } = {}) {
    const onde = alvo.caixinha ? `a caixinha ${alvo.caixinha.nome}` : alvo.dia ? `as caixinhas do dia ${dataBR(alvo.dia)}` : "todas as caixinhas";
    if (!(await confirmarComSenha(`Retirar ${moeda(valor)} do caixa (${ROTULO_FORMA_SAIDA[forma]}) para ${onde}`))) return;
    const chave = crypto.randomUUID();
    await gravar(
      () => executar("caixinha_retirar", { chave, forma, valor, caixinha: alvo.caixinha?.id ?? null, dia: alvo.dia ?? null, ate: alvo.dia ? null : semana.ate, quem }),
      `Retirado: ${moeda(valor)} saíram do caixa em ${ROTULO_FORMA_SAIDA[forma]} para ${onde}.`,
    );
  }

  async function desfazer(r: RetiradaCaixinha) {
    if (!(await pedirSenha("cancelar_venda"))) return;
    if (!window.confirm(`Desfazer a retirada de ${moeda(r.valor)} (${r.nome})? O valor volta para o caixa e fica pendente de novo.`)) return;
    await gravar(() => executar("estornar_saida_caixa", { id: r.id }), "Retirada desfeita: o valor voltou para o caixa.");
  }

  return (
    <div className="grid gap-4">
      {(erroConsulta ?? consultaPlano.erro) && <Aviso tom="atencao">{erroConsulta ?? consultaPlano.erro}</Aviso>}
      <Card className="grid gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <p className="text-sm text-texto-suave">{semana.fechada ? "Para retirar agora" : "Juntando nesta semana"}</p>
            <p className="text-4xl font-bold text-verde tabular-nums sm:text-5xl">{moeda(semana.valor)}</p>
            <p className="mt-1 text-sm text-texto-suave">
              {semana.fechada
                ? `Total até domingo, ${dataBR(semana.ate!)}.${semana.juntando > 0 ? ` A semana nova já juntou ${moeda(semana.juntando)}.` : ""}`
                : `Retire na segunda, ${dataBR(semana.proximaSegunda)}.`}
            </p>
          </div>
          <p className="text-sm text-texto-suave">
            Saldo do caixa
            <span className={cn("block text-lg font-semibold tabular-nums", d.saldo_caixa < semana.valor ? "text-perigo" : "text-verde")}>{moeda(d.saldo_caixa)}</span>
          </p>
        </div>
        {semana.valor > 0 && (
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
            <Button variant={semana.fechada ? undefined : "contorno"} className="min-h-11" disabled={ocupado} onClick={() => void retirar(semana.valor)}>
              <Check className="size-4" /> {semana.fechada ? "Retirei tudo" : "Retirar antes da segunda"}
            </Button>
          </div>
        )}
        {d.saldo_caixa < semana.valor && <Aviso tom="atencao">O caixa tem menos do que as caixinhas pedem. Retire uma por vez ou confira o saldo.</Aviso>}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      </Card>

      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {d.caixinhas.map((c) => (
          <li key={c.id}>
            <Card className="flex h-full items-center gap-3 p-4">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-verde">
                  {c.nome} <span className="text-sm font-normal text-texto-suave tabular-nums">{numero(c.percentual, 2)}%</span>
                </span>
                <span className="block text-xs text-texto-suave">{c.detalhe}</span>
                <strong className="mt-1 block text-xl text-verde tabular-nums">{moeda(deCada(c))}</strong>
                <span className="block text-xs text-texto-suave tabular-nums">
                  {DE_PESSOA.includes(c.id) ? `já recebeu ${moeda(c.retirado)}` : `guardado ${moeda(plano?.guardado[c.id] ?? c.retirado)}`}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5">
              {deCada(c) > 0 ? (
                <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => void retirar(deCada(c), { caixinha: c })} aria-label={`Retirei ${moeda(deCada(c))} da caixinha ${c.nome}`}>
                  Retirei
                </Button>
              ) : (
                c.retirado > 0 && <Check className="size-5 shrink-0 text-sucesso" aria-label="Tudo retirado" />
              )}
              {!DE_PESSOA.includes(c.id) && c.id !== "lucro" && (plano?.guardado[c.id] ?? 0) > 0 && (
                <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => setUsando(c)} aria-label={`Usei da caixinha ${c.nome}`}>
                  Usei
                </Button>
              )}
              </span>
            </Card>
          </li>
        ))}
      </ul>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-3 text-base font-semibold text-verde">Dia por dia</h2>
        {d.dias.length === 0 ? (
          <Vazio icone={PiggyBank} titulo="Nenhuma venda ainda">
            Quando entrar venda, o dia aparece aqui.
          </Vazio>
        ) : (
          <>
          <ul className="grid gap-2">
            {d.dias.map((x) => (
              <li key={x.dia} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-linha px-3 py-2.5">
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-semibold text-verde">
                    {dataBR(x.dia)}
                    {x.dia === d.hoje && <Badge className="ml-2 align-middle">hoje</Badge>}
                  </span>
                  <span className="block text-xs text-texto-suave tabular-nums">
                    vendeu {moeda(x.vendas)}
                    {x.falta > 0 && x.retirado > 0 ? ` · já tirou ${moeda(x.retirado)}` : ""}
                  </span>
                  {x.falta > 0 && (
                    <span className="block text-xs text-texto-suave tabular-nums">
                      {x.itens
                        .filter((i) => i.falta > 0)
                        .map((i) => `${i.nome} ${moeda(i.falta)}`)
                        .join(" · ")}
                    </span>
                  )}
                </span>
                <strong className="text-lg text-verde tabular-nums">{moeda(x.falta > 0 ? x.falta : x.retirado)}</strong>
                <Button variant="contorno" className="min-h-11" onClick={() => setRelatorio(x.dia)} aria-label={`Ver o relatório de ${dataBR(x.dia)}`}>
                  <FileText className="size-4" /> Relatório
                </Button>
                {x.falta > 0 ? (
                  <Button variant="contorno" className="min-h-11" disabled={ocupado} onClick={() => void retirar(x.falta, { dia: x.dia })} aria-label={`Retirei ${moeda(x.falta)} do dia ${dataBR(x.dia)}`}>
                    Retirei
                  </Button>
                ) : (
                  x.retirado > 0 && (
                    <span className="flex min-h-11 items-center gap-1 text-sm font-medium text-sucesso">
                      <Check className="size-4" /> Retirado
                    </span>
                  )
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 grid gap-0.5 border-t border-linha px-3 pt-3 text-sm tabular-nums">
            <p className="font-semibold text-verde">Total: {moeda(somar(d.dias.map((x) => x.vendas)))}</p>
            <p className="font-semibold text-verde">Total retirado: {moeda(somar(d.dias.map((x) => x.retirado)))}</p>
          </div>
          </>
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
                    <span className={cn("font-medium text-verde tabular-nums", r.desfeita && "line-through")}>
                      {r.nome} · {moeda(r.valor)}
                    </span>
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
                      aria-label={`Desfazer a retirada de ${moeda(r.valor)} (${r.nome})`}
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

      {plano && (
        <Usos
          usos={plano.usos}
          ocupado={ocupado}
          desfazer={(u) => {
            if (window.confirm(`Desfazer "${u.descricao}" (${moeda(u.valor)})? O valor volta para a caixinha.`)) void gravar(() => executar("caixinha_uso_desfazer", { id: u.id }), "Desfeito: o valor voltou para a caixinha.");
          }}
        />
      )}

      {relatorio && <RelatorioDiaDialogo dia={relatorio} aoFechar={() => setRelatorio(null)} />}

      {usando && plano && <UsarDialogo caixinha={usando} guardado={plano.guardado[usando.id] ?? 0} ocupado={ocupado} aoFechar={() => setUsando(null)} gravar={gravar} quem={quem} />}

      {/* mexe pouco: fica fechado para a tela do dia a dia ser só retirar */}
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-xl border border-linha bg-superficie px-4 text-sm font-medium text-verde">
          <SlidersHorizontal className="size-4" /> Ajustar percentuais
        </summary>
        <div className="mt-4 grid gap-4">
          <Percentuais
            key={d.caixinhas.map((c) => `${c.id}:${c.percentual}`).join("|")}
            caixinhas={d.caixinhas}
            ocupado={ocupado}
            salvar={(v) => gravar(() => executar("caixinha_percentuais_salvar", { percentuais: v }), "Percentuais salvos. Valem de hoje em diante.")}
          />
          {plano && <Subida key={JSON.stringify(plano.plano)} d={plano} ocupado={ocupado} gravar={gravar} />}
        </div>
      </details>
    </div>
  );
}

function Percentuais({ caixinhas, ocupado, salvar }: { caixinhas: Caixinha[]; ocupado: boolean; salvar: (v: Record<string, number>) => Promise<void> }) {
  const [textos, setTextos] = useState<Record<string, string>>(() => Object.fromEntries(caixinhas.map((c) => [c.id, paraCampo(c.percentual)])));
  const valores = caixinhas.map((c) => lerDecimal(textos[c.id]));
  const soma = somarPercentuais(valores);
  const mudou = caixinhas.some((c, i) => valores[i] !== c.percentual);
  return (
    <Card className="grid gap-3 p-4 text-sm sm:p-5">
      <div>
        <h2 className="text-base font-semibold text-verde">Quanto vai para cada caixinha</h2>
        <p className="text-texto-suave">Percentual das vendas do dia. Mudou? Vale de hoje em diante.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {caixinhas.map((c) => (
          <label key={c.id} className="grid gap-1">
            <span className="font-medium text-verde">{c.nome} (%)</span>
            <Input inputMode="decimal" value={textos[c.id]} onChange={(e) => setTextos((t) => ({ ...t, [c.id]: e.target.value }))} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={cn("tabular-nums", soma === null || soma > 60 ? "text-perigo" : "text-texto-suave")}>
          {soma === null ? "Use números de 0 a 50." : soma > 60 ? `Soma ${numero(soma, 2)}%: não sobra para repor a mercadoria (máximo 60%).` : `Soma ${numero(soma, 2)}%. Ficam ${numero(100 - soma, 2)}% no caixa para mercadoria.`}
        </p>
        <Button
          variant="contorno"
          className="min-h-11"
          disabled={ocupado || !mudou || soma === null || soma > 60}
          onClick={() => void salvar(Object.fromEntries(caixinhas.map((c, i) => [c.id, valores[i] ?? 0])))}
        >
          Salvar
        </Button>
      </div>
    </Card>
  );
}
