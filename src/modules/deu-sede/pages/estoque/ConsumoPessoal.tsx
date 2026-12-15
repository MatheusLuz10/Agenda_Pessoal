import { useMemo, useState } from "react";
import { Copy, Coffee, FileSpreadsheet, FileText, MessageSquareText } from "lucide-react";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Select } from "@/modules/deu-sede/components/ui/input";
import { FiltroPeriodo } from "@/modules/deu-sede/components/FiltroPeriodo";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { exportarExcel, exportarPdf, type Relatorio } from "@/modules/deu-sede/exportar";
import { periodoDoAtalho, type Periodo } from "@/modules/deu-sede/domain/periodo";
import { descreverQuem, montarConsumo, totaisPorPessoa, type ItemConsumo } from "@/modules/deu-sede/domain/consumoPessoal";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";
import { useSenha } from "@/modules/deu-sede/senha";
import { veBraseiro } from "@/modules/deu-sede/acessoBraseiro";

// RELATÓRIO DE CONSUMO PESSOAL (migração 0043): o que saiu como consumo
// pessoal na DEU SEDE! e no Braseiro, quem consumiu e quanto vale.

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const qtd = (q: number, u: "un" | "g") => (u === "g" ? (Math.abs(q) >= 1000 ? `${(q / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : `${q.toLocaleString("pt-BR")} g`) : `${q.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} un`);
const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

export function ConsumoPessoal() {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("mes"));
  const [pessoa, setPessoa] = useState("");
  const [origem, setOrigem] = useState("");
  const [texto, setTexto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // antes da opção "Consumo pessoal" existir, usava-se "Consumo interno"
  const [incluirInterno, setIncluirInterno] = useState(false);
  const { dados, erro: erroConsulta } = useConsulta<{ itens: ItemConsumo[]; antes?: number; mais_antigo?: string | null }>("relatorio_consumo_pessoal", {
    de: periodo.de,
    ate: periodo.ate,
    incluir_interno: incluirInterno,
  });
  const antes = dados?.antes ?? 0;

  // o que é do BRASEIRO só aparece para administradores
  const { operador, autorizador } = useSenha();
  const braseiro = veBraseiro(operador, autorizador);
  const todas = useMemo(() => montarConsumo(dados?.itens ?? []).filter((l) => braseiro || l.origem !== "braseiro"), [dados, braseiro]);
  const pessoas = useMemo(() => [...new Set(todas.flatMap((l) => (l.quem.length ? l.quem : ["Não informado"])))].sort(), [todas]);
  const linhas = todas.filter(
    (l) =>
      (!origem || l.origem === origem) &&
      (!pessoa || (pessoa === "ambos" ? l.quem.length > 1 : pessoa === "Não informado" ? l.quem.length === 0 : l.quem.includes(pessoa))),
  );
  const totais = totaisPorPessoa(linhas);
  const totalCusto = linhas.reduce((s, l) => s + l.valorCusto, 0);
  const totalVenda = linhas.reduce((s, l) => s + (l.valorVenda ?? 0), 0);

  function relatorio(): Relatorio {
    return {
      titulo: "Consumo pessoal",
      empresa: "Distribuidora DEU SEDE! e BRASEIRO",
      subtitulo: "Consumo pessoal",
      periodo: `${dataBR(periodo.de)} a ${dataBR(periodo.ate)}`,
      filtros: [pessoa && `Pessoa: ${pessoa === "ambos" ? "os dois" : pessoa}`, origem && `Origem: ${origem === "deusede" ? "DEU SEDE!" : "Braseiro"}`].filter(Boolean) as string[],
      resumo: [
        ["Itens", String(linhas.length)],
        ["Valor de custo", moeda(totalCusto)],
        ["Valor de venda (DEU SEDE!)", moeda(totalVenda)],
        ...totais.map((t) => [`${t.nome} (custo / venda)`, `${moeda(t.custo)} / ${moeda(t.venda)}`] as [string, string]),
      ],
      tabelas: [
        {
          titulo: "Por pessoa (o que foi dos dois conta metade para cada um)",
          colunas: [{ titulo: "Pessoa" }, { titulo: "Itens sozinho", formato: "numero" }, { titulo: "Itens com o outro", formato: "numero" }, { titulo: "Custo", formato: "moeda" }, { titulo: "Venda", formato: "moeda" }],
          linhas: totais.map((t) => [t.nome, t.sozinho, t.dividido, t.custo, t.venda]),
        },
        {
          titulo: "O que saiu",
          colunas: [
            { titulo: "Data", formato: "data" },
            { titulo: "Onde" },
            { titulo: "Quem" },
            { titulo: "Produto" },
            { titulo: "Quantidade" },
            { titulo: "Custo unitário", formato: "moeda4" },
            { titulo: "Valor de custo", formato: "moeda" },
            { titulo: "Valor de venda", formato: "moeda" },
          ],
          linhas: linhas.map((l) => [l.dia, l.origem === "deusede" ? "DEU SEDE!" : "Braseiro", descreverQuem(l.quem), l.produto, qtd(Number(l.quantidade), l.unidade), l.custo_unitario, l.valorCusto, l.valorVenda]),
          totais: ["Total", null, null, null, null, null, Math.round(totalCusto * 100) / 100, Math.round(totalVenda * 100) / 100],
        },
      ],
      observacao: "Custo da DEU SEDE!: o da última entrada antes da saída (ou o custo cadastrado). Braseiro: custo médio das compras do insumo.",
    };
  }
  async function exportar(tipo: "excel" | "pdf") {
    setErro(null);
    try {
      await (tipo === "pdf" ? exportarPdf(relatorio()) : exportarExcel(relatorio()));
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  function gerarTexto() {
    const out = [`*Consumo pessoal* — ${dataBR(periodo.de)} a ${dataBR(periodo.ate)}`, ""];
    for (const t of totais) out.push(`*${t.nome}*: custo ${moeda(t.custo)}${t.venda ? ` · venda ${moeda(t.venda)}` : ""}`);
    out.push("", `Total: custo ${moeda(totalCusto)} · venda ${moeda(totalVenda)}`, "");
    for (const l of linhas) out.push(`${dataBR(l.dia)} · ${descreverQuem(l.quem)} · ${l.produto} · ${qtd(Number(l.quantidade), l.unidade)} · ${moeda(l.valorCusto)}`);
    setTexto(out.join("\n"));
  }

  return (
    <div className="flex flex-col gap-3">
      <FiltroPeriodo valor={periodo} aoMudar={setPeriodo} comHoje />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select aria-label="Pessoa" value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
            <option value="">Todas as pessoas</option>
            {pessoas.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value="ambos">Os dois juntos</option>
          </Select>
          <Select aria-label="Onde" value={origem} onChange={(e) => setOrigem(e.target.value)}>
            <option value="">{braseiro ? "DEU SEDE! e Braseiro" : "Tudo"}</option>
            <option value="deusede">Só DEU SEDE!</option>
            {braseiro && <option value="braseiro">Só Braseiro</option>}
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="contorno" size="sm" onClick={gerarTexto} disabled={!linhas.length}>
            <MessageSquareText className="size-4" /> Ver em texto
          </Button>
          <Button variant="contorno" size="sm" onClick={() => void exportar("excel")} disabled={!linhas.length}>
            <FileSpreadsheet className="size-4" /> Excel
          </Button>
          <Button variant="contorno" size="sm" onClick={() => void exportar("pdf")} disabled={!linhas.length}>
            <FileText className="size-4" /> PDF
          </Button>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-texto">
        <input type="checkbox" className="size-4 accent-verde" checked={incluirInterno} onChange={(e) => setIncluirInterno(e.target.checked)} />
        Incluir também as saídas lançadas como “Consumo interno” (antes da opção “Consumo pessoal” existir)
      </label>
      {antes > 0 && dados?.mais_antigo && (
        <Aviso tom="atencao">
          <span className="flex flex-wrap items-center gap-2">
            Há {antes} {antes === 1 ? "lançamento" : "lançamentos"} de consumo pessoal antes de {dataBR(periodo.de)}.
            <Button variant="contorno" size="sm" onClick={() => setPeriodo({ atalho: "personalizado", de: dados.mais_antigo!.slice(0, 10), ate: periodo.ate })}>
              Ver desde {dataBR(dados.mais_antigo)}
            </Button>
          </span>
        </Aviso>
      )}
      {(erro || erroConsulta) && <Aviso tom="erro">{erro || erroConsulta}</Aviso>}
      {!dados && !erroConsulta && <Carregando />}
      {dados && !linhas.length && (
        <Vazio icone={Coffee} titulo="Nenhum consumo pessoal no período">
          Registre em Estoque → Entrada / saída → Saída → "Consumo pessoal" (e escolha quem consumiu).
        </Vazio>
      )}
      {linhas.length > 0 && (
        <>
          {/* totais */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-linha bg-superficie p-3">
              <p className="text-xs text-texto-suave uppercase">Total do período</p>
              <p className="text-xl font-black text-verde">{moeda(totalCusto)}</p>
              <p className="text-xs text-texto-suave">de custo · {moeda(totalVenda)} se fosse vendido</p>
            </div>
            {totais.map((t) => (
              <div key={t.nome} className="rounded-2xl border border-linha bg-superficie p-3">
                <p className="text-xs text-texto-suave uppercase">{t.nome}</p>
                <p className="text-xl font-black text-verde">{moeda(t.custo)}</p>
                <p className="text-xs text-texto-suave">
                  de custo · {moeda(t.venda)} de venda · {t.sozinho} sozinho{t.dividido ? `, ${t.dividido} com o outro (metade)` : ""}
                </p>
              </div>
            ))}
          </div>
          {/* tabela */}
          <ComBusca recuo={false} placeholder="Pesquisar produto, pessoa ou motivo">
          <div className="overflow-x-auto rounded-2xl border border-linha bg-superficie">
            <table className="w-full min-w-[42rem] text-sm">
              <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-texto-suave uppercase">
                <tr>
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Quem</th>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2 text-right">Quantidade</th>
                  <th className="px-3 py-2 text-right">Custo</th>
                  <th className="px-3 py-2 text-right">Venda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha">
                {linhas.map((l) => (
                  <tr key={`${l.origem}-${l.id}`}>
                    <td className="px-3 py-2 tabular-nums">{dataBR(l.dia)}</td>
                    <td className="px-3 py-2">
                      {descreverQuem(l.quem)}
                      {l.quem.length === 0 && <span className="block text-xs text-texto-suave">lançado antes da escolha de quem</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold text-verde">{l.produto}</span> <Badge tone={l.origem === "deusede" ? "verde" : "marrom"}>{l.origem === "deusede" ? "DEU SEDE!" : "Braseiro"}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{qtd(Number(l.quantidade), l.unidade)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{moeda(l.valorCusto)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.valorVenda === null ? "—" : moeda(l.valorVenda)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-linha font-bold text-verde">
                  <td className="px-3 py-2" colSpan={4}>
                    Total
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{moeda(totalCusto)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{moeda(totalVenda)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          </ComBusca>
        </>
      )}
      {texto !== null && (
        <Dialogo aberto titulo="Consumo pessoal em texto" aoFechar={() => setTexto(null)}>
          <pre className="max-h-[55vh] overflow-auto rounded-xl bg-offwhite p-3 text-xs whitespace-pre-wrap text-texto">{texto}</pre>
          <div className="mt-3 flex justify-end">
            <Button variant="contorno" onClick={() => void navigator.clipboard?.writeText(texto).catch(() => undefined)}>
              <Copy className="size-4" /> Copiar
            </Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}
