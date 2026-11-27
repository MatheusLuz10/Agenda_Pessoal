import { useMemo, useState } from "react";
import { Undo2 } from "lucide-react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import { dataHoraBR, lerDecimal, moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { periodoDoAtalho } from "@/modules/deu-sede/domain/periodo";
import { resumir, type DadosGestao } from "@/modules/deu-sede/domain/gestaoVendas";
import { descricaoComForma, lerFormaSaida, ROTULO_FORMA_SAIDA, type FormaSaida } from "@/modules/deu-sede/domain/formaSaida";
import { cn } from "@/lib/utils";

// SAÍDA DE DINHEIRO DO CAIXA (0071): lançada no PDV, desconta do "Saldo do
// caixa" da DEU SEDE!. Pede a senha do ADM. Funciona sem internet (vai na fila).

type Motivo = "compra_mercadoria" | "servico" | "outro";
const MOTIVOS: { valor: Motivo; rotulo: string }[] = [
  { valor: "compra_mercadoria", rotulo: "Compra de mercadoria" },
  { valor: "servico", rotulo: "Pagamento de serviço" },
  { valor: "outro", rotulo: "Outro" },
];

interface Saida {
  id: number;
  created_at: string;
  valor: number;
  descricao: string;
  quem: string | null;
  estornada: boolean;
  /** 0073: saldo do caixa antes e depois da saída (null sem acesso ao financeiro) */
  saldo_antes?: number | null;
  saldo_depois?: number | null;
}

