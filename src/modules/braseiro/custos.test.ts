import { describe, expect, it } from "vitest";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { custoDoInsumo, custoDoItem, historicoPorDia, margemDoPreco, planejarPreparo, precoSugerido, quantidadeUtil, type InsumoCusto, type PreparoSalvo } from "@/modules/braseiro/custos";

const item = (id: string, categoria: ItemCardapio["categoria"], preco: number): ItemCardapio => ({ id, nome: id, descricao: "", preco, categoria, desenho: "carne", esgotado: false, ordem: 0 });
const ins = (id: string, o: Partial<InsumoCusto> = {}): InsumoCusto => ({ id, nome: id, tipo: "carne", unidade: "g", minimo: 0, perda_pct: 0, saldo: 0, custo_ultimo: null, custo_medio: null, ...o });
const cfg = { extra_por_espeto: 0.5, carvao_por_dia: 30, margem_pct: 60 };

describe("custos do Braseiro", () => {
  it("perda: 5 kg com 10% sobram 4,5 kg e o kg útil fica mais caro", () => {
    expect(quantidadeUtil(5000, 10)).toBe(4500);
    expect(custoDoInsumo(ins("a"), { quantidade: 5000, valor_total: 200, perda_pct: 10 })! * 1000).toBeCloseTo(44.444, 2);
  });
  it("sem compra no dia usa o último preço; sem preço nenhum fica sem preço", () => {
    expect(custoDoInsumo(ins("a", { custo_ultimo: 0.04 }))).toBe(0.04);
    expect(custoDoInsumo(ins("a", { custo_medio: 0.03 }))).toBe(0.03);
    expect(custoDoInsumo(ins("a"))).toBeNull();
  });
  it("espetinho: carne + palito + extra + carvão dividido pelos espetos do dia", () => {
    const c = custoDoItem(item("carne", "espetinhos", 10), [{ item_id: "carne", insumo_id: "alc", quantidade: 100 }, { item_id: "carne", insumo_id: "pal", quantidade: 1 }],
      [ins("alc", { custo_ultimo: 0.04 }), ins("pal", { unidade: "unidade", tipo: "descartavel", custo_ultimo: 0.05 })], cfg, 60);
    expect(c.insumos).toBeCloseTo(4.05);
    expect(c.extra).toBe(0.5);
    expect(c.carvao).toBeCloseTo(0.5);
    expect(c.total).toBeCloseTo(5.05);
  });
  it("acompanhamento não leva extra nem carvão", () => {
    const c = custoDoItem(item("farofa", "acompanhamentos", 5), [{ item_id: "farofa", insumo_id: "far", quantidade: 50 }], [ins("far", { tipo: "ingrediente", custo_ultimo: 0.008 })], cfg, 60);
    expect(c.total).toBeCloseTo(0.4);
  });
  it("preço sugerido pela margem, arredondado para cima de 50 em 50 centavos", () => {
    expect(precoSugerido(4, 60)).toBe(10);
    expect(precoSugerido(5.05, 60)).toBe(13);
    expect(precoSugerido(0, 60)).toBe(0);
    expect(margemDoPreco(10, 4)).toBe(60);
  });
  it("plano do dia: necessidade de carne, falta, custo, receita e lucro", () => {
    const itens = [item("carne", "espetinhos", 10), item("farofa", "acompanhamentos", 5), item("refri", "bebidas", 6)];
    const receitas = [{ item_id: "carne", insumo_id: "alc", quantidade: 100 }, { item_id: "farofa", insumo_id: "far", quantidade: 50 }];
    const insumos = [ins("alc", { saldo: 1000, custo_ultimo: 0.04 }), ins("far", { tipo: "ingrediente", custo_ultimo: 0.008 })];
    const p = planejarPreparo(itens, { carne: 60, farofa: 20, refri: 10 }, receitas, insumos, cfg, { alc: { quantidade: 5000, valor_total: 200, perda_pct: 10 } });
    expect(p.linhas.map((l) => l.item.id)).toEqual(["carne", "farofa"]);
    expect(p.espetos).toBe(60);
    const alc = p.necessidades.find((x) => x.insumo.id === "alc")!;
    expect(alc.precisa).toBe(6000);
    expect(alc.disponivel).toBe(5500);
    expect(alc.falta).toBe(500);
    // carne 100 g a 0,04444 = 4,444 + 0,5 + 0,5 = 5,444 × 60 ; farofa 0,4 × 20
    expect(p.custoTotal).toBeCloseTo(60 * (4.4444 + 1) + 8, 1);
    expect(p.carvao).toBeCloseTo(30);
    expect(p.receita).toBe(700);
    expect(p.lucro).toBeCloseTo(700 - p.custoTotal);
  });
  it("avisa item sem receita e insumo sem preço", () => {
    const p = planejarPreparo([item("kafta", "espetinhos", 9), item("carne", "espetinhos", 10)], { kafta: 5, carne: 5 }, [{ item_id: "carne", insumo_id: "alc", quantidade: 100 }], [ins("alc", { nome: "Alcatra" })], cfg);
    expect(p.semReceita).toEqual(["kafta"]);
    expect(p.semPreco).toEqual(["Alcatra"]);
  });
  it("histórico: soma preparos do dia, compara com vendas e mostra variação do preço da carne", () => {
    const base = { extra_por_espeto: 0, carvao: 0, observacoes: "", receita_prevista: 0 };
    const preparos: PreparoSalvo[] = [
      { ...base, id: "p1", dia: "2026-11-10", criado_em: "2026-11-10T10:00:00Z", custo_total: 100, itens: [{ item_id: "carne", nome: "Carne", categoria: "espetinhos", quantidade: 20, custo_unitario: 5, preco_venda: 10 }], compras: [{ insumo_id: "alc", nome: "Alcatra", unidade: "g", quantidade_comprada: 2000, quantidade_util: 2000, valor_total: 76, perda_pct: 0 }] },
      { ...base, id: "p2", dia: "2026-11-11", criado_em: "2026-11-11T10:00:00Z", custo_total: 200, itens: [{ item_id: "carne", nome: "Carne", categoria: "espetinhos", quantidade: 30, custo_unitario: 5, preco_venda: 10 }], compras: [{ insumo_id: "alc", nome: "Alcatra", unidade: "g", quantidade_comprada: 2000, quantidade_util: 2000, valor_total: 80, perda_pct: 0 }] },
      { ...base, id: "p3", dia: "2026-11-11", criado_em: "2026-11-11T15:00:00Z", custo_total: 50, itens: [{ item_id: "carne", nome: "Carne", categoria: "espetinhos", quantidade: 10, custo_unitario: 6, preco_venda: 10 }], compras: [] },
    ];
    const h = historicoPorDia(preparos, [{ dia: "2026-11-11", item_id: "carne", quantidade: 35 }]);
    expect(h.map((d) => d.dia)).toEqual(["2026-11-11", "2026-11-10"]);
    expect(h[0].custoTotal).toBe(250);
    expect(h[0].itens[0]).toMatchObject({ preparado: 40, vendido: 35, sobra: 5 });
    expect(h[0].itens[0].custoParado).toBeCloseTo(5 * 5.25);
    expect(h[0].compras[0].precoUtil * 1000).toBeCloseTo(40);
    expect(h[0].compras[0].precoAnterior! * 1000).toBeCloseTo(38);
    expect(h[1].compras[0].precoAnterior).toBeNull();
  });
});
