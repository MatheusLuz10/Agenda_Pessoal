import { useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, HandCoins, Lock, Wallet } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import type { ExtratoCaixa } from "@/modules/deu-sede/data/tipos";
import { dataBR, hojeISO, lerDecimal, moeda, somarDias } from "@/modules/deu-sede/domain/formatos";
import { descricaoComForma, lerFormaSaida, ROTULO_FORMA_SAIDA, type FormaSaida } from "@/modules/deu-sede/domain/formaSaida";
import { FecharCaixaDialogo } from "@/modules/deu-sede/pages/FecharCaixa";
import { SaidaCaixaDialogo } from "@/modules/deu-sede/pages/SaidaCaixa";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// CAIXA: saldo, movimentação manual (entrou / saiu) e o extrato.
// A entrada usa movimentar_caixa (0016) e a saída registrar_saida_caixa (0071),
// que dá para desfazer. As duas mexem no saldo e não contam como venda.

type Tipo = "entrada" | "saida";
const PERIODOS = [
  { dias: 0, rotulo: "Hoje" },
  { dias: 6, rotulo: "7 dias" },
  { dias: 29, rotulo: "30 dias" },
];

export function CaixaPage() {
  const [dias, setDias] = useState(6);
  const [fechando, setFechando] = useState(false);
  const [verSaidas, setVerSaidas] = useState(false);
  const hoje = hojeISO();
  const { dados, erro } = useConsulta<ExtratoCaixa>("caixa", { de: somarDias(hoje, -dias), ate: hoje });

  return (
    <>
      <PageHeader
        title="Caixa"
        description="Quanto tem no caixa e tudo o que entrou e saiu."
        actions={
          <>
            <Button onClick={() => setFechando(true)}>
              <Lock className="size-4" /> Fechar caixa
            </Button>
            <Button variant="contorno" onClick={() => setVerSaidas(true)}>
              <HandCoins className="size-4" /> Saídas de hoje
            </Button>
          </>
        }
      />
      <div className="grid gap-4">
        {erro && <Aviso tom={dados ? "atencao" : "erro"}>{erro}</Aviso>}
        <Movimentar saldo={dados ? Number(dados.saldo) : null} />
        <Card className="grid gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-verde">Movimentos</h2>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Período">
              {PERIODOS.map((p) => (
                <Opcao key={p.dias} marcada={dias === p.dias} aoEscolher={() => setDias(p.dias)}>
                  {p.rotulo}
                </Opcao>
              ))}
            </div>
          </div>
          {dados ? <Extrato d={dados} /> : !erro && <Carregando />}
        </Card>
      </div>
      {fechando && <FecharCaixaDialogo aoFechar={() => setFechando(false)} />}
      {verSaidas && <SaidaCaixaDialogo aoFechar={() => setVerSaidas(false)} />}
    </>
  );
}

