import { useMemo } from "react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { contaDoDia, lerRelatorio, produtosDoDia, type RelatorioDia } from "@/modules/deu-sede/domain/caixinhaRelatorio";
import { dataBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { ROTULO_FORMA } from "@/modules/deu-sede/domain/saudeFinanceira";
import { cn } from "@/lib/utils";

// Relatório do dia (0116): abre pelo botão "Relatório" no dia a dia das Caixinhas.
// Escrito para quem não é do ramo entender. Só lê: não mexe em nada.

export function RelatorioDiaDialogo({ dia, aoFechar }: { dia: string; aoFechar: () => void }) {
  const { dados, erro } = useConsulta<RelatorioDia>("caixinha_relatorio_dia", { dia });
  const r = useMemo(() => (dados ? lerRelatorio(dados) : null), [dados]);
  return (
    <Dialogo aberto titulo={`Relatório de ${dataBR(dia)}`} aoFechar={aoFechar}>
      {r ? <Conteudo r={r} /> : erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
    </Dialogo>
  );
}

function Linha({ rotulo, valor, detalhe, forte, tom }: { rotulo: string; valor: number; detalhe?: string; forte?: boolean; tom?: "perigo" | "sucesso" }) {
  return (
    <li className="flex items-baseline justify-between gap-3 border-b border-linha py-2 last:border-0">
      <span className="min-w-0">
        <span className={cn("text-verde", forte && "font-semibold")}>{rotulo}</span>
        {detalhe && <span className="block text-xs text-texto-suave">{detalhe}</span>}
      </span>
      <strong className={cn("shrink-0 tabular-nums", tom === "perigo" ? "text-perigo" : tom === "sucesso" ? "text-sucesso" : "text-verde")}>{moeda(valor)}</strong>
    </li>
  );
}

function Conteudo({ r }: { r: RelatorioDia }) {
  const c = contaDoDia(r);
  const somaPercentual = r.caixinhas.reduce((s, x) => s + x.percentual, 0);
  const produtos = produtosDoDia(r.produtos);
  if (r.vendas === 0) return <p className="text-sm text-texto-suave">Nenhuma venda neste dia.</p>;
  return (
    <div className="grid gap-5 text-sm">
      <section className="grid gap-2">
        <h3 className="font-semibold text-verde">Resumo do dia</h3>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Vendeu", r.total],
            ["A mercadoria custou", r.custo],
            ["Lucro", c.lucro],
          ].map(([rotulo, v]) => (
            <div key={rotulo as string} className="rounded-xl border border-linha p-2">
              <span className="block text-xs text-texto-suave">{rotulo}</span>
              <strong className={cn("block text-base tabular-nums", (v as number) < 0 ? "text-perigo" : "text-verde")}>{moeda(v as number)}</strong>
            </div>
          ))}
        </div>
        <p className="text-texto-suave">
          Foram {r.vendas} {r.vendas === 1 ? "venda" : "vendas"}, somando {moeda(r.total)}. A mercadoria que saiu custou {moeda(r.custo)} para a loja. O que ficou em cima disso é o
          lucro: {moeda(c.lucro)}, ou seja, de cada R$ 10 vendidos, {moeda(c.deCada10)} foram lucro ({numero(c.margem, 1)}%).
        </p>
        {(r.descontos > 0 || r.entregas > 0 || r.canceladas > 0) && (
          <ul className="grid gap-0.5 text-xs text-texto-suave">
            {r.descontos > 0 && <li>Foram dados {moeda(r.descontos)} de desconto (já descontados do total).</li>}
            {r.entregas > 0 && <li>O total inclui {moeda(r.entregas)} de taxa de entrega.</li>}
            {r.canceladas > 0 && <li>{r.canceladas === 1 ? "1 venda cancelada não entra" : `${r.canceladas} vendas canceladas não entram`} na conta.</li>}
          </ul>
        )}
        {r.sem_custo > 0 && (
          <Aviso tom="atencao">
            {r.sem_custo === 1 ? "1 item foi vendido" : `${r.sem_custo} itens foram vendidos`} sem custo cadastrado. Nesses, o lucro conta como se a mercadoria custasse zero, então o lucro real
            pode ser um pouco menor.
          </Aviso>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="font-semibold text-verde">Para onde vai o dinheiro</h3>
        <p className="text-texto-suave">
          As caixinhas separam {numero(somaPercentual, 2)}% do total vendido (não do lucro). O resto paga a mercadoria de volta e o que sobra fica no caixa.
        </p>
        <ul>
          <Linha rotulo="Repor a mercadoria" detalhe="O que a mercadoria vendida custou" valor={r.custo} />
          {r.caixinhas.map((x) => (
            <Linha
              key={x.id}
              rotulo={`Caixinha ${x.nome} (${numero(x.percentual, 2)}%)`}
              detalhe={x.falta > 0 ? (x.retirado > 0 ? `Já tirou ${moeda(x.retirado)}, falta ${moeda(x.falta)}` : "Ainda não retirado") : "Já retirado"}
              valor={x.separar}
            />
          ))}
          <Linha rotulo={c.sobra < 0 ? "Faltou do lucro" : "Sobra do lucro no caixa"} valor={c.sobra} forte tom={c.sobra < 0 ? "perigo" : "sucesso"} />
        </ul>
        {c.sobra < 0 ? (
          <Aviso tom="atencao">
            Neste dia as caixinhas pediram {moeda(-c.sobra)} a mais do que o lucro. Essa diferença sai do dinheiro que seria para repor a mercadoria.
          </Aviso>
        ) : (
          <p className="text-texto-suave">
            Do lucro de {moeda(c.lucro)}, as caixinhas levam {moeda(c.caixinhas)} e sobram {moeda(c.sobra)} no caixa.
          </p>
        )}
      </section>

      {r.formas.length > 0 && (
        <section className="grid gap-2">
          <h3 className="font-semibold text-verde">Como os clientes pagaram</h3>
          <ul>
            {r.formas.map((f) => (
              <Linha key={f.forma} rotulo={ROTULO_FORMA[f.forma] ?? f.forma} detalhe={`${f.vendas} ${f.vendas === 1 ? "venda" : "vendas"}`} valor={f.valor} />
            ))}
          </ul>
        </section>
      )}

      {produtos.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl border border-linha px-3 font-semibold text-verde">
            O que vendeu <Badge>{produtos.length} produtos</Badge>
          </summary>
          <ul className="mt-2">
            {produtos.map((p) => (
              <li key={p.nome} className="flex items-baseline justify-between gap-3 border-b border-linha py-2 last:border-0">
                <span className="min-w-0">
                  <span className="text-verde">{p.nome}</span>
                  <span className="block text-xs text-texto-suave tabular-nums">
                    {numero(p.quantidade, 2)} × · lucro {moeda(p.lucro)}
                  </span>
                </span>
                <strong className="shrink-0 tabular-nums text-verde">{moeda(p.valor)}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
