// RELATÓRIO DE CONSUMO PESSOAL (migração 0043): quem consumiu, quantidade
// e valores. "Os dois" divide o valor ao meio na conta de cada um.

export interface ItemConsumo {
  origem: "deusede" | "braseiro";
  id: string;
  quando: string;
  dia: string;
  produto: string;
  quantidade: number;
  unidade: "un" | "g";
  custo_unitario: number | null;
  preco_venda_unitario: number | null;
  motivo: string | null;
}

export interface LinhaConsumo extends ItemConsumo {
  /** nomes de quem consumiu (vazio = não informado) */
  quem: string[];
  valorCusto: number;
  valorVenda: number | null;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** "Consumo pessoal — Matheus Luz e J. Heron · obs" -> ["Matheus Luz", "J. Heron"] */
export function quemDoMotivo(motivo: string | null): string[] {
  const m = (motivo ?? "").match(/Consumo pessoal\s*[—-]\s*([^·]+)/i);
  if (!m) {
    // motivo escrito à mão (lançamentos antigos): procura o nome no texto
    const t = (motivo ?? "").toLowerCase();
    return [/matheus/.test(t) && "Matheus Luz", /heron/.test(t) && "J. Heron"].filter(Boolean) as string[];
  }
  return m[1]
    .split(/\s+e\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function montarConsumo(itens: ItemConsumo[]): LinhaConsumo[] {
  return itens.map((i) => ({
    ...i,
    quem: quemDoMotivo(i.motivo),
    valorCusto: Math.round(n(i.quantidade) * n(i.custo_unitario) * 100) / 100,
    valorVenda: i.preco_venda_unitario === null ? null : Math.round(n(i.quantidade) * n(i.preco_venda_unitario) * 100) / 100,
  }));
}

export interface TotalPessoa {
  nome: string;
  /** itens só desta pessoa */
  sozinho: number;
  /** metade (ou a parte) do que consumiu junto */
  dividido: number;
  custo: number;
  venda: number;
}

/** Total de cada pessoa: o que consumiu sozinha + a parte do que consumiu junto. */
export function totaisPorPessoa(linhas: LinhaConsumo[]): TotalPessoa[] {
  const m = new Map<string, TotalPessoa>();
  for (const l of linhas) {
    const pessoas = l.quem.length ? l.quem : ["Não informado"];
    const parte = 1 / pessoas.length;
    for (const p of pessoas) {
      const t = m.get(p) ?? { nome: p, sozinho: 0, dividido: 0, custo: 0, venda: 0 };
      if (pessoas.length === 1) t.sozinho += 1;
      else t.dividido += 1;
      t.custo += l.valorCusto * parte;
      t.venda += (l.valorVenda ?? 0) * parte;
      m.set(p, t);
    }
  }
  return [...m.values()]
    .map((t) => ({ ...t, custo: Math.round(t.custo * 100) / 100, venda: Math.round(t.venda * 100) / 100 }))
    .sort((a, b) => b.custo - a.custo);
}

export const descreverQuem = (quem: string[]) => (quem.length === 0 ? "Não informado" : quem.length === 2 ? `Os dois (${quem.join(" e ")})` : quem.join(", "));
