import { useMemo, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import { Aviso, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Select, Textarea } from "@/modules/deu-sede/components/ui/input";
import { executar } from "@/modules/deu-sede/data/cliente";
import { contemBusca, lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";
import { dataCp, descreverEmbalagem, FORMAS, moedaCp, unitario, type CpDados, type CpFornecedor, type CpPreco, type CpProduto, type FormaPagamento } from "@/modules/comparar/comparacao";
import { Store, Tags, Package } from "lucide-react";

// Cadastros da aba Comparar preços (tabelas próprias, cp_*): fornecedores,
// produtos, categorias e o lançamento de preços.

const hoje = () => new Date().toLocaleDateString("en-CA");

function useGravar() {
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function gravar(acao: () => Promise<unknown>, ok: string) {
    setErro(null);
    setEnviando(true);
    try {
      await acao();
      setAviso(ok);
      setTimeout(() => setAviso(null), 3000);
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      setEnviando(false);
    }
  }
  return { erro, aviso, enviando, gravar, setErro };
}

function Mensagens({ erro, aviso }: { erro: string | null; aviso: string | null }) {
  return (
    <>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
    </>
  );
}

// ------------------------------------------------------------ fornecedores
type RascunhoForn = {
  id?: string;
  nome: string;
  cnpj: string;
  inscricao_estadual: string;
  vendedor: string;
  telefone: string;
  whatsapp: string;
  email: string;
  cidade: string;
  uf: string;
  endereco: string;
  prazo_entrega_dias: string;
  pedido_minimo: string;
  formas_pagamento: FormaPagamento[];
  prazo_pagamento_dias: string;
  categorias: string[];
  observacoes: string;
  ativo: boolean;
};
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const doFornecedor = (f?: CpFornecedor): RascunhoForn => ({
  id: f?.id,
  nome: txt(f?.nome),
  cnpj: txt(f?.cnpj),
  inscricao_estadual: txt(f?.inscricao_estadual),
  vendedor: txt(f?.vendedor),
  telefone: txt(f?.telefone),
  whatsapp: txt(f?.whatsapp),
  email: txt(f?.email),
  cidade: txt(f?.cidade),
  uf: txt(f?.uf),
  endereco: txt(f?.endereco),
  prazo_entrega_dias: txt(f?.prazo_entrega_dias),
  pedido_minimo: f?.pedido_minimo === null || f?.pedido_minimo === undefined ? "" : String(f.pedido_minimo).replace(".", ","),
  formas_pagamento: f?.formas_pagamento ?? [],
  prazo_pagamento_dias: txt(f?.prazo_pagamento_dias),
  categorias: f?.categorias ?? [],
  observacoes: txt(f?.observacoes),
  ativo: f?.ativo ?? true,
});

export function Fornecedores({ dados }: { dados: CpDados }) {
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState<RascunhoForn | null>(null);
  const g = useGravar();
  const cat = (id: string) => dados.categorias.find((c) => c.id === id)?.nome;
  const lista = dados.fornecedores.filter((f) => contemBusca(busca, f.nome, f.cnpj, f.cidade, f.vendedor, ...f.categorias.map((c) => cat(c) ?? "")));

  async function salvar() {
    if (!form) return;
    if (form.nome.trim().length < 2) return g.setErro("Informe o nome do fornecedor.");
    const num = (t: string) => (t.trim() ? lerDecimal(t) : null);
    const ok = await g.gravar(
      () =>
        executar("cp_salvar_fornecedor", {
          ...form,
          prazo_entrega_dias: num(form.prazo_entrega_dias),
          pedido_minimo: num(form.pedido_minimo),
          prazo_pagamento_dias: num(form.prazo_pagamento_dias),
        }),
      `${form.nome.trim()} salvo.`,
    );
    if (ok) setForm(null);
  }

  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="sm:w-80">
          <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Nome, CNPJ, cidade, categoria" />
        </div>
        <Button onClick={() => setForm(doFornecedor())}>
          <Plus className="size-4" /> Novo fornecedor
        </Button>
      </div>
      <Mensagens erro={form ? null : g.erro} aviso={g.aviso} />
      {!lista.length ? (
        <Vazio icone={Store} titulo="Nenhum fornecedor">
          Cadastre o primeiro: só o nome é obrigatório.
        </Vazio>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-linha bg-superficie">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-texto-suave uppercase">
              <tr>
                <th className="px-4 py-2">Fornecedor</th>
                <th className="px-4 py-2">Categorias</th>
                <th className="px-4 py-2">Contato</th>
                <th className="px-4 py-2">Entrega / mínimo</th>
                <th className="px-4 py-2">Pagamento</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linha">
              {lista.map((f) => (
                <tr key={f.id} className={cn("align-top", !f.ativo && "opacity-60")}>
                  <td className="px-4 py-2">
                    <p className="font-semibold text-verde">
                      {f.nome} {!f.ativo && <Badge tone="neutro">inativo</Badge>}
                    </p>
                    <p className="text-xs text-texto-suave">
                      {[f.cnpj && f.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"), f.inscricao_estadual && `IE ${f.inscricao_estadual}`, [f.cidade, f.uf].filter(Boolean).join("/")].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-1">{f.categorias.map((c) => cat(c) && <Badge key={c}>{cat(c)}</Badge>)}</div>
                  </td>
                  <td className="px-4 py-2 text-xs">{[f.vendedor, f.whatsapp && `WhatsApp ${f.whatsapp}`, f.telefone, f.email].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-4 py-2 text-xs">
                    {f.prazo_entrega_dias !== null ? `${f.prazo_entrega_dias} dia(s)` : "—"}
                    <br />
                    {f.pedido_minimo !== null ? `mín. ${moedaCp(Number(f.pedido_minimo))}` : ""}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {f.formas_pagamento.map((x) => FORMAS.find((y) => y.valor === x)?.rotulo).join(", ") || "—"}
                    {f.prazo_pagamento_dias !== null && ` · ${f.prazo_pagamento_dias} dias`}
                  </td>
                  <td className="px-4 py-2">
                    <button type="button" aria-label={`Editar ${f.nome}`} onClick={() => setForm(doFornecedor(f))} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-verde">
                      <Pencil className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <Dialogo aberto titulo={form.id ? "Editar fornecedor" : "Novo fornecedor"} aoFechar={() => setForm(null)}>
          <div className="flex flex-col gap-3">
            <Campo rotulo="Nome" obrigatorio>
              {(id) => <Input id={id} value={form.nome} autoFocus maxLength={120} onChange={(e) => setForm({ ...form, nome: e.target.value })} />}
            </Campo>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo rotulo="CNPJ">{(id) => <Input id={id} inputMode="numeric" value={form.cnpj} placeholder="00.000.000/0000-00" onChange={(e) => setForm({ ...form, cnpj: e.target.value })} />}</Campo>
              <Campo rotulo="Inscrição Estadual">{(id) => <Input id={id} value={form.inscricao_estadual} maxLength={20} placeholder="Ou ISENTO" onChange={(e) => setForm({ ...form, inscricao_estadual: e.target.value })} />}</Campo>
              <Campo rotulo="Vendedor ou representante">{(id) => <Input id={id} value={form.vendedor} onChange={(e) => setForm({ ...form, vendedor: e.target.value })} />}</Campo>
              <Campo rotulo="WhatsApp (com DDD)">{(id) => <Input id={id} inputMode="tel" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />}</Campo>
              <Campo rotulo="Telefone">{(id) => <Input id={id} inputMode="tel" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />}</Campo>
              <Campo rotulo="E-mail">{(id) => <Input id={id} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Campo>
              <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                <Campo rotulo="Cidade">{(id) => <Input id={id} value={form.cidade} onChange={(e) => setForm({ ...form, cidade: e.target.value })} />}</Campo>
                <Campo rotulo="UF">{(id) => <Input id={id} maxLength={2} value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })} />}</Campo>
              </div>
            </div>
            <Campo rotulo="Endereço">{(id) => <Input id={id} value={form.endereco} onChange={(e) => setForm({ ...form, endereco: e.target.value })} />}</Campo>
            <div className="grid grid-cols-3 gap-3">
              <Campo rotulo="Entrega (dias)">{(id) => <Input id={id} inputMode="numeric" value={form.prazo_entrega_dias} onChange={(e) => setForm({ ...form, prazo_entrega_dias: e.target.value })} />}</Campo>
              <Campo rotulo="Pedido mínimo (R$)">{(id) => <Input id={id} inputMode="decimal" value={form.pedido_minimo} onChange={(e) => setForm({ ...form, pedido_minimo: e.target.value })} />}</Campo>
              <Campo rotulo="Prazo p/ pagar (dias)">{(id) => <Input id={id} inputMode="numeric" value={form.prazo_pagamento_dias} onChange={(e) => setForm({ ...form, prazo_pagamento_dias: e.target.value })} />}</Campo>
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-verde">Formas de pagamento</legend>
              <div className="flex flex-wrap gap-2">
                {FORMAS.map((x) => {
                  const on = form.formas_pagamento.includes(x.valor);
                  return (
                    <label key={x.valor} className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm", on ? "border-verde bg-verde/10 text-verde" : "border-linha")}>
                      <input
                        type="checkbox"
                        className="size-4 accent-verde"
                        checked={on}
                        onChange={() => setForm({ ...form, formas_pagamento: on ? form.formas_pagamento.filter((y) => y !== x.valor) : [...form.formas_pagamento, x.valor] })}
                      />
                      {x.rotulo}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-verde">Categorias</legend>
              {!dados.categorias.length ? (
                <p className="text-sm text-texto-suave">Cadastre categorias na parte "Categorias".</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {dados.categorias.map((c) => {
                    const on = form.categorias.includes(c.id);
                    return (
                      <label key={c.id} className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm", on ? "border-verde bg-verde/10 text-verde" : "border-linha")}>
                        <input type="checkbox" className="size-4 accent-verde" checked={on} onChange={() => setForm({ ...form, categorias: on ? form.categorias.filter((y) => y !== c.id) : [...form.categorias, c.id] })} />
                        {c.nome}
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
            <Campo rotulo="Observações">{(id) => <Textarea id={id} rows={2} value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />}</Campo>
            {form.id && (
              <label className="flex items-center gap-2 text-sm font-semibold text-verde">
                <input type="checkbox" className="size-4 accent-verde" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
                Ativo (aparece na comparação)
              </label>
            )}
            {g.erro && <Aviso tom="erro">{g.erro}</Aviso>}
            <Button onClick={() => void salvar()} disabled={g.enviando}>
              <Save className="size-4" /> Salvar fornecedor
            </Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

// ------------------------------------------------------------ produtos
export function Produtos({ dados }: { dados: CpDados }) {
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState<Partial<CpProduto> | null>(null);
  const g = useGravar();
  const cat = (id: string | null) => dados.categorias.find((c) => c.id === id)?.nome;
  const lista = dados.produtos.filter((p) => contemBusca(busca, p.nome, cat(p.categoria_id)));
  const nForn = (pid: string) => new Set(dados.precos.filter((x) => x.produto_id === pid).map((x) => x.fornecedor_id)).size;

  async function salvar() {
    if (!form) return;
    const ok = await g.gravar(() => executar("cp_salvar_produto", form), `${form.nome?.trim()} salvo.`);
    if (ok) setForm(null);
  }
  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="sm:w-80">
          <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Produto ou categoria" />
        </div>
        <Button onClick={() => setForm({ nome: "", categoria_id: null, observacoes: "", ativo: true })}>
          <Plus className="size-4" /> Novo produto
        </Button>
      </div>
      <Mensagens erro={form ? null : g.erro} aviso={g.aviso} />
      {!lista.length ? (
        <Vazio icone={Package} titulo="Nenhum produto">
          Cadastre os produtos que você quer comparar.
        </Vazio>
      ) : (
        <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-linha bg-superficie">
          {lista.map((p) => (
            <li key={p.id} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", !p.ativo && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-verde">{p.nome}</p>
                <p className="text-xs text-texto-suave">
                  {cat(p.categoria_id) ?? "sem categoria"} · preço em {nForn(p.id)} fornecedor(es)
                </p>
              </div>
              <button type="button" aria-label={`Editar ${p.nome}`} onClick={() => setForm(p)} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-verde">
                <Pencil className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <Dialogo aberto titulo={form.id ? "Editar produto" : "Novo produto"} aoFechar={() => setForm(null)}>
          <div className="flex flex-col gap-3">
            <Campo rotulo="Nome" obrigatorio>
              {(id) => <Input id={id} value={form.nome ?? ""} autoFocus placeholder="Ex.: Cerveja lata 350 ml" onChange={(e) => setForm({ ...form, nome: e.target.value })} />}
            </Campo>
            <Campo rotulo="Categoria">
              {(id) => (
                <Select id={id} value={form.categoria_id ?? ""} onChange={(e) => setForm({ ...form, categoria_id: e.target.value || null })}>
                  <option value="">Sem categoria</option>
                  {dados.categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </Select>
              )}
            </Campo>
            <Campo rotulo="Observações">{(id) => <Input id={id} value={form.observacoes ?? ""} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />}</Campo>
            {form.id && (
              <label className="flex items-center gap-2 text-sm font-semibold text-verde">
                <input type="checkbox" className="size-4 accent-verde" checked={form.ativo ?? true} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
                Ativo (aparece na comparação)
              </label>
            )}
            {g.erro && <Aviso tom="erro">{g.erro}</Aviso>}
            <Button onClick={() => void salvar()} disabled={g.enviando}>
              <Save className="size-4" /> Salvar produto
            </Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

// ------------------------------------------------------------ categorias
export function Categorias({ dados }: { dados: CpDados }) {
  const [nova, setNova] = useState("");
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);
  const g = useGravar();
  const usos = (id: string) => dados.produtos.filter((p) => p.categoria_id === id).length + dados.fornecedores.filter((f) => f.categorias.includes(id)).length;
  return (
    <div className="max-w-xl">
      <p className="mb-3 text-sm text-texto-suave">As mesmas categorias servem para fornecedores (podem ter várias) e produtos (uma cada).</p>
      <form
        className="mb-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await g.gravar(() => executar("cp_salvar_categoria", { nome: nova }), `Categoria ${nova.trim()} criada.`)) setNova("");
        }}
      >
        <Input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Ex.: Bebidas, Carnes, Gelo e carvão" aria-label="Nova categoria" />
        <Button type="submit" disabled={nova.trim().length < 2 || g.enviando}>
          <Plus className="size-4" /> Criar
        </Button>
      </form>
      <Mensagens erro={g.erro} aviso={g.aviso} />
      {!dados.categorias.length ? (
        <Vazio icone={Tags} titulo="Nenhuma categoria">
          Crie as categorias para filtrar a comparação.
        </Vazio>
      ) : (
        <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-linha bg-superficie">
          {dados.categorias.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-4 py-2 text-sm">
              {editando?.id === c.id ? (
                <>
                  <Input value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} aria-label="Nome da categoria" />
                  <Button size="sm" onClick={async () => (await g.gravar(() => executar("cp_salvar_categoria", editando), "Categoria renomeada.")) && setEditando(null)}>
                    Salvar
                  </Button>
                </>
              ) : (
                <>
                  <span className="flex-1 font-semibold text-verde">{c.nome}</span>
                  <span className="text-xs text-texto-suave">{usos(c.id)} uso(s)</span>
                  <button type="button" aria-label={`Renomear ${c.nome}`} onClick={() => setEditando({ id: c.id, nome: c.nome })} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-verde">
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Apagar ${c.nome}`}
                    onClick={() => window.confirm(`Apagar a categoria ${c.nome}? Ela sai dos fornecedores e produtos.`) && void g.gravar(() => executar("cp_excluir_categoria", { id: c.id }), "Categoria apagada.")}
                    className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-perigo"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------ lançar preços
interface LinhaLanc {
  embalagem: string;
  unidades: string;
  preco: string;
}

/** Tabela de preços de UM fornecedor: preenche os preços de vários produtos de uma vez. */
export function LancarPrecos({ dados }: { dados: CpDados }) {
  const { autorizador, operador } = useSenha();
  const [fornecedorId, setFornecedorId] = useState(dados.fornecedores.find((f) => f.ativo)?.id ?? "");
  const [data, setData] = useState(hoje());
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [linhas, setLinhas] = useState<Record<string, LinhaLanc>>({});
  const g = useGravar();

  const ultimo = useMemo(() => {
    const m = new Map<string, CpPreco>();
    for (const p of [...dados.precos].sort((a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em)))
      if (p.fornecedor_id === fornecedorId && !m.has(p.produto_id)) m.set(p.produto_id, p);
    return m;
  }, [dados.precos, fornecedorId]);
  const produtos = dados.produtos.filter((p) => p.ativo && (!categoria || p.categoria_id === categoria) && contemBusca(busca, p.nome));
  const linha = (pid: string): LinhaLanc => linhas[pid] ?? { embalagem: ultimo.get(pid)?.embalagem ?? "unidade", unidades: String(ultimo.get(pid)?.unidades ?? 1), preco: "" };
  const mudar = (pid: string, campo: keyof LinhaLanc, v: string) => setLinhas((x) => ({ ...x, [pid]: { ...linha(pid), [campo]: v } }));
  const preenchidas = Object.entries(linhas).filter(([, l]) => (lerDecimal(l.preco) ?? -1) >= 0 && l.preco.trim() !== "");

  async function salvar() {
    if (!preenchidas.length) return g.setErro("Preencha o preço de pelo menos um produto.");
    for (const [, l] of preenchidas) if (!(Number(l.unidades) >= 1)) return g.setErro("Unidades por embalagem precisa ser 1 ou mais.");
    const ok = await g.gravar(
      () =>
        executar("cp_lancar_precos", {
          autor: autorizador?.nome ?? operador?.nome ?? null,
          precos: preenchidas.map(([produto_id, l]) => ({ fornecedor_id: fornecedorId, produto_id, embalagem: l.embalagem, unidades: Number(l.unidades), preco: lerDecimal(l.preco), data })),
        }),
      `${preenchidas.length} preço(s) lançado(s).`,
    );
    if (ok) setLinhas({});
  }

  if (!dados.fornecedores.length || !dados.produtos.length)
    return <Aviso tom="atencao">Cadastre pelo menos um fornecedor e um produto para lançar preços.</Aviso>;

  return (
    <div>
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_11rem] lg:grid-cols-[18rem_11rem_minmax(0,1fr)_14rem]">
        <Select aria-label="Fornecedor" value={fornecedorId} onChange={(e) => (setFornecedorId(e.target.value), setLinhas({}))}>
          {dados.fornecedores
            .filter((f) => f.ativo)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
        </Select>
        <Input type="date" aria-label="Data dos preços" value={data} onChange={(e) => setData(e.target.value)} />
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Produto" />
        <Select aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas as categorias</option>
          {dados.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Select>
      </div>
      <p className="mb-2 text-sm text-texto-suave">Preencha só os preços que mudaram ou são novos. Em branco não grava nada. O preço é da embalagem (ex.: fardo c/ 12).</p>
      <Mensagens erro={g.erro} aviso={g.aviso} />
      <div className="overflow-x-auto rounded-2xl border border-linha bg-superficie">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-texto-suave uppercase">
            <tr>
              <th className="px-3 py-2">Produto</th>
              <th className="px-3 py-2">Último preço</th>
              <th className="px-3 py-2">Embalagem</th>
              <th className="px-3 py-2">Unidades</th>
              <th className="px-3 py-2">Preço (R$)</th>
              <th className="px-3 py-2 text-right">Por unidade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-linha">
            {produtos.map((p) => {
              const l = linha(p.id);
              const u = ultimo.get(p.id);
              const preco = lerDecimal(l.preco);
              const porUn = preco !== null && !Number.isNaN(preco) && Number(l.unidades) > 0 ? preco / Number(l.unidades) : null;
              const varia = porUn !== null && u ? ((porUn - unitario(u)) / unitario(u)) * 100 : null;
              return (
                <tr key={p.id}>
                  <td className="px-3 py-1.5 font-semibold text-verde">{p.nome}</td>
                  <td className="px-3 py-1.5 text-xs text-texto-suave">{u ? `${moedaCp(Number(u.preco))} ${descreverEmbalagem(u)} · ${dataCp(u.data)}` : "—"}</td>
                  <td className="px-3 py-1.5">
                    <Input aria-label={`Embalagem de ${p.nome}`} className="h-9 w-28" value={l.embalagem} onChange={(e) => mudar(p.id, "embalagem", e.target.value)} />
                  </td>
                  <td className="px-3 py-1.5">
                    <Input aria-label={`Unidades de ${p.nome}`} className="h-9 w-16" inputMode="numeric" value={l.unidades} onChange={(e) => mudar(p.id, "unidades", e.target.value.replace(/\D/g, ""))} />
                  </td>
                  <td className="px-3 py-1.5">
                    <Input aria-label={`Preço de ${p.nome}`} className="h-9 w-24" inputMode="decimal" placeholder={u ? String(u.preco).replace(".", ",") : "0,00"} value={l.preco} onChange={(e) => mudar(p.id, "preco", e.target.value)} />
                  </td>
                  <td className="px-3 py-1.5 text-right text-xs tabular-nums">
                    {porUn !== null ? moedaCp(porUn, 4) : "—"}
                    {varia !== null && Math.abs(varia) >= 0.05 && <span className={cn("block font-semibold", varia > 0 ? "text-perigo" : "text-sucesso")}>{`${varia > 0 ? "+" : ""}${varia.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex justify-end">
        <Button onClick={() => void salvar()} disabled={g.enviando || !preenchidas.length}>
          <Save className="size-4" /> Salvar {preenchidas.length || ""} preço(s)
        </Button>
      </div>
    </div>
  );
}
