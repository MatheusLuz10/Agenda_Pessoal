import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Delete, FileSpreadsheet, FileText, Lock, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Select } from "@/modules/deu-sede/components/ui/input";
import { chamar, executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { hojeISO, lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { exportarExcel, exportarPdf } from "@/modules/deu-sede/exportar";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// CONTAS PESSOAIS (migração 0044): aba particular do Matheus Luz.
// Cada pedido ao banco leva a senha do Matheus (o banco confere); a senha
// fica só na memória desta tela e some ao sair dela ou depois de 10 min
// sem uso. Nada daqui fica guardado no aparelho nem vai para os Registros.

type Tipo = "entrada" | "saida";
interface Categoria {
  id: string;
  nome: string;
  tipo: Tipo;
}
interface Lancamento {
  id: string;
  tipo: Tipo;
  descricao: string;
  categoria_id: string | null;
  valor: number;
  vencimento: string;
  pago: boolean;
  pago_em: string | null;
  forma: string | null;
  observacao: string | null;
  grupo_id: string | null;
  parcela: number | null;
  total_parcelas: number | null;
}
interface Dados {
  ok: boolean;
  erro?: string;
  hoje: string;
  categorias: Categoria[];
  lancamentos: Lancamento[];
  pendentes: Lancamento[];
}

const FORMAS: [string, string][] = [
  ["pix", "Pix"],
  ["dinheiro", "Dinheiro"],
  ["cartao_credito", "Cartão de crédito"],
  ["cartao_debito", "Cartão de débito"],
  ["boleto", "Boleto"],
  ["transferencia", "Transferência"],
  ["outro", "Outro"],
];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const moeda = (v: number) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const INATIVIDADE_MS = 10 * 60 * 1000;

export function ContasPessoaisPage() {
  const { operador, autorizador } = useSenha();
  const ehMatheus = operador?.nome === "Matheus Luz" || autorizador?.nome === "Matheus Luz";
  const [pin, setPin] = useState<string | null>(null);
  const ultimoUso = useRef(0);

  // tranca sozinha depois de 10 minutos sem uso
  useEffect(() => {
    if (!pin) return;
    ultimoUso.current = Date.now();
    const toque = () => (ultimoUso.current = Date.now());
    window.addEventListener("pointerdown", toque);
    window.addEventListener("keydown", toque);
    const t = setInterval(() => Date.now() - ultimoUso.current > INATIVIDADE_MS && setPin(null), 15000);
    return () => {
      window.removeEventListener("pointerdown", toque);
      window.removeEventListener("keydown", toque);
      clearInterval(t);
    };
  }, [pin]);

  return (
    <>
      <PageHeader
        title="Contas pessoais"
        description="Particular do Matheus Luz: entradas, saídas e contas a pagar. Só abre com a senha dele."
        actions={
          pin ? (
            <Button variant="contorno" onClick={() => setPin(null)}>
              <Lock className="size-4" /> Trancar
            </Button>
          ) : undefined
        }
      />
      {!ehMatheus ? (
        <Aviso tom="atencao">Esta aba é particular do Matheus Luz. Entre com a senha dele.</Aviso>
      ) : !pin ? (
        <Destrancar aoAbrir={setPin} />
      ) : (
        <Contas pin={pin} aoNegado={() => setPin(null)} />
      )}
    </>
  );
}

/** Teclado da senha do Matheus Luz. `funcao`: a consulta que confere a senha no banco. */
export function Destrancar({ aoAbrir, funcao = "cpe_dados" }: { aoAbrir: (pin: string) => void; funcao?: "cpe_dados" | "clientes_painel" }) {
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [conferindo, setConferindo] = useState(false);
  async function conferir(v: string) {
    setConferindo(true);
    try {
      const r = await chamar<{ ok: boolean; erro?: string }>(funcao, { pin: v });
      if (r.ok) aoAbrir(v);
      else setErro(r.erro ?? "Senha incorreta.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setConferindo(false);
      setPin("");
    }
  }
  function digitar(d: string) {
    if (conferindo) return;
    const novo = (pin + d).slice(0, 4);
    setPin(novo);
    if (novo.length === 4) void conferir(novo);
  }
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 rounded-2xl border border-linha bg-superficie p-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-verde text-amarelo">
        <Wallet className="size-6" />
      </span>
      <p className="font-semibold text-verde">Senha do Matheus Luz</p>
      <div className="flex gap-3" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("size-4 rounded-full border-2 border-verde", i < pin.length && "bg-verde")} />
        ))}
      </div>
      <input
        aria-label="Senha do Matheus Luz"
        inputMode="numeric"
        type="password"
        autoFocus
        className="sr-only"
        value={pin}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, 4);
          setPin(v);
          if (v.length === 4) void conferir(v);
        }}
      />
      {erro && <p className="text-sm font-medium text-perigo">{erro}</p>}
      <div className="grid w-full max-w-64 grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" onClick={() => digitar(d)} className="flex h-14 items-center justify-center rounded-xl bg-offwhite text-xl font-bold text-verde hover:bg-amarelo/30">
            {d}
          </button>
        ))}
        <span />
        <button type="button" onClick={() => digitar("0")} className="flex h-14 items-center justify-center rounded-xl bg-offwhite text-xl font-bold text-verde hover:bg-amarelo/30">
          0
        </button>
        <button type="button" aria-label="Apagar" onClick={() => setPin((p) => p.slice(0, -1))} className="flex h-14 items-center justify-center rounded-xl bg-offwhite text-verde">
          <Delete className="size-5" />
        </button>
      </div>
    </div>
  );
}

