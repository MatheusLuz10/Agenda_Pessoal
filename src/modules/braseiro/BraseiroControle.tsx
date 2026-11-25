import { useRef, useState } from "react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { contemBusca, lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { BuscaBr, NadaEncontrado } from "@/modules/braseiro/gerenciarUi";

// A lista de vendas (cancelar, trocar pagamento) fica na parte "Vendas" do Gerenciar (BraseiroVendas).
type SecaoControle = "painel" | "gastos" | "estoque" | "compras" | "saidas";
interface Insumo {
  id: string; nome: string; tipo: "carne" | "descartavel" | "ingrediente"; unidade: "g" | "unidade";
  minimo: number; saldo: number; comprado: number; vendido: number; desperdicado: number; consumo_proprio: number;
}
interface Painel {
  sem_acesso?: boolean;
  vendas: number; quantidade_vendas: number; custo_vendido: number; desperdicio: number;
  consumo_proprio: number; compras: number; lucro_estimado: number;
  vendas_por_item: { nome: string; quantidade: number; receita: number }[];
  ultimas_compras: { id: string; insumo_nome: string; unidade: string; quantidade: number; valor_total: number; fornecedor: string; comprado_em: string }[];
  ultimas_vendas: { id: string; numero: number; total: number; forma_pagamento: string; criada_em: string }[];
  saidas_recentes: { id: string; tipo: string; quantidade: number; custo_unitario: number; motivo: string; criado_em: string; insumo_nome: string; unidade: string }[];
}
interface Gasto { id: string; categoria: string; descricao: string; valor: number; observacoes: string; ocorrido_em: string }
interface VendaDetalhe { id: string; numero: number; total: number; forma_pagamento: string; criada_em: string; status: "concluida" | "cancelada"; cancelada_em: string | null; motivo_cancelamento: string | null; custo: number; itens: { nome: string; quantidade: number; preco_unitario: number; subtotal: number }[] }

const input = "h-10 w-full rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-sm text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";
const real = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(n) || 0);
const nfmt = (n: number, casas = 0) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas }).format(Number(n) || 0);

