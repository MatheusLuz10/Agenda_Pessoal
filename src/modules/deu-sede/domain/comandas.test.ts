import { describe, expect, it } from "vitest";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { itemOutro } from "@/modules/deu-sede/domain/pdv";
import { agruparItensComanda, carrinhoParaComanda, comandaParaCarrinho, comandaVazia, comandasComAlgo, vaziaComNome, vaziaDaMesa, juntarPagamentos, contasParaJuntar, listaFiados, moverMesa, ordemPadrao, ordenarMesas, pagoComanda, rotuloComanda, rotuloConta, separarPorMesa, type Comanda, type ItemComanda } from "@/modules/deu-sede/domain/comandas";

const prod = (id: string, preco: number): ProdutoPdv => ({ produto_id: id, nome: id, codigo: null, marca: null, categoria_id: "c", categoria_nome: "C", tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: preco, preco_venda_embalagem: null, saldo_unidades: 50 });
const item = (o: Partial<Comanda["itens"][number]>) => ({ id: Math.random().toString(), produto_id: null, combo_id: null, descricao: "x", unidade_venda: "unidade" as const, quantidade: 1, preco_unitario: 8, lancado_por: null, lancado_em: "", ...o });

describe("comandas", () => {
  it("rótulo da mesa e do nome", () => {
    expect(rotuloComanda({ mesa: 3, nome: null })).toBe("Mesa 3");
    expect(rotuloComanda({ mesa: null, nome: "Balcão" })).toBe("Balcão");
    expect(rotuloComanda({ mesa: 2, nome: "João" })).toBe("Mesa 2 · João");
  });
  it("vira carrinho: junta iguais, mantém preço lançado, avulso vira Outro", () => {
    const c: Comanda = { id: "c", numero: 1, mesa: 1, nome: null, status: "aberta", aberta_por: null, aberta_em: "", total: 0, itens: [
      item({ produto_id: "skol", quantidade: 2, preco_unitario: 5 }),
      item({ produto_id: "skol", quantidade: 1, preco_unitario: 5 }),
      item({ produto_id: "skol", quantidade: 1, preco_unitario: 4.5 }),
      item({ descricao: "Porção", quantidade: 1, preco_unitario: 10 }),
    ] };
    const carr = comandaParaCarrinho(c, [prod("skol", 5)]);
    expect(carr.map((i) => [i.produto.nome, i.quantidade, i.preco_manual])).toEqual([["skol", 3, null], ["skol", 1, 4.5], ["Porção", 1, null]]);
    expect(carr[2].avulso).toBeTruthy();
  });
});

describe("comanda agrupada", () => {
  const it0 = (id: string, o: Partial<ItemComanda>): ItemComanda => ({ id, produto_id: null, combo_id: null, descricao: "gelo", unidade_venda: "unidade", quantidade: 1, preco_unitario: 5, lancado_por: null, lancado_em: "2026-12-01T10:00:00Z", ...o });
  it("junta linhas iguais e tirar leva a mais nova", () => {
    const g = agruparItensComanda([it0("a", {}), it0("b", { produto_id: "p1", descricao: "Cachaça" }), it0("c", { descricao: "Gelo " }), it0("d", { preco_unitario: 6 })]);
    expect(g.map((x) => [x.item.descricao, x.quantidade, x.linhas[0].id])).toEqual([["gelo", 2, "c"], ["Cachaça", 1, "b"], ["gelo", 1, "d"]]);
  });
});

describe("venda vira comanda", () => {
  it("leva produto (com o desconto do item), combo e Outro; sem preço fica de fora", () => {
    const base = { chave: "k", unidade_venda: "unidade" as const, preco_manual: null, desconto: 0, desconto_tipo: "valor" as const };
    const r = carrinhoParaComanda([
      { ...base, produto: prod("p1", 10), quantidade: 2, desconto: 1 },
      { ...base, produto: { ...prod("c1", 30), combo: true }, quantidade: 1 },
      itemOutro("gelo", 5, 3, null),
      { ...base, produto: { ...prod("p2", 0), preco_venda: null }, quantidade: 1 },
    ]);
    expect(r.itens).toEqual([
      { produto_id: "p1", unidade_venda: "unidade", quantidade: 2, preco_unitario: 9 },
      { combo_id: "c1", quantidade: 1, preco_unitario: 30 },
      { descricao: "gelo", quantidade: 3, preco_unitario: 5 },
    ]);
    expect(r.semPreco).toEqual(["p2"]);
  });
});

