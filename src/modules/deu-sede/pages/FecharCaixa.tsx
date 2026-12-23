import { useState } from "react";
import { History } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import {
  dataHoraBR,
  hojeISO,
  lerDecimal,
  moeda,
} from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// FECHAR O CAIXA DO DIA (0076): confere o dinheiro da gaveta.
// Dinheiro esperado = troco do início + vendas em dinheiro do dia. As saídas
// de caixa NÃO entram na conta do dia (saem do saldo total); aparecem só
// para informação. As entradas extras (0102) também: entram no saldo total
// e aparecem só para informação. Fechar não trava o PDV: dá para fechar o dia de novo.

interface Fechamento {
  id: string;
  dia: string;
  troco_inicial: number;
  vendas_qtd: number;
  vendas_total: number;
  vendas_dinheiro: number;
  vendas_pix: number;
  vendas_debito: number;
  vendas_credito: number;
  vendas_outro: number;
  canceladas_qtd: number;
  saidas_dinheiro: number;
  saidas_pix: number;
  esperado_dinheiro: number;
  contado_dinheiro: number;
  diferenca: number;
  fica_na_gaveta: number;
  observacoes: string;
  fechado_por: string | null;
  fechado_em: string;
  historico: unknown[];
}
interface Previa {
  dia: string;
  vendas_qtd: number;
  vendas_total: number;
  vendas_dinheiro: number;
  vendas_pix: number;
  vendas_debito: number;
  vendas_credito: number;
  vendas_outro: number;
  canceladas_qtd: number;
  saidas_dinheiro: number;
  saidas_pix: number;
  saidas_total: number;
  entradas_dinheiro?: number;
  entradas_pix?: number;
  entradas_total?: number;
  troco_sugerido: number;
  fechamento: Fechamento | null;
  vendas_depois_do_fechamento: number | null;
}

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const campoValor = (v: number) =>
  Number(v) ? String(Number(v)).replace(".", ",") : "";

/** Diferença: sobra (verde), falta (vermelho) ou certo. */
function Diferenca({ valor }: { valor: number }) {
  const v = Math.round(Number(valor) * 100) / 100;
  if (v === 0)
    return (
      <span className="font-bold text-sucesso">Certo (sem diferença)</span>
    );
  return (
    <span
      className={cn(
        "font-bold tabular-nums",
        v > 0 ? "text-sucesso" : "text-perigo",
      )}
    >
      {v > 0 ? `Sobrou ${moeda(v)}` : `Faltou ${moeda(-v)}`}
    </span>
  );
}