export function BraseiroControle() {
  const [secao, setSecao] = useState<SecaoControle>("painel");
  const [dias, setDias] = useState(30);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [chaveOperacao, setChaveOperacao] = useState(() => crypto.randomUUID());
  const emAcao = useRef(false);
  const [busca, setBusca] = useState("");
  const estoque = useConsulta<Insumo[]>("braseiro_estoque");
  const painel = useConsulta<Painel>("braseiro_painel", { dias });
  const gastos = useConsulta<{ sem_acesso?: boolean; total: number; itens: Gasto[] }>("braseiro_gastos", { dias });
  const vendas = useConsulta<{ sem_acesso?: boolean; itens: VendaDetalhe[]; total_vendas?: number; quantidade_vendas?: number; total_cancelado?: number; custo_cancelado?: number }>("braseiro_vendas", { dias });
  const insumos = estoque.dados ?? [];
  const bate = (...t: (string | null | undefined)[]) => contemBusca(busca, ...t);
  const vendasLista = vendas.dados?.itens ?? [];
  const vendasValidas = vendasLista.filter((v) => v.status === "concluida");
  const vendasCanceladas = vendasLista.filter((v) => v.status === "cancelada");
  const receitaValida = Number(vendas.dados?.total_vendas ?? vendasValidas.reduce((s, v) => s + Number(v.total), 0));
  const custoCancelado = Number(vendas.dados?.custo_cancelado ?? vendasCanceladas.reduce((s, v) => s + Number(v.custo), 0));
  const receitaCancelada = Number(vendas.dados?.total_cancelado ?? vendasCanceladas.reduce((s, v) => s + Number(v.total), 0));
  const melhoresVendidos = Array.from(vendasValidas.flatMap((v) => v.itens).reduce((map, item) => {
    const atual = map.get(item.nome) ?? { quantidade: 0, receita: 0 };
    atual.quantidade += Number(item.quantidade);
    atual.receita += Number(item.subtotal);
    map.set(item.nome, atual);
    return map;
  }, new Map<string, { quantidade: number; receita: number }>()).entries())
    .sort((a, b) => b[1].receita - a[1].receita).slice(0, 10);
  const fmtQtd = (q: number, unidade: string) => unidade === "g" ? `${nfmt(Number(q) / 1000, 3)} kg` : `${nfmt(q, 3)} un`;

  async function executarAcao(fn: Parameters<typeof executar>[0], payload: object, sucesso: string) {
    if (emAcao.current) return;
    emAcao.current = true;
    setErro(""); setAviso("");
    try { await executar(fn, { ...payload, chave_idempotencia: chaveOperacao }); setAviso(sucesso); setChaveOperacao(crypto.randomUUID()); }
    catch (e) { setErro((e as Error).message); }
    finally { emAcao.current = false; }
  }

  // Cadastro do insumo já com o estoque inicial (peso/quantidade na hora do cadastro).
  // Com valor pago: entra como compra (o custo passa a ser esse preço). Sem valor: ajuste de saldo.
  async function cadastrarInsumo(dados: object, inicial: { quantidade: number; valor: number | null } | null, chaves: { insumo: string; entrada: string }) {
    if (emAcao.current) return false;
    emAcao.current = true;
    setErro(""); setAviso("");
    let criado = false;
    try {
      const ins = await executar<{ id: string }>("braseiro_salvar_insumo", { ...dados, chave_idempotencia: chaves.insumo });
      criado = true;
      if (inicial) {
        if (inicial.valor !== null && inicial.valor > 0) {
          await executar("braseiro_registrar_compra", { insumo_id: ins.id, quantidade: inicial.quantidade, valor_total: inicial.valor, fornecedor: "", observacoes: "Estoque inicial no cadastro", chave_idempotencia: chaves.entrada });
        } else {
          await executar("braseiro_movimentar_insumo", { insumo_id: ins.id, tipo: "ajuste", quantidade: inicial.quantidade, motivo: "Estoque inicial no cadastro", chave_idempotencia: chaves.entrada });
        }
      }
      setAviso(inicial ? "Insumo cadastrado e já entrou no estoque." : "Insumo cadastrado.");
      return true;
    } catch (e) {
      setErro(criado ? `O insumo foi cadastrado, mas o estoque inicial não entrou: ${(e as Error).message} Toque em cadastrar de novo (não duplica).` : (e as Error).message);
      return false;
    } finally { emAcao.current = false; }
  }

  const secoes: [SecaoControle, string][] = [["painel", "Visão geral"], ["gastos", "Gastos"], ["estoque", "Estoque"], ["compras", "Compras"], ["saidas", "Desperdício e consumo"]];
  return (
    <section className="mx-auto max-w-6xl">
      <div className="mb-4">
        <h2 className="text-xl font-black text-white">Controle do Braseiro</h2>
        <p className="text-sm text-[var(--brs-suave)]">Vendas, custos, estoque, desperdício e consumo próprio.</p>
      </div>
      <nav className="mb-4 flex gap-2 overflow-x-auto pb-1" aria-label="Painel de controle do Braseiro">
        {secoes.map(([id, rotulo]) => <button key={id} type="button" onClick={() => setSecao(id)} aria-pressed={secao === id}
          className={`h-10 shrink-0 rounded-lg px-3 text-sm font-semibold ${secao === id ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)]"}`}>{rotulo}</button>)}
      </nav>
      {(erro || estoque.erro || painel.erro || gastos.erro || vendas.erro) && <p role="alert" className="mb-3 rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm text-white">{erro || estoque.erro || painel.erro || gastos.erro || vendas.erro}</p>}
      {aviso && <p role="status" className="mb-3 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 p-3 text-sm text-[var(--brs-chama)]">{aviso}</p>}
      {secao !== "painel" && <BuscaBr valor={busca} aoMudar={setBusca} placeholder={secao === "gastos" ? "Pesquisar gasto" : "Pesquisar insumo, fornecedor ou motivo"} className="mb-3 sm:max-w-md" />}
      {painel.dados?.sem_acesso && <p role="status" className="mb-3 rounded-xl border border-[var(--brs-linha)] p-3 text-sm text-[var(--brs-suave)]">O controle de compras e estoque exige um perfil de administrador ou comprador na DEU SEDE.</p>}

      {secao === "painel" && (
        <div>
          <label className="mb-3 flex items-center gap-2 text-sm text-[var(--brs-suave)]">Período
            <select className={input + " w-auto"} value={dias} onChange={(e) => setDias(Number(e.target.value))}>
              <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>12 meses</option>
            </select>
          </label>
          {painel.dados && <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Resumo titulo="Vendas" valor={real(receitaValida)} detalhe={`${vendas.dados?.quantidade_vendas ?? vendasValidas.length} comandas concluídas`} />
              <Resumo titulo="Lucro estimado" valor={real(Number(painel.dados.lucro_estimado) - receitaCancelada + custoCancelado - Number(gastos.dados?.total ?? 0))} destaque />
              <Resumo titulo="Custo dos itens vendidos" valor={real(Number(painel.dados.custo_vendido) - custoCancelado)} />
              <Resumo titulo="Compras" valor={real(painel.dados.compras)} />
              <Resumo titulo="Gastos operacionais" valor={real(gastos.dados?.total ?? 0)} />
              <Resumo titulo="Desperdício" valor={real(painel.dados.desperdicio)} alerta />
              <Resumo titulo="Consumo próprio" valor={real(painel.dados.consumo_proprio)} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
                <h3 className="mb-3 font-bold text-white">Mais vendidos</h3>
                {!melhoresVendidos.length ? <p className="text-sm text-[var(--brs-suave)]">Sem vendas no período.</p> : <ul className="divide-y divide-[var(--brs-linha)]">{melhoresVendidos.map(([nome, x]) => <li key={nome} className="flex justify-between gap-3 py-2 text-sm"><span className="text-white">{nome} · {nfmt(x.quantidade, 2)} un.</span><strong className="text-[var(--brs-chama)]">{real(x.receita)}</strong></li>)}</ul>}
              </div>
              <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
                <h3 className="mb-3 font-bold text-white">Estoque baixo</h3>
                {insumos.filter((i) => Number(i.saldo) <= Number(i.minimo)).length === 0 ? <p className="text-sm text-[var(--brs-suave)]">Todos os insumos estão acima do mínimo.</p> : <ul className="divide-y divide-[var(--brs-linha)]">{insumos.filter((i) => Number(i.saldo) <= Number(i.minimo)).map((i) => <li key={i.id} className="flex justify-between gap-3 py-2 text-sm"><span className="text-white">{i.nome}</span><strong className="text-[var(--brs-vermelho)]">{fmtQtd(i.saldo, i.unidade)}</strong></li>)}</ul>}
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
              <h3 className="mb-3 font-bold text-white">Vendas recentes</h3>
              {!vendasLista.length ? <p className="text-sm text-[var(--brs-suave)]">Sem comandas no período.</p> : <ul className="divide-y divide-[var(--brs-linha)]">{vendasLista.slice(0, 5).map((v) => <li key={v.id} className="flex justify-between gap-3 py-2 text-sm"><span className="text-white">Comanda #{v.numero} · {new Date(v.criada_em).toLocaleString("pt-BR")} {v.status === "cancelada" && <em className="text-[var(--brs-vermelho)]">· cancelada</em>}</span><strong className={v.status === "cancelada" ? "text-[var(--brs-suave)] line-through" : "text-[var(--brs-chama)]"}>{real(v.total)}</strong></li>)}</ul>}
            </div>
          </>}
        </div>
      )}

      {secao === "gastos" && <Gastos busca={busca} gastos={(gastos.dados?.itens ?? []).filter((g) => bate(g.descricao, g.categoria, g.observacoes))} total={gastos.dados?.total ?? 0} dias={dias} aoMudarDias={setDias} aoSalvar={(p) => executarAcao("braseiro_registrar_gasto", p, "Gasto registrado.")} />}
      {secao === "estoque" && <Estoque busca={busca} insumos={insumos.filter((i) => bate(i.nome))} aoCadastrar={cadastrarInsumo} fmtQtd={fmtQtd} />}
      {secao === "compras" && <Compras busca={busca} insumos={insumos} compras={(painel.dados?.ultimas_compras ?? []).filter((c) => bate(c.insumo_nome, c.fornecedor))} aoSalvar={(p) => executarAcao("braseiro_registrar_compra", p, "Compra registrada e saldo atualizado.")} fmtQtd={fmtQtd} />}
      {secao === "saidas" && <Saidas busca={busca} insumos={insumos} saidas={(painel.dados?.saidas_recentes ?? []).filter((x) => bate(x.insumo_nome, x.motivo))} aoSalvar={(p) => executarAcao("braseiro_movimentar_insumo", p, "Movimento registrado.")} fmtQtd={fmtQtd} />}
    </section>
  );
}

function Resumo({ titulo, valor, detalhe, destaque, alerta }: { titulo: string; valor: string; detalhe?: string; destaque?: boolean; alerta?: boolean }) {
  return <article className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3"><p className="text-xs text-[var(--brs-suave)]">{titulo}</p><p className={`mt-1 text-lg font-black tabular-nums ${alerta ? "text-[var(--brs-vermelho)]" : destaque ? "text-[var(--brs-chama)]" : "text-white"}`}>{valor}</p>{detalhe && <p className="text-xs text-[var(--brs-suave)]">{detalhe}</p>}</article>;
}

function FiltroDias({ dias, aoMudar }: { dias: number; aoMudar: (n: number) => void }) {
  return <label className="mb-3 flex items-center gap-2 text-sm text-[var(--brs-suave)]">Período
    <select className={input + " w-auto"} value={dias} onChange={(e) => aoMudar(Number(e.target.value))}>
      <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>12 meses</option>
    </select>
  </label>;
}

function Gastos({ busca, gastos, total, dias, aoMudarDias, aoSalvar }: { busca: string; gastos: Gasto[]; total: number; dias: number; aoMudarDias: (n: number) => void; aoSalvar: (p: object) => void }) {
  const [categoria, setCategoria] = useState("carvao"); const [descricao, setDescricao] = useState(""); const [valor, setValor] = useState(""); const [observacoes, setObservacoes] = useState("");
  const categorias: [string, string][] = [["carvao", "Carvão"], ["gas", "Gás"], ["transporte", "Transporte"], ["manutencao", "Manutenção"], ["energia", "Energia"], ["outros", "Outros"]];
  const rotulo = Object.fromEntries(categorias);
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold text-white">Gastos operacionais</h3><p className="text-sm text-[var(--brs-suave)]">Gastos registrados no período: <strong className="text-[var(--brs-chama)]">{real(total)}</strong></p></div><FiltroDias dias={dias} aoMudar={aoMudarDias} /></div>
      {!gastos.length ? (busca.trim() ? <NadaEncontrado busca={busca} /> : <p className="rounded-xl border border-[var(--brs-linha)] p-4 text-sm text-[var(--brs-suave)]">Nenhum gasto registrado.</p>) : <ul className="divide-y divide-[var(--brs-linha)] rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] px-4">{gastos.map((g) => <li key={g.id} className="flex flex-wrap justify-between gap-3 py-3"><div><p className="font-semibold text-white">{g.descricao} <span className="text-xs font-normal text-[var(--brs-suave)]">· {rotulo[g.categoria] ?? g.categoria}</span></p><p className="text-xs text-[var(--brs-suave)]">{new Date(g.ocorrido_em).toLocaleString("pt-BR")}{g.observacoes && ` · ${g.observacoes}`}</p></div><strong className="text-[var(--brs-vermelho)]">{real(g.valor)}</strong></li>)}</ul>}
    </div>
    <form className="flex h-fit flex-col gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4" onSubmit={(e) => { e.preventDefault(); aoSalvar({ categoria, descricao, valor: Number(valor.replace(",", ".")), observacoes }); setDescricao(""); setValor(""); setObservacoes(""); }}>
      <h3 className="font-bold text-white">Registrar gasto</h3>
      <label className="text-xs text-[var(--brs-suave)]">Categoria<select className={input + " mt-1"} value={categoria} onChange={(e) => setCategoria(e.target.value)}>{categorias.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>
      <label className="text-xs text-[var(--brs-suave)]">Descrição<input className={input + " mt-1"} required minLength={2} maxLength={160} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: saco de carvão" /></label>
      <label className="text-xs text-[var(--brs-suave)]">Valor (R$)<input className={input + " mt-1"} required inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" /></label>
      <label className="text-xs text-[var(--brs-suave)]">Observação (opcional)<input className={input + " mt-1"} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} /></label>
      <button className="h-10 rounded-lg bg-[var(--brs-vermelho)] text-sm font-bold text-white">Salvar gasto</button>
    </form>
  </div>;
}

function Estoque({ busca, insumos, aoCadastrar, fmtQtd }: { busca: string; insumos: Insumo[]; aoCadastrar: (dados: object, inicial: { quantidade: number; valor: number | null } | null, chaves: { insumo: string; entrada: string }) => Promise<boolean>; fmtQtd: (q: number, u: string) => string }) {
  const [nome, setNome] = useState(""); const [tipo, setTipo] = useState<"carne" | "descartavel" | "ingrediente">("carne"); const [unidade, setUnidade] = useState<"g" | "unidade">("g"); const [minimo, setMinimo] = useState("");
  const [peso, setPeso] = useState(""); const [valor, setValor] = useState(""); const [falta, setFalta] = useState("");
  const [chaves, setChaves] = useState(() => ({ insumo: crypto.randomUUID(), entrada: crypto.randomUUID() }));
  const un = unidade === "g" ? "kg" : "un";
  const q = lerDecimal(peso); const v = lerDecimal(valor);
  async function enviar() {
    setFalta("");
    if (peso.trim() && (q === null || Number.isNaN(q) || q <= 0)) return setFalta(`Peso/quantidade inicial inválido.`);
    if (valor.trim() && (v === null || Number.isNaN(v) || v < 0)) return setFalta("Valor pago inválido.");
    if (tipo === "carne" && !peso.trim()) return setFalta("Carne entra no estoque com o peso: informe o peso inicial (kg).");
    const m = lerDecimal(minimo) ?? 0;
    const inicial = q && q > 0 ? { quantidade: unidade === "g" ? Math.round(q * 1000 * 1000) / 1000 : q, valor: v !== null && !Number.isNaN(v) && v > 0 ? v : null } : null;
    const ok = await aoCadastrar({ nome: nome.trim(), tipo, unidade, minimo: unidade === "g" ? m * 1000 : m }, inicial, chaves);
    if (ok) { setNome(""); setMinimo(""); setPeso(""); setValor(""); setChaves({ insumo: crypto.randomUUID(), entrada: crypto.randomUUID() }); }
  }
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4"><h3 className="mb-3 font-bold text-white">Insumos cadastrados</h3>{!insumos.length ? (busca.trim() ? <NadaEncontrado busca={busca} /> : <p className="text-sm text-[var(--brs-suave)]">Cadastre carnes e descartáveis para começar.</p>) : <ul className="divide-y divide-[var(--brs-linha)]">{insumos.map((i) => <li key={i.id} className="flex flex-wrap justify-between gap-2 py-3"><div><p className="font-semibold text-white">{i.nome}</p><p className="text-xs text-[var(--brs-suave)]">{i.tipo === "carne" ? "Carne" : i.tipo === "ingrediente" ? "Ingrediente" : "Descartável"} · mínimo {fmtQtd(i.minimo, i.unidade)}</p></div><strong className={`text-sm ${Number(i.saldo) <= Number(i.minimo) ? "text-[var(--brs-vermelho)]" : "text-[var(--brs-chama)]"}`}>{fmtQtd(i.saldo, i.unidade)}</strong></li>)}</ul>}</div>
    <form className="order-first flex h-fit flex-col gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4 lg:order-none" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
      <h3 className="font-bold text-white">Novo insumo</h3><label className="text-xs text-[var(--brs-suave)]">Nome<input className={input + " mt-1"} required minLength={2} maxLength={100} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Alcatra, guardanapo" /></label>
      <label className="text-xs text-[var(--brs-suave)]">Tipo<select className={input + " mt-1"} value={tipo} onChange={(e) => { const t = e.target.value as typeof tipo; setTipo(t); setUnidade(t === "descartavel" ? "unidade" : "g"); }}><option value="carne">Carne</option><option value="ingrediente">Ingrediente</option><option value="descartavel">Descartável</option></select></label>
      <label className="text-xs text-[var(--brs-suave)]">Unidade de controle<select className={input + " mt-1"} value={unidade} onChange={(e) => setUnidade(e.target.value as typeof unidade)}><option value="g">Peso (kg nas compras, g nas receitas)</option><option value="unidade">Unidades</option></select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-[var(--brs-suave)]">{unidade === "g" ? "Peso inicial (kg)" : "Quantidade inicial (un)"}{tipo === "carne" ? " *" : ""}<input className={input + " mt-1"} inputMode="decimal" value={peso} onChange={(e) => setPeso(e.target.value)} placeholder={unidade === "g" ? "Ex.: 5" : "Ex.: 100"} /></label>
        <label className="text-xs text-[var(--brs-suave)]">Valor pago (R$)<input className={input + " mt-1"} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 189,90" /></label>
      </div>
      <p className="-mt-1 text-xs text-[var(--brs-suave)]">{q && q > 0 ? <>Entra no estoque com <strong className="text-[var(--brs-chama)]">{peso} {un}</strong>{v && v > 0 ? <> · custo {real(v / q)}/{un}</> : " (sem valor: entra como ajuste, sem custo)"}.</> : "O peso entra no estoque na hora do cadastro. Com o valor pago, o custo dos espetos já usa esse preço."}</p>
      <label className="text-xs text-[var(--brs-suave)]">Estoque mínimo ({un})<input className={input + " mt-1"} inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} /></label>
      {falta && <p role="alert" className="text-sm font-semibold text-[var(--brs-vermelho)]">{falta}</p>}
      <button className="h-10 rounded-lg bg-[var(--brs-vermelho)] text-sm font-bold text-white">Cadastrar insumo</button>
    </form>
  </div>;
}

function Compras({ busca, insumos, compras, aoSalvar, fmtQtd }: { busca: string; insumos: Insumo[]; compras: Painel["ultimas_compras"]; aoSalvar: (p: object) => void; fmtQtd: (q: number, u: string) => string }) {
  const [insumo, setInsumo] = useState(""); const [quantidade, setQuantidade] = useState(""); const [valor, setValor] = useState(""); const [fornecedor, setFornecedor] = useState(""); const [obs, setObs] = useState("");
  const atual = insumos.find((i) => i.id === insumo);
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4"><h3 className="mb-3 font-bold text-white">Compras recentes</h3>{!compras.length ? (busca.trim() ? <NadaEncontrado busca={busca} /> : <p className="text-sm text-[var(--brs-suave)]">Nenhuma compra no período selecionado.</p>) : <ul className="divide-y divide-[var(--brs-linha)]">{compras.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 py-3"><div><p className="font-semibold text-white">{c.insumo_nome} · {fmtQtd(c.quantidade, c.unidade)}</p><p className="text-xs text-[var(--brs-suave)]">{c.fornecedor || "Sem fornecedor"} · {new Date(c.comprado_em).toLocaleDateString("pt-BR")}</p></div><strong className="text-[var(--brs-chama)]">{real(c.valor_total)}</strong></li>)}</ul>}</div>
    <form className="flex h-fit flex-col gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4" onSubmit={(e) => { e.preventDefault(); aoSalvar({ insumo_id: insumo, quantidade: atual?.unidade === "g" ? Number(quantidade) * 1000 : Number(quantidade), valor_total: Number(valor.replace(",", ".")), fornecedor, observacoes: obs }); setQuantidade(""); setValor(""); setFornecedor(""); setObs(""); }}>
    <h3 className="font-bold text-white">Registrar compra</h3><label className="text-xs text-[var(--brs-suave)]">Insumo<select className={input + " mt-1"} required value={insumo} onChange={(e) => setInsumo(e.target.value)}><option value="">Selecione</option>{insumos.filter((i) => i.id === insumo || contemBusca(busca, i.nome)).map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-3"><label className="text-xs text-[var(--brs-suave)]">{atual?.unidade === "g" ? "Peso comprado (kg)" : "Quantidade (un)"}<input className={input + " mt-1"} type="number" min="0.001" step="0.001" required value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></label><label className="text-xs text-[var(--brs-suave)]">Valor total (R$)<input className={input + " mt-1"} inputMode="decimal" required value={valor} onChange={(e) => setValor(e.target.value)} /></label></div>
    <label className="text-xs text-[var(--brs-suave)]">Fornecedor<input className={input + " mt-1"} value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} /></label><label className="text-xs text-[var(--brs-suave)]">Observações<input className={input + " mt-1"} value={obs} onChange={(e) => setObs(e.target.value)} /></label>
    {quantidade && valor && <p className="rounded-lg bg-[var(--brs-preto)] p-3 text-sm text-[var(--brs-chama)]">Custo unitário: R$ {new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(valor.replace(",", ".")) / Number(quantidade) * (atual?.unidade === "g" ? 1000 : 1))} / {atual?.unidade === "g" ? "kg" : "un"}</p>}
    <button disabled={!insumos.length} className="h-10 rounded-lg bg-[var(--brs-vermelho)] text-sm font-bold text-white disabled:opacity-50">Salvar compra e adicionar ao estoque</button>
    </form>
  </div>;
}