// PAGAR POR VALOR (0103)
describe("pago por valor na comanda", () => {
  it("soma o que já foi pago", () => {
    const pagamentos = [
      { id: "a", forma: "pix" as const, valor: 50, feito_por: null, feito_em: "2026-12-20T00:00:00Z" },
      { id: "b", forma: "dinheiro" as const, valor: 10.1, feito_por: null, feito_em: "2026-12-20T00:00:00Z" },
    ];
    expect(pagoComanda({ pagamentos })).toBe(60.1);
    expect(pagoComanda({ pago: 20 })).toBe(20);
    expect(pagoComanda({})).toBe(0);
  });
  it("junta o já pago com o que se cobra agora, sem partes vazias", () => {
    expect(juntarPagamentos([{ forma: "pix", valor: 50 }], [{ forma: "dinheiro", valor: 30 }, { forma: "debito", valor: 0 }])).toEqual([
      { forma: "pix", valor: 50 },
      { forma: "dinheiro", valor: 30 },
    ]);
  });
});

describe("fiado", () => {
  it("lista só os fiados, do mais antigo para o mais novo", () => {
    const base: Comanda = { id: "", numero: 1, mesa: null, nome: "x", status: "aberta", aberta_por: null, aberta_em: "2026-12-01T10:00:00Z", total: 10, itens: [] };
    const lista = [
      { ...base, id: "a", status: "aberta" as const },
      { ...base, id: "b", status: "fiado" as const, fiado_em: "2026-12-20T22:00:00Z" },
      { ...base, id: "c", status: "fiado" as const, fiado_em: "2026-12-18T21:00:00Z" },
    ];
    expect(listaFiados(lista).map((c) => c.id)).toEqual(["c", "b"]);
  });
});

describe("organizar mesas (0115)", () => {
  it("sem ordem guardada: 1, 2, 3...", () => {
    expect(ordenarMesas(4, null)).toEqual([1, 2, 3, 4]);
    expect(ordenarMesas(0, [2, 1])).toEqual([]);
  });
  it("usa a ordem guardada; mesa nova vai pro fim; mesa que não existe mais sai", () => {
    expect(ordenarMesas(4, [3, 1, 4, 2])).toEqual([3, 1, 4, 2]);
    expect(ordenarMesas(5, [3, 1])).toEqual([3, 1, 2, 4, 5]);
    expect(ordenarMesas(3, [5, 3, 4, 1, 3])).toEqual([3, 1, 2]);
  });
  it("arrastar: a mesa vai para o lugar e as outras andam", () => {
    expect(moverMesa([1, 2, 3, 4], 4, 0)).toEqual([4, 1, 2, 3]);
    expect(moverMesa([1, 2, 3, 4], 1, 2)).toEqual([2, 3, 1, 4]);
    expect(moverMesa([1, 2, 3], 2, 9)).toEqual([1, 3, 2]);
    const l = [1, 2, 3];
    expect(moverMesa(l, 2, 1)).toBe(l);
    expect(moverMesa(l, 7, 0)).toBe(l);
  });
  it("sabe se está na ordem de sempre", () => {
    expect(ordemPadrao([1, 2, 3])).toBe(true);
    expect(ordemPadrao([2, 1, 3])).toBe(false);
  });
});

describe("juntar contas (0122)", () => {
  const base: Comanda = { id: "", numero: 1, mesa: null, nome: null, status: "aberta", aberta_por: null, aberta_em: "", total: 8, itens: [item({})] };
  const lista: Comanda[] = [
    { ...base, id: "f", nome: "Zé", status: "fiado" },
    { ...base, id: "n", nome: "Bia" },
    { ...base, id: "m3", mesa: 3 },
    { ...base, id: "m1", mesa: 1 },
    { ...base, id: "x", mesa: 2, status: "fechada" },
    { ...base, id: "j", mesa: 4, status: "juntada" },
  ];
  it("lista as outras contas abertas: mesas, comandas com nome, fiados", () => {
    expect(contasParaJuntar(lista, "m1").map((c) => c.id)).toEqual(["m3", "n", "f"]);
  });
  it("comanda vazia não entra na lista de juntar", () => {
    expect(contasParaJuntar([...lista, { ...base, id: "v", mesa: 5, itens: [] }], "m1").map((c) => c.id)).toEqual(["m3", "n", "f"]);
  });
  it("rótulo mostra quando é fiado", () => {
    expect(rotuloConta({ mesa: null, nome: "Zé", status: "fiado" })).toBe("Fiado · Zé");
    expect(rotuloConta({ mesa: 3, nome: "Bia", status: "aberta" })).toBe("Mesa 3 · Bia");
  });
});

