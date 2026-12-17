import { useState } from "react";
import { GlassWater, Plus, Save, Trash2 } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { CHAVE_COPAO, lerTiposCopao, nomeCopao, type TipoCopao } from "@/modules/deu-sede/domain/copao";
import { lerDecimal, moeda } from "@/modules/deu-sede/domain/formatos";

// PRODUTOS → COPÃO (teste, sem mexer no banco da DEU SEDE!): os tipos de
// copão, cada um com o preço, a bebida, quantos ml leva e o tamanho da
// garrafa. Fica guardado no "rascunho" do login (função que já existia).
// No PDV: Outro → Copão. Relatório de ml e garrafas: Gestão de vendas.

interface Linha {
  chave: string;
  id: string;
  nome: string;
  preco: string;
  bebida: string;
  ml: string;
  garrafa_ml: string;
  custo: string;
}
const txt = (n: number) => String(n).replace(".", ",");

export function CopaoPainel() {
  const { dados, erro } = useConsulta<{ dados?: unknown } | null>("obter_rascunho", { chave: CHAVE_COPAO });
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (dados === undefined) return <Carregando />;
  return <Editor inicial={lerTiposCopao(dados?.dados ?? null)} />;
}

function Editor({ inicial }: { inicial: TipoCopao[] }) {
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    inicial.map((t) => ({ chave: t.id, id: t.id, nome: t.nome, preco: txt(t.preco), bebida: t.bebida, ml: txt(t.ml), garrafa_ml: txt(t.garrafa_ml), custo: t.custo ? txt(t.custo) : "" })),
  );
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const mudar = (chave: string, c: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...c } : l)));

  async function salvar() {
    setErro(null);
    setAviso(null);
    const tipos: TipoCopao[] = [];
    for (const l of linhas) {
      const preco = lerDecimal(l.preco);
      const ml = lerDecimal(l.ml);
      const garrafa = lerDecimal(l.garrafa_ml);
      const custo = l.custo.trim() ? lerDecimal(l.custo) : null;
      if (custo !== null && (Number.isNaN(custo) || custo < 0)) return setErro(`Custo inválido em "${l.nome}".`);
      if (l.nome.trim().length < 2) return setErro("Escreva o nome de cada copão.");
      if (preco === null || Number.isNaN(preco) || preco <= 0) return setErro(`Preço inválido em "${l.nome}".`);
      if (ml === null || Number.isNaN(ml) || ml <= 0) return setErro(`Informe os ml de bebida em "${l.nome}".`);
      if (garrafa === null || Number.isNaN(garrafa) || garrafa <= 0) return setErro(`Informe o tamanho da garrafa (ml) em "${l.nome}".`);
      tipos.push({ id: l.id || l.nome.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"), nome: l.nome.trim(), preco, bebida: l.bebida.trim() || l.nome.trim(), ml, garrafa_ml: garrafa, custo: custo === null ? null : Math.round(custo * 100) / 100 });
    }
    if (!tipos.length) return setErro("Deixe pelo menos um copão.");
    if (new Set(tipos.map((t) => t.nome.toLowerCase())).size !== tipos.length) return setErro("Tem dois copões com o mesmo nome.");
    setSalvando(true);
    try {
      await executar("salvar_rascunho", { chave: CHAVE_COPAO, dados: { tipos } });
      setAviso("Copões salvos. O PDV já usa.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card className="flex items-start gap-3 border-amarelo bg-amarelo/10 p-4">
        <GlassWater className="mt-0.5 size-6 shrink-0 text-marrom" />
        <div className="text-sm">
          <p className="text-base font-bold text-verde">Copão — teste, sem baixar estoque</p>
          <p className="text-texto-suave">
            No PDV: <strong>Outro → Copão</strong>. Cada copão vendido conta os ml da bebida; em <strong>Gestão de vendas</strong> aparece quantos ml e quantas garrafas saíram. O estoque das garrafas não muda.
          </p>
        </div>
      </Card>
      <Card className="grid gap-3 p-4">
        <p className="font-semibold text-verde">Tipos de copão</p>
        <ul className="grid gap-2">
          {linhas.map((l) => (
            <li key={l.chave} className="grid grid-cols-2 gap-2 rounded-xl border border-linha p-3 sm:grid-cols-[minmax(0,9rem)_7rem_minmax(0,1fr)_6rem_7rem_7rem_auto] sm:items-end">
              <label className="text-xs text-texto-suave">
                Copão
                <Input value={l.nome} maxLength={30} onChange={(e) => mudar(l.chave, { nome: e.target.value })} placeholder="Ex.: Gin" className="mt-1" />
              </label>
              <label className="text-xs text-texto-suave">
                Preço (R$)
                <Input inputMode="decimal" value={l.preco} onChange={(e) => mudar(l.chave, { preco: e.target.value })} className="mt-1" />
              </label>
              <label className="col-span-2 text-xs text-texto-suave sm:col-span-1">
                Bebida usada
                <Input value={l.bebida} maxLength={40} onChange={(e) => mudar(l.chave, { bebida: e.target.value })} placeholder="Ex.: Gin Rocks" className="mt-1" />
              </label>
              <label className="text-xs text-texto-suave">
                ml no copão
                <Input inputMode="decimal" value={l.ml} onChange={(e) => mudar(l.chave, { ml: e.target.value })} className="mt-1" />
              </label>
              <label className="text-xs text-texto-suave">
                Garrafa (ml)
                <Input inputMode="decimal" value={l.garrafa_ml} onChange={(e) => mudar(l.chave, { garrafa_ml: e.target.value })} className="mt-1" />
              </label>
              <label className="text-xs text-texto-suave" title="Bebida + energético + gelo + copo + canudo">
                Custo (R$)
                <Input inputMode="decimal" value={l.custo} onChange={(e) => mudar(l.chave, { custo: e.target.value })} placeholder="sem custo" className="mt-1" />
              </label>
              <Button variant="fantasma" size="sm" aria-label={`Tirar ${l.nome}`} onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="contorno" className="justify-self-start" onClick={() => setLinhas((ls) => [...ls, { chave: crypto.randomUUID(), id: "", nome: "", preco: "", bebida: "", ml: "100", garrafa_ml: "1000", custo: "" }])}>
          <Plus className="size-4" /> Novo copão
        </Button>
      </Card>
      {linhas[0] && (
        <p className="text-xs text-texto-suave">
          No PDV entra assim: “{nomeCopao({ nome: linhas[0].nome || "Gin", ml: lerDecimal(linhas[0].ml) ?? 0 })}” por {moeda(lerDecimal(linhas[0].preco) ?? 0)}. Uma garrafa de {linhas[0].garrafa_ml || "?"} ml dá{" "}
          {Math.floor((lerDecimal(linhas[0].garrafa_ml) ?? 0) / Math.max(1, lerDecimal(linhas[0].ml) ?? 1))} copões.
        </p>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      <Button className="justify-self-start" onClick={() => void salvar()} disabled={salvando}>
        <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar copões"}
      </Button>
    </div>
  );
}