export function FecharCaixaDialogo({ aoFechar }: { aoFechar: () => void }) {
  const [dia, setDia] = useState(() => hojeISO());
  const [aba, setAba] = useState<"fechar" | "historico">("fechar");
  const previa = useConsulta<Previa>("caixa_fechamento_previa", { dia });
  const historico = useConsulta<Fechamento[]>(
    "caixa_fechamentos",
    aba === "historico" ? {} : null,
  );
  const p = previa.dados;

  return (
    <Dialogo
      aberto
      titulo="Fechar caixa do dia"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Fechar janela
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-end gap-2">
          <Campo rotulo="Dia">
            {(id) => (
              <Input
                id={id}
                type="date"
                value={dia}
                max={hojeISO()}
                onChange={(e) => e.target.value && setDia(e.target.value)}
                className="w-44"
              />
            )}
          </Campo>
          <Button
            variant={aba === "historico" ? "primario" : "contorno"}
            size="sm"
            onClick={() => setAba(aba === "historico" ? "fechar" : "historico")}
          >
            <History className="size-4" />{" "}
            {aba === "historico" ? "Voltar a fechar" : "Fechamentos anteriores"}
          </Button>
        </div>

        {aba === "historico" ? (
          historico.erro ? (
            <Aviso tom="erro">{historico.erro}</Aviso>
          ) : !historico.dados ? (
            <Carregando />
          ) : !historico.dados.length ? (
            <p className="text-sm text-texto-suave">
              Nenhum caixa fechado ainda.
            </p>
          ) : (
            <ul className="grid gap-2">
              {historico.dados.map((f) => (
                <li
                  key={f.id}
                  className="rounded-xl border border-linha p-3 text-sm"
                >
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-verde">{dataBR(f.dia)}</strong>
                    <Diferenca valor={f.diferenca} />
                  </p>
                  <p className="text-xs text-texto-suave">
                    Vendido {moeda(f.vendas_total)} ({f.vendas_qtd} vendas) ·
                    dinheiro {moeda(f.vendas_dinheiro)} · PIX{" "}
                    {moeda(f.vendas_pix)} · cartão{" "}
                    {moeda(Number(f.vendas_debito) + Number(f.vendas_credito))}
                  </p>
                  <p className="text-xs text-texto-suave">
                    Esperado na gaveta {moeda(f.esperado_dinheiro)} · contado{" "}
                    {moeda(f.contado_dinheiro)} · ficou{" "}
                    {moeda(f.fica_na_gaveta)}
                  </p>
                  <p className="text-xs text-texto-suave">
                    Fechado em {dataHoraBR(f.fechado_em)}
                    {f.fechado_por ? ` por ${f.fechado_por}` : ""}
                    {f.historico?.length
                      ? ` · fechado ${f.historico.length + 1} vezes`
                      : ""}
                    {f.observacoes ? ` · ${f.observacoes}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : previa.erro ? (
          <Aviso tom="erro">{previa.erro}</Aviso>
        ) : !p ? (
          <Carregando />
        ) : (
          <>
            {p.fechamento && (
              <Aviso tom="info">
                Este dia já foi fechado em {dataHoraBR(p.fechamento.fechado_em)}
                {p.fechamento.fechado_por
                  ? ` por ${p.fechamento.fechado_por}`
                  : ""}
                : <Diferenca valor={p.fechamento.diferenca} />.
                {Number(p.vendas_depois_do_fechamento) > 0 &&
                  ` Depois disso houve ${p.vendas_depois_do_fechamento} venda(s): feche de novo para incluir.`}
              </Aviso>
            )}
            <section className="grid gap-1 rounded-xl border border-linha p-3 text-sm">
              <p className="mb-1 font-semibold text-verde">Vendas do dia</p>
              <Linha
                rotulo={`Total vendido (${p.vendas_qtd} vendas)`}
                valor={moeda(p.vendas_total)}
                forte
              />
              <Linha rotulo="Dinheiro" valor={moeda(p.vendas_dinheiro)} />
              <Linha rotulo="PIX" valor={moeda(p.vendas_pix)} />
              <Linha rotulo="Débito" valor={moeda(p.vendas_debito)} />
              <Linha rotulo="Crédito" valor={moeda(p.vendas_credito)} />
              {Number(p.vendas_outro) > 0 && (
                <Linha rotulo="Outro" valor={moeda(p.vendas_outro)} />
              )}
              {p.canceladas_qtd > 0 && (
                <p className="text-xs text-texto-suave">
                  {p.canceladas_qtd} venda(s) cancelada(s) — fora das contas.
                </p>
              )}
              {Number(p.saidas_total) > 0 && (
                <p className="mt-1 text-xs text-texto-suave">
                  Saídas de caixa no dia: {moeda(p.saidas_total)} (dinheiro{" "}
                  {moeda(p.saidas_dinheiro)} · PIX {moeda(p.saidas_pix)}). Elas
                  saem do saldo total do caixa e não entram nesta conta.
                </p>
              )}
              {Number(p.entradas_total) > 0 && (
                <p className="mt-1 text-xs text-texto-suave">
                  Entradas extras no dia: {moeda(Number(p.entradas_total))} (dinheiro{" "}
                  {moeda(Number(p.entradas_dinheiro))} · PIX {moeda(Number(p.entradas_pix))}). Elas
                  entram no saldo total do caixa e não entram nesta conta.
                </p>
              )}
            </section>

            <FormFechar
              key={p.dia}
              p={p}
              dia={dia}
            />
            {p.fechamento && (
              <Badge className="justify-self-start">
                Fechado {(p.fechamento.historico?.length ?? 0) + 1}× neste dia
              </Badge>
            )}
          </>
        )}
      </div>
    </Dialogo>
  );
}

function Linha({
  rotulo,
  valor,
  forte,
}: {
  rotulo: string;
  valor: string;
  forte?: boolean;
}) {
  return (
    <p
      className={cn(
        "flex justify-between gap-2",
        forte ? "font-semibold text-verde" : "text-texto",
      )}
    >
      <span>{rotulo}</span>
      <span className="tabular-nums">{valor}</span>
    </p>
  );
}

function FormFechar({ p, dia }: { p: Previa; dia: string }) {
  const { confirmarComSenha, operador } = useSenha();
  const f = p.fechamento;
  const [troco, setTroco] = useState(() =>
    campoValor(f ? f.troco_inicial : p.troco_sugerido),
  );
  const [contado, setContado] = useState(() =>
    f ? campoValor(f.contado_dinheiro) : "",
  );
  const [fica, setFica] = useState(() =>
    campoValor(f ? f.fica_na_gaveta : p.troco_sugerido),
  );
  const [obs, setObs] = useState(f?.observacoes ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const trocoN = lerDecimal(troco) ?? 0;
  const contadoN = lerDecimal(contado);
  const esperado = trocoN + Number(p.vendas_dinheiro);

  async function fechar() {
    setErro(null);
    setAviso(null);
    if (contadoN === null || Number.isNaN(contadoN) || contadoN < 0)
      return setErro("Conte o dinheiro da gaveta e escreva o valor.");
    const ficaN = lerDecimal(fica) ?? 0;
    if (ficaN > contadoN)
      return setErro("O que fica na gaveta não pode ser maior que o contado.");
    if (!(await confirmarComSenha(`Fechar o caixa de ${dataBR(dia)}`))) return;
    setSalvando(true);
    try {
      const r = await executar<Fechamento>("caixa_fechar", {
        dia,
        troco_inicial: trocoN,
        contado_dinheiro: contadoN,
        fica_na_gaveta: ficaN,
        observacoes: obs.trim(),
        quem: operador?.nome,
      });
      const d = Math.round(Number(r.diferenca) * 100) / 100;
      setAviso(
        `Caixa de ${dataBR(dia)} fechado. ${d === 0 ? "Sem diferença." : d > 0 ? `Sobrou ${moeda(d)}.` : `Faltou ${moeda(-d)}.`}`,
      );
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <section className="grid gap-3 rounded-xl border border-amarelo bg-amarelo/10 p-3">
        <p className="font-semibold text-verde">Dinheiro da gaveta</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            rotulo="Troco no início do dia (R$)"
            ajuda="Vem do que ficou na gaveta no último fechamento."
          >
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={troco}
                onChange={(e) => setTroco(e.target.value)}
                placeholder="0,00"
              />
            )}
          </Campo>
          <div className="rounded-xl bg-superficie p-3 text-sm">
            <p className="text-xs text-texto-suave">Deveria ter na gaveta</p>
            <p className="text-xl font-black text-verde tabular-nums">
              {moeda(esperado)}
            </p>
            <p className="text-xs text-texto-suave">
              troco {moeda(trocoN)} + dinheiro das vendas{" "}
              {moeda(p.vendas_dinheiro)}
            </p>
          </div>
          <Campo rotulo="Quanto você contou (R$)" obrigatorio>
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={contado}
                onChange={(e) => setContado(e.target.value)}
                placeholder="Conte o dinheiro"
              />
            )}
          </Campo>
          <div className="flex items-center rounded-xl bg-superficie p-3 text-sm">
            {contadoN !== null && !Number.isNaN(contadoN) ? (
              <Diferenca valor={contadoN - esperado} />
            ) : (
              <span className="text-texto-suave">
                Digite o contado para ver a diferença.
              </span>
            )}
          </div>
          <Campo
            rotulo="Fica na gaveta para amanhã (R$)"
            ajuda="O troco do próximo dia."
          >
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={fica}
                onChange={(e) => setFica(e.target.value)}
                placeholder="0,00"
              />
            )}
          </Campo>
          <Campo rotulo="Observação (opcional)">
            {(id) => (
              <Input
                id={id}
                maxLength={300}
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                placeholder="Ex.: nota de R$ 50 rasgada"
              />
            )}
          </Campo>
        </div>
        <p className="text-xs text-texto-suave">
          Fechar não trava o PDV. Se vender depois, é só fechar o dia de novo (o
          fechamento anterior fica guardado).
        </p>
      </section>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      <Button data-principal onClick={() => void fechar()} disabled={salvando}>
        {salvando ? "Fechando…" : f ? "Fechar de novo" : "Fechar caixa"}
      </Button>
    </>
  );
}
