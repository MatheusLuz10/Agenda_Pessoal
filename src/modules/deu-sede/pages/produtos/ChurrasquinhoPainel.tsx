import { useState } from "react";
import { Flame, Plus, Save, Trash2, X } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { CatalogoChurrasquinho } from "@/modules/deu-sede/domain/churrasquinho";
import { lerDecimal, moeda } from "@/modules/deu-sede/domain/formatos";

// PRODUTOS → CHURRASQUINHO (0077): produto especial, sem estoque.
// Tipos (cada um com o seu preço) e sabores. No PDV: botão "Churrasquinho".
// Tirar um tipo ou sabor só o desativa (as vendas antigas guardam o nome).

interface LinhaTipo {
  chave: string;
  codigo: string;
  nome: string;
  preco: string;
  descricao: string;
  /** 0079: preço vem do produto (o preço de venda dele) */
  produto_id: string;
}

export function ChurrasquinhoPainel() {
  const { dados, erro } = useConsulta<CatalogoChurrasquinho>("churrasquinho_catalogo", { todos: true });
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  // sem key pelos dados: depois de salvar, o editor fica como está (e mostra o aviso)
  return <Editor inicial={dados} />;
}

function Editor({ inicial }: { inicial: CatalogoChurrasquinho }) {
  const [tipos, setTipos] = useState<LinhaTipo[]>(() =>
    inicial.tipos
      .filter((t) => t.ativo)
      // produto desativado (ou sem preço) sai da lista: o tipo volta para o preço próprio em vez de ficar ligado escondido
      .map((t) => ({ chave: t.codigo, codigo: t.codigo, nome: t.nome, preco: String(Number(t.preco_proprio ?? t.preco)).replace(".", ","), descricao: t.descricao, produto_id: (inicial.produtos ?? []).some((p) => p.id === t.produto_id) ? (t.produto_id ?? "") : "" })),
  );
  const [sabores, setSabores] = useState<string[]>(() => inicial.sabores.filter((s) => s.ativo).map((s) => s.nome));
  const produtos = inicial.produtos ?? [];
  const produtoDe = (id: string) => produtos.find((p) => p.id === id);
  const [novoSabor, setNovoSabor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const mudarTipo = (chave: string, c: Partial<LinhaTipo>) => setTipos((ts) => ts.map((t) => (t.chave === chave ? { ...t, ...c } : t)));

  function addSabor() {
    const n = novoSabor.trim();
    if (n.length < 2) return;
    if (sabores.some((s) => s.toLowerCase() === n.toLowerCase())) return setNovoSabor("");
    setSabores((s) => [...s, n]);
    setNovoSabor("");
  }

  async function salvar() {
    setErro(null);
    setAviso(null);
    for (const t of tipos) {
      if (t.nome.trim().length < 2) return setErro("Escreva o nome de cada tipo.");
      const p = lerDecimal(t.preco);
      if (!t.produto_id && (p === null || Number.isNaN(p) || p < 0)) return setErro(`Preço inválido em "${t.nome}".`);
    }
    if (!tipos.length) return setErro("Deixe pelo menos um tipo.");
    if (!sabores.length) return setErro("Deixe pelo menos um sabor.");
    setSalvando(true);
    try {
      await executar("churrasquinho_salvar", {
        tipos: tipos.map((t) => ({ codigo: t.codigo, nome: t.nome.trim(), preco: lerDecimal(t.preco) ?? 0, descricao: t.descricao.trim(), ativo: true, produto_id: t.produto_id || null })),
        sabores: sabores.map((nome) => ({ nome, ativo: true })),
      });
      setAviso("Churrasquinho salvo. O PDV já usa os preços novos.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card className="flex items-start gap-3 border-amarelo bg-amarelo/10 p-4">
        <Flame className="mt-0.5 size-6 shrink-0 text-marrom" />
        <div className="text-sm">
          <p className="text-base font-bold text-verde">Churrasquinho — produto especial</p>
          <p className="text-texto-suave">
            Não tem estoque. No PDV, toque em <strong>Churrasquinho</strong>, escolha o tipo e o sabor. Cada venda conta na aba <strong>BRASEIRO → Vendas Braseiro</strong>.
          </p>
        </div>
      </Card>

      <Card className="grid gap-3 p-4">
        <p className="font-semibold text-verde">Tipos e preços</p>
        <ul className="grid gap-2">
          {tipos.map((t) => (
            <li key={t.chave} className="grid gap-2 rounded-xl border border-linha p-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-center">
              <Input aria-label="Nome do tipo" value={t.nome} maxLength={40} onChange={(e) => mudarTipo(t.chave, { nome: e.target.value })} placeholder="Ex.: Simples" />
              <div className="grid gap-1">
                {produtos.length > 0 && (
                  <select
                    aria-label={`De onde vem o preço do ${t.nome || "tipo"}`}
                    value={t.produto_id}
                    onChange={(e) => mudarTipo(t.chave, { produto_id: e.target.value })}
                    className="h-10 rounded-xl border border-linha bg-superficie px-2 text-sm text-verde"
                  >
                    <option value="">Preço próprio</option>
                    {produtos.map((p) => (
                      <option key={p.id} value={p.id}>
                        Do produto {p.nome}
                      </option>
                    ))}
                  </select>
                )}
                {t.produto_id && produtoDe(t.produto_id) ? (
                  <p className="text-sm font-semibold text-verde tabular-nums">
                    {moeda(produtoDe(t.produto_id)!.preco_venda)} <span className="text-xs font-normal text-texto-suave">(muda junto com o produto)</span>
                  </p>
                ) : (
                  <Input aria-label={`Preço do ${t.nome || "tipo"}`} inputMode="decimal" value={t.preco} onChange={(e) => mudarTipo(t.chave, { preco: e.target.value })} placeholder="R$" />
                )}
              </div>
              <Input aria-label="O que vem" value={t.descricao} maxLength={120} onChange={(e) => mudarTipo(t.chave, { descricao: e.target.value })} placeholder="O que vem (opcional)" />
              <Button variant="fantasma" size="sm" aria-label={`Tirar o tipo ${t.nome}`} onClick={() => setTipos((ts) => ts.filter((x) => x.chave !== t.chave))}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="contorno" className="justify-self-start" onClick={() => setTipos((ts) => [...ts, { chave: crypto.randomUUID(), codigo: "", nome: "", preco: "", descricao: "", produto_id: "" }])}>
          <Plus className="size-4" /> Novo tipo
        </Button>
      </Card>

      <Card className="grid gap-3 p-4">
        <p className="font-semibold text-verde">Sabores</p>
        <div className="flex flex-wrap gap-2">
          {sabores.map((s) => (
            <span key={s} className="inline-flex items-center gap-1 rounded-full border border-linha bg-superficie py-1 pr-1 pl-3 text-sm text-verde">
              {s}
              <button type="button" aria-label={`Tirar ${s}`} onClick={() => setSabores((x) => x.filter((y) => y !== s))} className="flex size-7 items-center justify-center rounded-full hover:bg-offwhite">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addSabor();
          }}
        >
          <Input aria-label="Novo sabor" value={novoSabor} maxLength={40} onChange={(e) => setNovoSabor(e.target.value)} placeholder="Ex.: Picanha" className="min-w-0 flex-1" />
          <Button type="submit" variant="contorno" disabled={novoSabor.trim().length < 2}>
            <Plus className="size-4" /> Sabor
          </Button>
        </form>
      </Card>

      <p className="text-xs text-texto-suave">
        No PDV aparece assim: “Churrasquinho · {sabores[0] ?? "Carne"} · {tipos[0]?.nome || "Simples"}” por {moeda(tipos[0]?.produto_id ? Number(produtoDe(tipos[0].produto_id)?.preco_venda ?? 0) : (lerDecimal(tipos[0]?.preco ?? "") ?? 0))}. Tipo ou sabor tirado daqui some do PDV, mas as vendas antigas continuam contando.
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      <Button className="justify-self-start" onClick={() => void salvar()} disabled={salvando}>
        <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar churrasquinho"}
      </Button>
    </div>
  );
}