type Parte = "resumo" | "lancamentos" | "apagar" | "categorias";

function Contas({ pin, aoNegado }: { pin: string; aoNegado: () => void }) {
  const hojeD = new Date(`${hojeISO()}T12:00:00`);
  const [ano, setAno] = useState(hojeD.getFullYear());
  const [mes, setMes] = useState(hojeD.getMonth());
  const [parte, setParte] = useState<Parte>("resumo");
  const [form, setForm] = useState<Partial<Lancamento> & { repetir_meses?: string; valorTexto?: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const de = iso(ano, mes, 1);
  const ate = iso(ano, mes, new Date(ano, mes + 1, 0).getDate());
  const { dados, erro: erroConsulta } = useConsulta<Dados>("cpe_dados", { pin, de, ate });

  useEffect(() => {
    if (dados && !dados.ok) aoNegado();
  }, [dados, aoNegado]);

  const cats = useMemo(() => new Map((dados?.categorias ?? []).map((c) => [c.id, c])), [dados]);
  const lanc = useMemo(() => dados?.lancamentos ?? [], [dados]);
  const soma = (f: (l: Lancamento) => boolean) => lanc.filter(f).reduce((s, l) => s + Number(l.valor), 0);
  const entrou = soma((l) => l.tipo === "entrada" && l.pago);
  const saiu = soma((l) => l.tipo === "saida" && l.pago);
  const aPagarMes = soma((l) => l.tipo === "saida" && !l.pago);
  const aReceber = soma((l) => l.tipo === "entrada" && !l.pago);
  const previsto = soma((l) => l.tipo === "entrada") - soma((l) => l.tipo === "saida");
  const hoje = dados?.hoje ?? iso(hojeD.getFullYear(), hojeD.getMonth(), hojeD.getDate());
  const vencidas = (dados?.pendentes ?? []).filter((l) => l.vencimento < hoje);
  const porCategoria = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lanc.filter((x) => x.tipo === "saida")) {
      const nome = (l.categoria_id && cats.get(l.categoria_id)?.nome) || "Sem categoria";
      m.set(nome, (m.get(nome) ?? 0) + Number(l.valor));
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [lanc, cats]);
  const maior = Math.max(1, ...porCategoria.map((x) => x[1]));

  async function acao(fn: Parameters<typeof executar>[0], payload: object) {
    setErro(null);
    try {
      const r = await executar<{ ok: boolean; erro?: string }>(fn, { ...payload, pin });
      if (r && r.ok === false) {
        setErro(r.erro ?? "Não autorizado.");
        aoNegado();
        return false;
      }
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    }
  }
  async function salvar() {
    if (!form) return;
    const valor = lerDecimal(form.valorTexto ?? "");
    if (!form.descricao?.trim()) return setErro("Escreva a descrição.");
    if (!valor || valor <= 0) return setErro("Informe o valor.");
    const ok = await acao("cpe_salvar_lancamento", {
      id: form.id,
      tipo: form.tipo,
      descricao: form.descricao,
      categoria_id: form.categoria_id || null,
      valor,
      vencimento: form.vencimento,
      pago: !!form.pago,
      forma: form.forma || null,
      observacao: form.observacao || null,
      repetir_meses: form.id ? 1 : Number(form.repetir_meses) || 1,
    });
    if (ok) setForm(null);
  }
  const novo = (tipo: Tipo) =>
    setForm({ tipo, descricao: "", valorTexto: "", vencimento: mes === hojeD.getMonth() && ano === hojeD.getFullYear() ? hoje : de, pago: tipo === "entrada", categoria_id: null, forma: "", repetir_meses: "1" });
  const editar = (l: Lancamento) => setForm({ ...l, valorTexto: String(l.valor).replace(".", ",") });
  const pagar = (l: Lancamento) => void acao("cpe_marcar_pago", { id: l.id, pago: !l.pago });
  async function apagar(l: Lancamento) {
    const proximos = !!l.grupo_id && window.confirm(`"${l.descricao}" se repete. OK = apagar esta e as próximas não pagas. Cancelar = escolher só esta.`);
    if (!proximos && !window.confirm(`Apagar "${l.descricao}" de ${dataBR(l.vencimento)}?`)) return;
    await acao("cpe_excluir_lancamento", { id: l.id, proximos });
  }
  const mudarMes = (d: number) => {
    const n = new Date(ano, mes + d, 1);
    setAno(n.getFullYear());
    setMes(n.getMonth());
  };
  async function exportar(tipo: "excel" | "pdf") {
    const r = {
      titulo: `Contas pessoais ${MESES[mes]} ${ano}`,
      empresa: "Matheus Luz",
      subtitulo: "Contas pessoais",
      periodo: `${dataBR(de)} a ${dataBR(ate)}`,
      filtros: [],
      resumo: [
        ["Entrou", moeda(entrou)],
        ["Saiu", moeda(saiu)],
        ["Saldo do mês", moeda(entrou - saiu)],
        ["Falta pagar", moeda(aPagarMes)],
      ] as [string, string][],
      tabelas: [
        {
          titulo: "Lançamentos",
          colunas: [{ titulo: "Data", formato: "data" as const }, { titulo: "Tipo" }, { titulo: "Descrição" }, { titulo: "Categoria" }, { titulo: "Valor", formato: "moeda" as const }, { titulo: "Situação" }],
          linhas: lanc.map((l) => [l.vencimento, l.tipo === "entrada" ? "Entrada" : "Saída", l.descricao, (l.categoria_id && cats.get(l.categoria_id)?.nome) || "—", Number(l.valor) * (l.tipo === "saida" ? -1 : 1), l.pago ? "Pago" : "Pendente"]),
        },
      ],
    };
    try {
      await (tipo === "pdf" ? exportarPdf(r) : exportarExcel(r));
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (erroConsulta) return <Aviso tom="erro">{erroConsulta}</Aviso>;
  if (!dados) return <Carregando />;

  const linha = (l: Lancamento, comData = true) => {
    const vencida = !l.pago && l.tipo === "saida" && l.vencimento < hoje;
    return (
      <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
        {comData && <span className={cn("w-12 tabular-nums", vencida ? "font-bold text-perigo" : "text-texto-suave")}>{dataBR(l.vencimento).slice(0, 5)}</span>}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-verde">
            {l.descricao}
            {l.total_parcelas && <span className="text-xs font-normal text-texto-suave"> · {l.parcela}/{l.total_parcelas}</span>}
          </p>
          <p className="text-xs text-texto-suave">
            {(l.categoria_id && cats.get(l.categoria_id)?.nome) || "Sem categoria"}
            {l.forma && ` · ${FORMAS.find((f) => f[0] === l.forma)?.[1]}`}
            {vencida && <span className="font-bold text-perigo"> · venceu</span>}
          </p>
        </div>
        <span className={cn("font-bold tabular-nums", l.tipo === "entrada" ? "text-sucesso" : "text-perigo")}>
          {l.tipo === "entrada" ? "+" : "−"}
          {moeda(Number(l.valor))}
        </span>
        <button
          type="button"
          onClick={() => pagar(l)}
          className={cn("flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold", l.pago ? "bg-sucesso/15 text-sucesso" : "border border-linha text-verde hover:bg-offwhite")}
        >
          {l.pago ? (
            <>
              <Check className="size-3.5" /> {l.tipo === "entrada" ? "Recebido" : "Pago"}
            </>
          ) : l.tipo === "entrada" ? (
            "Receber"
          ) : (
            "Pagar"
          )}
        </button>
        <button type="button" aria-label={`Editar ${l.descricao}`} onClick={() => editar(l)} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-verde">
          <Pencil className="size-4" />
        </button>
        <button type="button" aria-label={`Apagar ${l.descricao}`} onClick={() => void apagar(l)} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-perigo">
          <Trash2 className="size-4" />
        </button>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1">
          <Button variant="contorno" size="icone" aria-label="Mês anterior" onClick={() => mudarMes(-1)}>
            <ChevronLeft className="size-5" />
          </Button>
          <p className="min-w-40 text-center text-lg font-bold text-verde capitalize">
            {MESES[mes]} {ano}
          </p>
          <Button variant="contorno" size="icone" aria-label="Próximo mês" onClick={() => mudarMes(1)}>
            <ChevronRight className="size-5" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => novo("saida")}>
            <Plus className="size-4" /> Saída / conta
          </Button>
          <Button variant="contorno" onClick={() => novo("entrada")}>
            <Plus className="size-4" /> Entrada
          </Button>
        </div>
      </div>
      <Segmentado
        rotulo="Partes"
        valor={parte}
        aoMudar={setParte}
        opcoes={[
          { valor: "resumo", rotulo: "Resumo" },
          { valor: "lancamentos", rotulo: "Lançamentos" },
          { valor: "apagar", rotulo: `A pagar${vencidas.length ? ` (${vencidas.length} vencida${vencidas.length > 1 ? "s" : ""})` : ""}` },
          { valor: "categorias", rotulo: "Categorias" },
        ]}
      />
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      {parte === "resumo" && (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Tile rotulo="Entrou" valor={moeda(entrou)} tom="sucesso" extra={aReceber ? `falta receber ${moeda(aReceber)}` : undefined} />
            <Tile rotulo="Saiu (pago)" valor={moeda(saiu)} tom="perigo" />
            <Tile rotulo="Saldo do mês" valor={moeda(entrou - saiu)} tom={entrou - saiu >= 0 ? "sucesso" : "perigo"} extra={`previsto no mês: ${moeda(previsto)}`} />
            <Tile rotulo="Falta pagar no mês" valor={moeda(aPagarMes)} tom="atencao" extra={vencidas.length ? `${vencidas.length} vencida(s): ${moeda(vencidas.reduce((s, l) => s + Number(l.valor), 0))}` : undefined} />
          </div>
          <section className="rounded-2xl border border-linha bg-superficie p-4">
            <h3 className="mb-3 font-bold text-verde">Gasto por categoria</h3>
            {!porCategoria.length ? (
              <p className="text-sm text-texto-suave">Nenhuma saída neste mês.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {porCategoria.map(([nome, v]) => (
                  <li key={nome} className="text-sm">
                    <div className="flex justify-between">
                      <span>{nome}</span>
                      <span className="font-semibold tabular-nums">{moeda(v)}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-offwhite">
                      <div className="h-2 rounded-full bg-verde" style={{ width: `${(v / maior) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="flex gap-2">
            <Button variant="contorno" size="sm" onClick={() => void exportar("excel")} disabled={!lanc.length}>
              <FileSpreadsheet className="size-4" /> Excel do mês
            </Button>
            <Button variant="contorno" size="sm" onClick={() => void exportar("pdf")} disabled={!lanc.length}>
              <FileText className="size-4" /> PDF do mês
            </Button>
          </div>
        </>
      )}

      {parte === "lancamentos" &&
        (!lanc.length ? (
          <Vazio icone={Wallet} titulo="Nada neste mês">
            Use "Saída / conta" ou "Entrada".
          </Vazio>
        ) : (
          <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-linha bg-superficie">{lanc.map((l) => linha(l))}</ul>
        ))}

      {parte === "apagar" &&
        (!(dados.pendentes ?? []).length ? (
          <Vazio icone={Check} titulo="Nada para pagar">
            Nenhuma conta vencida nem para os próximos 60 dias.
          </Vazio>
        ) : (
          <>
            {vencidas.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-bold text-perigo">Vencidas</h3>
                <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-perigo/40 bg-superficie">{vencidas.map((l) => linha(l))}</ul>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-bold text-verde">Próximas (60 dias)</h3>
              <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-linha bg-superficie">{dados.pendentes.filter((l) => l.vencimento >= hoje).map((l) => linha(l))}</ul>
            </section>
          </>
        ))}

      {parte === "categorias" && <Categorias categorias={dados.categorias} acao={acao} />}

      {form && (
        <Dialogo aberto titulo={form.id ? "Editar" : form.tipo === "entrada" ? "Nova entrada" : "Nova saída / conta"} aoFechar={() => setForm(null)}>
          <div className="flex flex-col gap-3">
            {!form.id && (
              <Segmentado
                rotulo="Tipo"
                valor={form.tipo as Tipo}
                aoMudar={(t) => setForm({ ...form, tipo: t, categoria_id: null })}
                opcoes={[
                  { valor: "saida", rotulo: "Saída / conta" },
                  { valor: "entrada", rotulo: "Entrada" },
                ]}
              />
            )}
            <Campo rotulo="Descrição">{(id) => <Input id={id} autoFocus maxLength={120} placeholder={form.tipo === "entrada" ? "Ex.: retirada da empresa" : "Ex.: conta de luz"} value={form.descricao ?? ""} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />}</Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Valor (R$)">{(id) => <Input id={id} inputMode="decimal" value={form.valorTexto ?? ""} onChange={(e) => setForm({ ...form, valorTexto: e.target.value })} />}</Campo>
              <Campo rotulo={form.tipo === "entrada" ? "Data" : "Vencimento"}>{(id) => <Input id={id} type="date" value={form.vencimento ?? ""} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} />}</Campo>
              <Campo rotulo="Categoria">
                {(id) => (
                  <Select id={id} value={form.categoria_id ?? ""} onChange={(e) => setForm({ ...form, categoria_id: e.target.value || null })}>
                    <option value="">Sem categoria</option>
                    {dados.categorias
                      .filter((c) => c.tipo === form.tipo)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                  </Select>
                )}
              </Campo>
              <Campo rotulo="Forma">
                {(id) => (
                  <Select id={id} value={form.forma ?? ""} onChange={(e) => setForm({ ...form, forma: e.target.value })}>
                    <option value="">—</option>
                    {FORMAS.map(([v, r]) => (
                      <option key={v} value={v}>
                        {r}
                      </option>
                    ))}
                  </Select>
                )}
              </Campo>
            </div>
            {!form.id && (
              <Campo rotulo="Repetir todo mês por" ajuda="Ex.: 12 para o aluguel do ano. Cria uma por mês, com o mesmo valor.">
                {(id) => (
                  <Select id={id} value={form.repetir_meses ?? "1"} onChange={(e) => setForm({ ...form, repetir_meses: e.target.value })}>
                    {[1, 2, 3, 4, 5, 6, 10, 12, 18, 24, 36].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "Não repetir" : `${n} meses`}
                      </option>
                    ))}
                  </Select>
                )}
              </Campo>
            )}
            <Campo rotulo="Observação">{(id) => <Input id={id} maxLength={300} value={form.observacao ?? ""} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />}</Campo>
            <label className="flex items-center gap-2 text-sm font-semibold text-verde">
              <input type="checkbox" className="size-5 accent-verde" checked={!!form.pago} onChange={(e) => setForm({ ...form, pago: e.target.checked })} />
              {form.tipo === "entrada" ? "Já recebido" : "Já pago"}
            </label>
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <Button onClick={() => void salvar()}>Salvar</Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

function Tile({ rotulo, valor, tom, extra }: { rotulo: string; valor: string; tom: "sucesso" | "perigo" | "atencao"; extra?: string }) {
  return (
    <div className="rounded-2xl border border-linha bg-superficie p-3">
      <p className="text-xs text-texto-suave">{rotulo}</p>
      <p className={cn("text-xl font-black tabular-nums", tom === "sucesso" ? "text-sucesso" : tom === "perigo" ? "text-perigo" : "text-marrom")}>{valor}</p>
      {extra && <p className="text-xs text-texto-suave">{extra}</p>}
    </div>
  );
}

function Categorias({ categorias, acao }: { categorias: Categoria[]; acao: (fn: Parameters<typeof executar>[0], p: object) => Promise<boolean> }) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<Tipo>("saida");
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(["saida", "entrada"] as Tipo[]).map((t) => (
        <section key={t} className="rounded-2xl border border-linha bg-superficie p-4">
          <h3 className="mb-2 font-bold text-verde">{t === "saida" ? "Saídas" : "Entradas"}</h3>
          <ul className="divide-y divide-linha">
            {categorias
              .filter((c) => c.tipo === t)
              .map((c) => (
                <li key={c.id} className="flex items-center justify-between py-1.5 text-sm">
                  <span>{c.nome}</span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      aria-label={`Renomear ${c.nome}`}
                      onClick={() => {
                        const n = window.prompt("Novo nome:", c.nome);
                        if (n?.trim()) void acao("cpe_salvar_categoria", { id: c.id, nome: n, tipo: c.tipo });
                      }}
                      className="text-texto-suave hover:text-verde"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button type="button" aria-label={`Apagar ${c.nome}`} onClick={() => window.confirm(`Apagar a categoria ${c.nome}?`) && void acao("cpe_excluir_categoria", { id: c.id })} className="text-texto-suave hover:text-perigo">
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <form
        className="flex flex-col gap-2 rounded-2xl border border-linha bg-superficie p-4 md:col-span-2 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await acao("cpe_salvar_categoria", { nome, tipo })) setNome("");
        }}
      >
        <Input aria-label="Nova categoria" placeholder="Nova categoria (ex.: Academia)" value={nome} onChange={(e) => setNome(e.target.value)} />
        <Select aria-label="Tipo da categoria" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)} className="sm:w-40">
          <option value="saida">Saída</option>
          <option value="entrada">Entrada</option>
        </Select>
        <Button type="submit" disabled={nome.trim().length < 2}>
          <Plus className="size-4" /> Criar
        </Button>
      </form>
      <Badge tone="neutro" className="md:col-span-2 w-fit">
        Categoria apagada: os lançamentos dela ficam "Sem categoria".
      </Badge>
    </div>
  );
}