export function SaidaCaixaDialogo({ aoFechar }: { aoFechar: () => void }) {
  const { confirmarComSenha, pedirSenha } = useSenha();
  const hoje = useConsulta<Saida[]>("listar_saidas_caixa", {});
  // saldo do caixa agora (0073; sem a migração ou sem acesso ao financeiro, não aparece)
  const saldoQ = useConsulta<{ saldo: number | null }>("saldo_caixa_pdv", {});
  const saldo = saldoQ.erro || saldoQ.dados?.saldo === null || saldoQ.dados?.saldo === undefined ? null : Number(saldoQ.dados.saldo);
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState<Motivo>("compra_mercadoria");
  const [descricao, setDescricao] = useState("");
  const [forma, setForma] = useState<FormaSaida | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const valorDigitado = lerDecimal(valor);
  const saidas = Array.isArray(hoje.dados) ? hoje.dados : [];
  const validas = saidas.filter((s) => !s.estornada);
  const totalHoje = validas.reduce((t, s) => t + Number(s.valor), 0);
  const totalForma = (f: FormaSaida) => validas.filter((s) => lerFormaSaida(s.descricao).forma === f).reduce((t, s) => t + Number(s.valor), 0);
  // vendas de hoje por forma (as mesmas contas da Gestão de vendas, "Hoje"): quanto fica depois das retiradas
  const dia = useMemo(() => periodoDoAtalho("hoje"), []);
  const vendasHoje = useConsulta<DadosGestao>("gestao_vendas", { de: dia.de, ate: dia.ate });
  const entrou = useMemo(() => {
    if (!vendasHoje.dados || vendasHoje.erro) return null;
    const r = resumir(vendasHoje.dados.vendas, vendasHoje.dados.itens);
    return { dinheiro: r.porForma.dinheiro, pix: r.porForma.pix };
  }, [vendasHoje.dados, vendasHoje.erro]);
  const fica = entrou ? { dinheiro: entrou.dinheiro - totalForma("dinheiro"), pix: entrou.pix - totalForma("pix") } : null;
  // depois desta retirada (enquanto digita)
  const ficaDepois =
    fica && forma && valorDigitado !== null && valorDigitado > 0 ? { ...fica, [forma]: fica[forma] - valorDigitado } : null;

  async function salvar() {
    const v = lerDecimal(valor);
    if (v === null || Number.isNaN(v) || v <= 0) return setErro("Informe o valor da saída.");
    if (!forma) return setErro("Escolha se a retirada foi em dinheiro ou PIX.");
    if (motivo === "outro" && descricao.trim().length < 3) return setErro("Escreva o motivo da saída.");
    setErro(null);
    if (!(await confirmarComSenha(`Saída de ${moeda(v)} do caixa (${ROTULO_FORMA_SAIDA[forma]})`))) return;
    setSalvando(true);
    try {
      await executar("registrar_saida_caixa", { valor: v, motivo, descricao: descricaoComForma(forma, descricao) });
      const depois = fica ? { ...fica, [forma]: fica[forma] - v } : null;
      setAviso(
        `Saída de ${moeda(v)} em ${ROTULO_FORMA_SAIDA[forma]} lançada. O saldo do caixa já desconta.` +
          (depois ? ` Hoje fica em dinheiro ${moeda(depois.dinheiro)} e em PIX ${moeda(depois.pix)}.` : ""),
      );
      setValor("");
      setDescricao("");
      setForma(null);
    } catch (e) {
      if (e instanceof PendenteOffline) {
        setAviso(`Sem internet: a saída de ${moeda(v)} ficou guardada e vai sozinha quando a conexão voltar.`);
        setValor("");
        setDescricao("");
        setForma(null);
      } else setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function desfazer(s: Saida) {
    if (!(await pedirSenha("cancelar_venda"))) return;
    const { forma: f, texto } = lerFormaSaida(s.descricao);
    if (!window.confirm(`Desfazer a saída de ${moeda(s.valor)}${f ? ` em ${ROTULO_FORMA_SAIDA[f]}` : ""} (${texto})? O valor volta para o saldo do caixa.`)) return;
    try {
      await executar("estornar_saida_caixa", { id: s.id });
      setAviso("Saída desfeita: o valor voltou para o saldo do caixa.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <Dialogo
      aberto
      titulo="Saída de dinheiro do caixa"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Fechar
          </Button>
          <Button data-principal onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Lançando…" : "Lançar saída"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {saldo !== null && (
          <div className="flex items-center justify-between rounded-xl border border-linha bg-offwhite px-3 py-2 text-sm">
            <span className="text-texto-suave">Saldo em caixa agora</span>
            <span className="text-right">
              <strong className={cn("tabular-nums", saldo < 0 ? "text-perigo" : "text-verde")}>{moeda(saldo)}</strong>
              {valorDigitado !== null && valorDigitado > 0 && (
                <span className="block text-xs text-texto-suave tabular-nums">
                  depois da saída: <strong className={saldo - valorDigitado < 0 ? "text-perigo" : "text-verde"}>{moeda(saldo - valorDigitado)}</strong>
                </span>
              )}
            </span>
          </div>
        )}
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Motivo da saída">
          {MOTIVOS.map((m) => (
            <button
              key={m.valor}
              type="button"
              role="radio"
              aria-checked={motivo === m.valor}
              onClick={() => setMotivo(m.valor)}
              className={cn("min-h-11 rounded-xl border px-2 text-sm font-medium", motivo === m.valor ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
            >
              {m.rotulo}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Retirada em">
          {(["dinheiro", "pix"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={forma === f}
              onClick={() => setForma(f)}
              className={cn("min-h-11 rounded-xl border px-2 text-sm font-medium", forma === f ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
            >
              Retirada em {ROTULO_FORMA_SAIDA[f]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Campo rotulo="Valor (R$)" obrigatorio>
            {(id) => <Input id={id} inputMode="decimal" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 50,00" />}
          </Campo>
          <Campo rotulo={motivo === "outro" ? "Motivo" : "Descrição (opcional)"} obrigatorio={motivo === "outro"}>
            {(id) => (
              <Input
                id={id}
                maxLength={189}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder={motivo === "compra_mercadoria" ? "Ex.: gelo, carvão" : motivo === "servico" ? "Ex.: frete, conserto" : "Ex.: troco para o banco"}
              />
            )}
          </Campo>
        </div>
        {ficaDepois && forma && (
          <p className="rounded-xl border border-linha px-3 py-2 text-sm text-verde">
            Depois desta retirada, hoje fica em dinheiro <strong className={cn("tabular-nums", ficaDepois.dinheiro < 0 && "text-perigo")}>{moeda(ficaDepois.dinheiro)}</strong> e em PIX{" "}
            <strong className={cn("tabular-nums", ficaDepois.pix < 0 && "text-perigo")}>{moeda(ficaDepois.pix)}</strong>.
          </p>
        )}
        <p className="text-xs text-texto-suave">A saída desconta do Saldo do caixa e pede a senha do ADM.</p>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}

        <section className="mt-1 grid gap-2 border-t border-linha pt-3">
          <p className="flex justify-between text-sm font-semibold text-verde">
            <span>Saídas de hoje</span>
            <span className="tabular-nums">{moeda(totalHoje)}</span>
          </p>
          {totalHoje > 0 && (
            <p className="-mt-1 flex justify-between text-xs text-texto-suave">
              <span>Dinheiro {moeda(totalForma("dinheiro"))}</span>
              <span>PIX {moeda(totalForma("pix"))}</span>
            </p>
          )}
          {fica && entrou && (
            <div className="grid gap-1.5 rounded-xl border border-linha bg-offwhite/60 p-3">
              <p className="text-sm font-semibold text-verde">Hoje, depois das retiradas, fica</p>
              <div className="grid grid-cols-2 gap-2">
                {(["dinheiro", "pix"] as const).map((f) => (
                  <div key={f} className="rounded-lg border border-linha bg-superficie p-2">
                    <p className="text-xs text-texto-suave">Em {ROTULO_FORMA_SAIDA[f]}</p>
                    <p className={cn("text-lg font-bold tabular-nums", fica[f] < 0 ? "text-perigo" : "text-verde")}>{moeda(fica[f])}</p>
                    <p className="text-xs text-texto-suave tabular-nums">
                      vendas {moeda(entrou[f])} − retiradas {moeda(totalForma(f))}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {saidas.length === 0 ? (
            <p className="text-sm text-texto-suave">Nenhuma saída hoje.</p>
          ) : (
            <ul className="grid gap-1.5">
              {saidas.map((s) => {
                const { forma: f, texto } = lerFormaSaida(s.descricao);
                return (
                <li key={s.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", s.estornada && "opacity-60")}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("font-medium text-verde", s.estornada && "line-through")}>{texto}</span>
                    {f && <Badge className="ml-1.5 align-middle">{ROTULO_FORMA_SAIDA[f]}</Badge>}
                    <span className="block text-xs text-texto-suave">
                      {dataHoraBR(s.created_at)}
                      {s.quem ? ` · ${s.quem}` : ""}
                    </span>
                    {s.saldo_antes !== null && s.saldo_antes !== undefined && s.saldo_depois !== null && s.saldo_depois !== undefined && (
                      <span className="block text-xs text-texto-suave tabular-nums">
                        saldo {moeda(Number(s.saldo_antes))} → {moeda(Number(s.saldo_depois))}
                      </span>
                    )}
                  </span>
                  {s.estornada ? <Badge>desfeita</Badge> : <span className="font-semibold text-perigo tabular-nums">− {moeda(s.valor)}</span>}
                  {!s.estornada && (
                    <button type="button" aria-label={`Desfazer a saída ${texto}`} title="Desfazer" onClick={() => void desfazer(s)} className="flex size-9 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite">
                      <Undo2 className="size-4" />
                    </button>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Dialogo>
  );
}