function Saidas({ busca, insumos, saidas, aoSalvar, fmtQtd }: { busca: string; insumos: Insumo[]; saidas: Painel["saidas_recentes"]; aoSalvar: (p: object) => void; fmtQtd: (q: number, u: string) => string }) {
  const [tipo, setTipo] = useState<"desperdicio" | "consumo_proprio" | "ajuste">("desperdicio"); const [insumo, setInsumo] = useState(""); const [quantidade, setQuantidade] = useState(""); const [motivo, setMotivo] = useState(""); const [quem, setQuem] = useState("");
  const { dados: pessoas } = useConsulta<{ nome: string; papel: string }[]>("listar_operadores");
  const admins = pessoas?.filter((o) => o.papel === "admin").map((o) => o.nome) ?? ["Matheus Luz", "J. Heron"]; const atual = insumos.find((i) => i.id === insumo);
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4"><h3 className="mb-3 font-bold text-white">Estoque e baixas</h3><ul className="divide-y divide-[var(--brs-linha)]">{insumos.filter((i) => contemBusca(busca, i.nome)).map((i) => <li key={i.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="text-white">{i.nome} · saldo {fmtQtd(i.saldo, i.unidade)}</span><span className="text-[var(--brs-suave)]">Desperdício {fmtQtd(i.desperdicado, i.unidade)} · próprio {fmtQtd(i.consumo_proprio, i.unidade)}</span></li>)}</ul><h3 className="mt-5 mb-2 font-bold text-white">Histórico de desperdício e consumo</h3>{!saidas.length ? (busca.trim() ? <NadaEncontrado busca={busca} /> : <p className="text-sm text-[var(--brs-suave)]">Nenhum movimento no período.</p>) : <ul className="divide-y divide-[var(--brs-linha)]">{saidas.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="text-white">{s.tipo === "desperdicio" ? "Desperdício" : "Consumo próprio"} · {s.insumo_nome} · {fmtQtd(Math.abs(s.quantidade), s.unidade)}</span><span className="text-[var(--brs-suave)]">{s.motivo || "Sem observação"} · {new Date(s.criado_em).toLocaleDateString("pt-BR")} · {real(Math.abs(s.quantidade) * Number(s.custo_unitario))}</span></li>)}</ul>}</div>
    <form className="flex h-fit flex-col gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4" onSubmit={(e) => { e.preventDefault(); if (tipo === "consumo_proprio" && !quem) return; const quemTexto = tipo === "consumo_proprio" ? `Consumo pessoal — ${quem === "ambos" ? admins.join(" e ") : quem}` : ""; aoSalvar({ insumo_id: insumo, tipo, quantidade: atual?.unidade === "g" ? Number(quantidade) * 1000 : Number(quantidade), motivo: quemTexto ? `${quemTexto}${motivo.trim() ? ` · ${motivo.trim()}` : ""}` : motivo }); setQuantidade(""); setMotivo(""); setQuem(""); }}>
      <h3 className="font-bold text-white">Registrar saída ou contagem</h3><label className="text-xs text-[var(--brs-suave)]">Movimento<select className={input + " mt-1"} value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}><option value="desperdicio">Desperdício / perda</option><option value="consumo_proprio">Consumo próprio</option><option value="ajuste">Ajustar saldo pela contagem</option></select></label><label className="text-xs text-[var(--brs-suave)]">Insumo<select className={input + " mt-1"} required value={insumo} onChange={(e) => setInsumo(e.target.value)}><option value="">Selecione</option>{insumos.filter((i) => i.id === insumo || contemBusca(busca, i.nome)).map((i) => <option key={i.id} value={i.id}>{i.nome} (saldo {fmtQtd(i.saldo, i.unidade)})</option>)}</select></label><label className="text-xs text-[var(--brs-suave)]">{tipo === "ajuste" ? `Saldo contado (${atual?.unidade === "g" ? "kg" : "un"})` : `Quantidade (${atual?.unidade === "g" ? "kg" : "un"})`}<input className={input + " mt-1"} type="number" min="0.001" step="0.001" required value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></label>{tipo === "consumo_proprio" && <label className="text-xs text-[var(--brs-suave)]">Quem consumiu<select className={input + " mt-1"} required value={quem} onChange={(e) => setQuem(e.target.value)}><option value="">Escolha…</option>{admins.map((a) => <option key={a} value={a}>{a}</option>)}{admins.length > 1 && <option value="ambos">Os dois ({admins.join(" e ")})</option>}</select></label>}<label className="text-xs text-[var(--brs-suave)]">{tipo === "consumo_proprio" ? "Observação (opcional)" : "Motivo / observação"}<input className={input + " mt-1"} required={tipo === "desperdicio"} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label><button disabled={!insumos.length} className="h-10 rounded-lg bg-[var(--brs-vermelho)] text-sm font-bold text-white disabled:opacity-50">Registrar</button>
    </form>
  </div>;
}