function Opcao({ marcada, aoEscolher, children }: { marcada: boolean; aoEscolher: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={marcada}
      onClick={aoEscolher}
      className={cn("flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium", marcada ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
    >
      {children}
    </button>
  );
}

function Movimentar({ saldo }: { saldo: number | null }) {
  const { confirmarComSenha, operador } = useSenha();
  const [tipo, setTipo] = useState<Tipo>("entrada");
  const [forma, setForma] = useState<FormaSaida | null>(null);
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const entrada = tipo === "entrada";
  const assinatura = operador?.nome ? ` · por ${operador.nome}` : "";

  function limpar() {
    setValor("");
    setDescricao("");
    setForma(null);
  }

  async function salvar() {
    const v = lerDecimal(valor);
    setAviso(null);
    if (v === null || Number.isNaN(v) || v <= 0) return setErro("Informe o valor.");
    if (v > 100000) return setErro("Valor muito alto. Confira.");
    if (!forma) return setErro("Escolha dinheiro ou Pix.");
    if (descricao.trim().length < 3) return setErro("Escreva o motivo.");
    setErro(null);
    const oQue = `${entrada ? "Entrada" : "Saída"} de ${moeda(v)} em ${ROTULO_FORMA_SAIDA[forma]}`;
    setSalvando(true);
    try {
      if (!(await confirmarComSenha(oQue))) return;
      const texto = descricaoComForma(forma, descricao.trim() + assinatura);
      if (entrada) await executar("movimentar_caixa", { tipo: "entrada", valor: v, descricao: texto, data: hojeISO() });
      else await executar("registrar_saida_caixa", { valor: v, motivo: "outro", descricao: texto });
      setAviso(`${oQue} lançada.`);
      limpar();
    } catch (e) {
      if (e instanceof PendenteOffline) {
        setAviso(`Sem internet: ${oQue.toLowerCase()} ficou guardada e vai sozinha quando a conexão voltar.`);
        limpar();
      } else setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Card className="grid gap-4 p-4 sm:p-6">
      <div>
        <p className="text-sm text-texto-suave">Saldo do caixa (dinheiro + Pix)</p>
        <p className={cn("text-4xl font-bold tabular-nums", saldo !== null && saldo < 0 ? "text-perigo" : "text-verde")}>{saldo === null ? "—" : moeda(saldo)}</p>
      </div>
      <form
        className="grid gap-3 border-t border-linha pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!salvando) void salvar();
        }}
      >
        <h2 className="text-base font-semibold text-verde">Movimentação manual</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Entrou ou saiu">
            <Opcao marcada={entrada} aoEscolher={() => setTipo("entrada")}>
              <ArrowDownLeft className="size-4" /> Entrou
            </Opcao>
            <Opcao marcada={!entrada} aoEscolher={() => setTipo("saida")}>
              <ArrowUpRight className="size-4" /> Saiu
            </Opcao>
          </div>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Forma">
            {(["dinheiro", "pix"] as const).map((f) => (
              <Opcao key={f} marcada={forma === f} aoEscolher={() => setForma(f)}>
                {ROTULO_FORMA_SAIDA[f]}
              </Opcao>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Campo rotulo="Valor (R$)" obrigatorio>
            {(id) => <Input id={id} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 50,00" />}
          </Campo>
          <Campo rotulo="Motivo" obrigatorio>
            {(id) => (
              <Input id={id} maxLength={189 - assinatura.length} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={entrada ? "Ex.: troco colocado na gaveta" : "Ex.: gelo, frete"} />
            )}
          </Campo>
        </div>
        <p className="text-xs text-texto-suave">Não conta como venda. Venda continua sendo lançada no PDV. Errou uma entrada? Lance uma saída do mesmo valor.</p>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
        <Button type="submit" className="min-h-11 sm:justify-self-start" disabled={salvando}>
          {salvando ? "Lançando…" : entrada ? "Lançar entrada" : "Lançar saída"}
        </Button>
      </form>
    </Card>
  );
}

function Extrato({ d }: { d: ExtratoCaixa }) {
  return (
    <>
      <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-texto-suave">
        <span>
          Entrou <strong className="text-verde tabular-nums">{moeda(Number(d.entradas))}</strong>
        </span>
        <span>
          Saiu <strong className="text-perigo tabular-nums">{moeda(Number(d.saidas))}</strong>
        </span>
      </p>
      {d.movimentos.length === 0 ? (
        <Vazio icone={Wallet} titulo="Nenhum movimento">
          Nada entrou nem saiu neste período.
        </Vazio>
      ) : (
        <ul className="grid gap-1.5">
          {d.movimentos.map((m, i) => {
            const v = Number(m.valor);
            const { forma, texto } = lerFormaSaida(m.descricao);
            return (
              <li key={`${m.data}-${m.origem}-${i}`} className="flex items-center gap-3 rounded-xl border border-linha px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium break-words text-verde">{texto}</span>
                  {forma && <Badge className="ml-1.5 align-middle">{ROTULO_FORMA_SAIDA[forma]}</Badge>}
                  <span className="block text-xs text-texto-suave">{dataBR(m.data)}</span>
                </span>
                <span className={cn("shrink-0 font-semibold tabular-nums", v < 0 ? "text-perigo" : "text-verde")}>
                  {v < 0 ? "−" : "+"} {moeda(Math.abs(v))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
