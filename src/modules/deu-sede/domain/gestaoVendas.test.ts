import { describe, expect, it } from "vitest";
import { FILTROS_INICIAIS, filtrar, resumir, type DadosGestao, type VendaGestao } from "@/modules/deu-sede/domain/gestaoVendas";

const venda = (v: Partial<VendaGestao>): VendaGestao => ({
  id: "v", numero_formatado: "VEN-1", created_at: "2026-11-20T15:00:00Z", data: "2026-11-20", hora: 12, status: "concluida",
  forma_pagamento: "dinheiro", pagamentos: [{ forma: "dinheiro", valor: 0 }], cliente: null, subtotal: 0, desconto: 0, total: 0,
  custo_total: 0, taxa_entrega: 0, valor_recebido: null, troco: null, motivo_cancelamento: null, vendedor: "Ana", qtd_itens: 1, ...v,
});

const dados: DadosGestao = {
  de: "2026-11-19",
  ate: "2026-11-20",
  vendas: [
    venda({ id: "a", numero_formatado: "VEN-1", total: 100, custo_total: 60, pagamentos: [{ forma: "dinheiro", valor: 100 }], data: "2026-11-19", hora: 9 }),
    venda({ id: "b", numero_formatado: "VEN-2", total: 50, custo_total: 20, forma_pagamento: "misto", pagamentos: [{ forma: "pix", valor: 30 }, { forma: "debito", valor: 20 }], taxa_entrega: 5, cliente: "João" }),
    venda({ id: "c", numero_formatado: "VEN-3", total: 40, custo_total: 10, pagamentos: [{ forma: "credito", valor: 40 }], vendedor: "Bia" }),
    venda({ id: "d", numero_formatado: "VEN-4", total: 999, status: "cancelada", pagamentos: [{ forma: "pix", valor: 999 }] }),
  ],
  itens: [
    { venda_id: "a", produto_id: "1", produto_nome: "Skol", categoria: "Cervejas", quantidade_unidades: 20, subtotal: 100, custo: 60, sem_custo: false },
    { venda_id: "b", produto_id: "2", produto_nome: "Red Bull", categoria: "Energéticos", quantidade_unidades: 5, subtotal: 50, custo: 20, sem_custo: false },
    { venda_id: "c", produto_id: "1", produto_nome: "Skol", categoria: "Cervejas", quantidade_unidades: 8, subtotal: 40, custo: 10, sem_custo: false },
    { venda_id: "d", produto_id: "1", produto_nome: "Skol", categoria: "Cervejas", quantidade_unidades: 99, subtotal: 999, custo: 1, sem_custo: false },
  ],
};

describe("gestão de vendas", () => {
  it("soma faturamento, ganho e cada forma de pagamento (só concluídas)", () => {
    const f = filtrar(dados, { ...FILTROS_INICIAIS, status: "todas" });
    const r = resumir(f.vendas, f.itens);
    expect(r.faturamento).toBe(190);
    expect(r.ganho).toBe(100);
    expect(r.margem).toBe(52.63);
    expect(r.porForma).toEqual({ dinheiro: 100, pix: 30, debito: 20, credito: 40, outro: 0 });
    expect(r.cartao).toBe(60);
    expect(r.canceladas).toBe(1);
    expect(r.valorCancelado).toBe(999);
    expect(r.fretes).toBe(5);
    expect(r.porProduto[0]).toEqual({ chave: "Skol", qtd: 28, total: 140, custo: 70, lucro: 70 });
    expect(r.porDia.map((d) => d.chave)).toEqual(["2026-11-19", "2026-11-20"]);
    expect(r.porVendedor[0].chave).toBe("Ana");
  });
  it("filtra por forma, entrega, categoria, vendedor e busca", () => {
    const n = (f: Partial<typeof FILTROS_INICIAIS>) => filtrar(dados, { ...FILTROS_INICIAIS, ...f }).vendas.map((v) => v.id);
    expect(n({ forma: "pix" })).toEqual(["b"]);
    expect(n({ forma: "misto" })).toEqual(["b"]);
    expect(n({ entrega: "com" })).toEqual(["b"]);
    expect(n({ categoria: "Cervejas" })).toEqual(["a", "c"]);
    expect(n({ vendedor: "Bia" })).toEqual(["c"]);
    expect(n({ busca: "joao" })).toEqual(["b"]);
    expect(n({ busca: "red bull" })).toEqual(["b"]);
    expect(n({ status: "cancelada" })).toEqual(["d"]);
  });
});