describe("separarPorMesa (0132)", () => {
  const item = (id: string, descricao: string, quantidade: number, preco: number): ItemComanda => ({
    id, produto_id: null, combo_id: null, descricao, unidade_venda: "unidade", quantidade, preco_unitario: preco, lancado_por: null, lancado_em: "2026-12-31T20:00:00Z",
  });
  const conta = { id: "c", numero: 9, mesa: 5, nome: null, status: "aberta" as const, itens: [item("1", "Brahma", 2, 5), item("2", "Skol", 1, 6), item("3", "Gelo", 1, 3), item("4", "Coca", 1, 8)] };
  const origem = (id: string, mesa: number, nome: string | null, ids: string[], em: string, destino = "c") => ({
    origem_id: id, destino_id: destino, numero: mesa * 10, mesa, nome, status: "aberta" as const, feita_por: null, feita_em: em, total: 0, itens_ids: ids,
  });

  it("sem junção: null (lista normal)", () => {
    expect(separarPorMesa(conta, [])).toBeNull();
    expect(separarPorMesa(conta, undefined)).toBeNull();
  });

  it("cada mesa com o nome, os itens e o subtotal; a própria conta primeiro", () => {
    const r = separarPorMesa(conta, [origem("m3", 3, "Carlos", ["2", "3"], "2026-12-31T21:00:00Z")])!;
    expect(r.map((g) => [g.rotulo, g.itens.map((i) => i.descricao), g.subtotal, g.propria])).toEqual([
      ["Mesa 5", ["Brahma", "Coca"], 18, true],
      ["Mesa 3 · Carlos", ["Skol", "Gelo"], 9, false],
    ]);
  });

  it("cadeia (A foi para B, B veio para esta): o item fica com a mesa de onde saiu primeiro", () => {
    const r = separarPorMesa(conta, [
      origem("b", 2, null, ["2", "3"], "2026-12-31T22:00:00Z"),
      origem("a", 1, null, ["3"], "2026-12-31T21:00:00Z", "b"),
    ])!;
    expect(r.map((g) => [g.rotulo, g.itens.map((i) => i.id)])).toEqual([
      ["Mesa 5", ["1", "4"]],
      ["Mesa 1", ["3"]],
      ["Mesa 2", ["2"]],
    ]);
  });
});

describe("comanda vazia não fica aberta", () => {
  const base: Comanda = { id: "", numero: 1, mesa: null, nome: null, status: "aberta", aberta_por: null, aberta_em: "", total: 0, itens: [] };
  it("sem produto e sem valor pago = vazia, com ou sem nome", () => {
    expect(comandaVazia({ ...base, mesa: 3 })).toBe(true);
    expect(comandaVazia({ ...base, nome: "João" })).toBe(true);
  });
  it("com produto, com valor pago ou fiado não é vazia", () => {
    expect(comandaVazia({ ...base, mesa: 3, itens: [item({})] })).toBe(false);
    expect(comandaVazia({ ...base, mesa: 3, pagamentos: [{ id: "g", forma: "pix", valor: 10, feito_por: null, feito_em: "" }] })).toBe(false);
    expect(comandaVazia({ ...base, mesa: 3, pago: 5 })).toBe(false);
    expect(comandaVazia({ ...base, nome: "Zé", status: "fiado" })).toBe(false);
  });
  it("só as que têm algo contam como abertas", () => {
    const l: Comanda[] = [
      { ...base, id: "v", mesa: 3 },
      { ...base, id: "c", mesa: 1, itens: [item({})] },
      { ...base, id: "n", nome: "Bia" },
    ];
    expect(comandasComAlgo(l).map((c) => c.id)).toEqual(["c"]);
  });
  it("acha a vazia da mesa ou do nome para usar de novo", () => {
    const l: Comanda[] = [
      { ...base, id: "v", mesa: 3 },
      { ...base, id: "c", mesa: 1, itens: [item({})] },
      { ...base, id: "n", nome: "Bia " },
    ];
    expect(vaziaDaMesa(l, 3)?.id).toBe("v");
    expect(vaziaDaMesa(l, 1)).toBeUndefined();
    expect(vaziaComNome(l, "bia")?.id).toBe("n");
    expect(vaziaComNome(l, "Carlos")).toBeUndefined();
  });
});
