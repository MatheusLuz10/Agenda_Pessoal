import { describe, expect, it } from "vitest";
import { aplicarPendencias, armazenamentoMemoria, descreverEnvio, ehErroDeRede, ErroRede, FilaOffline, type ItemFila } from "./offline";

// "Servidor" de mentira: pode estar fora do ar, recusar uma ação ou gravar.
function servidor() {
  const recebidos: ItemFila[] = [];
  const porChave = new Map<string, unknown>();
  const s = {
    fora: false,
    recusar: new Set<string>(),
    recebidos,
    gravacoes: 0,
    transporte: async (item: ItemFila) => {
      if (s.fora) throw new ErroRede("Failed to fetch");
      if (porChave.has(item.chave)) return porChave.get(item.chave); // mesma chave: não grava de novo
      if (s.recusar.has(item.fn)) throw new Error("Estoque insuficiente de \"Coca\"");
      s.gravacoes++;
      recebidos.push(item);
      const r = { ok: true, chave: item.chave };
      porChave.set(item.chave, r);
      return r;
    },
  };
  return s;
}

function nova(s: ReturnType<typeof servidor>, usuario = "u1") {
  let enviados = 0;
  const fila = new FilaOffline({ armazenamento: armazenamentoMemoria(), transporte: s.transporte, usuario: () => usuario, aoEnviar: () => enviados++ });
  return { fila, enviados: () => enviados };
}

const venda = (produto: string, quantidade: number, unidade_venda: "unidade" | "embalagem" = "unidade") => ({
  forma_pagamento: "pix",
  itens: [{ produto_id: produto, unidade_venda, quantidade }],
});

describe("fila offline", () => {
  it("guarda sem internet e envia na ordem quando a internet volta", async () => {
    const s = servidor();
    s.fora = true;
    const { fila, enviados } = nova(s);
    await fila.enfileirar("registrar_venda", venda("coca", 2), "k1", new Date("2026-11-14T20:00:00Z"));
    await fila.enfileirar("salvar_categoria", { nome: "Gelo" }, "k2", new Date("2026-11-14T20:05:00Z"));
    expect(fila.ler().pendentes.map((i) => i.chave)).toEqual(["k1", "k2"]);

    await fila.sincronizar(); // ainda sem internet
    expect(fila.ler().pendentes).toHaveLength(2);
    expect(fila.ler().online).toBe(false);

    s.fora = false;
    await fila.sincronizar();
    expect(s.recebidos.map((i) => i.chave)).toEqual(["k1", "k2"]);
    expect(s.recebidos[0].feito_em).toBe("2026-11-14T20:00:00.000Z"); // data em que aconteceu
    expect(fila.ler().pendentes).toHaveLength(0);
    expect(enviados()).toBe(1); // telas recarregam uma vez
  });

  it("a mesma ação clicada duas vezes sem internet entra uma vez só", async () => {
    const s = servidor();
    const { fila } = nova(s);
    const a = await fila.enfileirar("registrar_venda", venda("coca", 2), "k1");
    const b = await fila.enfileirar("registrar_venda", venda("coca", 2), "k2");
    expect(b.chave).toBe(a.chave);
    expect(fila.ler().pendentes).toHaveLength(1);
  });

  it("reenvio da mesma chave não grava duas vezes", async () => {
    const s = servidor();
    const { fila } = nova(s);
    await fila.enfileirar("registrar_venda", venda("coca", 1), "k1");
    await s.transporte(fila.ler().pendentes[0]); // chegou ao banco, mas a resposta se perdeu
    await fila.sincronizar(); // o app reenvia
    expect(s.gravacoes).toBe(1);
    expect(fila.ler().pendentes).toHaveLength(0);
  });

  it("o que o banco recusa vira pendência; o resto segue", async () => {
    const s = servidor();
    s.recusar.add("registrar_venda");
    const { fila } = nova(s);
    await fila.enfileirar("registrar_venda", venda("coca", 99), "k1", new Date("2026-11-14T10:00:00Z"));
    await fila.enfileirar("salvar_categoria", { nome: "Gelo" }, "k2", new Date("2026-11-14T10:01:00Z"));
    await fila.sincronizar();
    expect(fila.ler().recusados.map((i) => [i.chave, i.erro])).toEqual([["k1", "Estoque insuficiente de \"Coca\""]]);
    expect(s.recebidos.map((i) => i.chave)).toEqual(["k2"]);

    // a pessoa corrige o estoque e tenta de novo
    s.recusar.clear();
    await fila.tentarDeNovo("k1");
    expect(fila.ler().recusados).toHaveLength(0);
    expect(s.recebidos.map((i) => i.chave)).toEqual(["k2", "k1"]);
  });

  it("descartar tira da fila", async () => {
    const s = servidor();
    s.recusar.add("registrar_venda");
    const { fila } = nova(s);
    await fila.enfileirar("registrar_venda", venda("coca", 99), "k1");
    await fila.sincronizar();
    await fila.descartar("k1");
    expect(fila.ler().recusados).toHaveLength(0);
  });

  it("cada login vê só a sua fila", async () => {
    const s = servidor();
    s.fora = true;
    const arm = armazenamentoMemoria();
    let usuario = "u1";
    const fila = new FilaOffline({ armazenamento: arm, transporte: s.transporte, usuario: () => usuario });
    await fila.enfileirar("salvar_categoria", { nome: "A" }, "k1");
    usuario = "u2";
    await fila.carregar();
    expect(fila.ler().pendentes).toHaveLength(0);
  });

  it("sincronizar duas vezes ao mesmo tempo não envia em dobro", async () => {
    const s = servidor();
    const { fila } = nova(s);
    await fila.enfileirar("salvar_categoria", { nome: "A" }, "k1");
    await Promise.all([fila.sincronizar(), fila.sincronizar()]);
    expect(s.recebidos).toHaveLength(1);
  });
});

describe("estoque mostrado desconta as vendas ainda não enviadas", () => {
  const fila = [
    { fn: "registrar_venda", payload: venda("coca", 3) },
    { fn: "registrar_venda", payload: venda("skol", 1, "embalagem") },
    { fn: "salvar_categoria", payload: { nome: "x" } },
  ] as ItemFila[];
  it("no PDV e no Estoque (caixa vira unidades)", () => {
    const pdv = [
      { produto_id: "coca", unidades_por_embalagem: 1, saldo_unidades: 10 },
      { produto_id: "skol", unidades_por_embalagem: 12, saldo_unidades: 30, saldo_embalagens: 2.5 },
      { produto_id: "agua", unidades_por_embalagem: 1, saldo_unidades: 5 },
    ];
    const r = aplicarPendencias("estoque", pdv, fila);
    expect(r.map((x) => x.saldo_unidades)).toEqual([7, 18, 5]);
    expect(r[1].saldo_embalagens).toBe(1.5);
    expect(aplicarPendencias("cadastros", pdv, fila)).toBe(pdv); // outras telas não mudam
  });
});

describe("textos e erros", () => {
  it("descreve a ação para a pessoa", () => {
    expect(descreverEnvio("registrar_venda", venda("coca", 1))).toBe("Venda (1 item)");
    expect(descreverEnvio("salvar_produto", { nome: "Coca 2L" })).toBe('Cadastro de produto "Coca 2L"');
  });
  it("reconhece erro de internet", () => {
    expect(ehErroDeRede(new Error("TypeError: Failed to fetch"))).toBe(true);
    expect(ehErroDeRede({ message: "x" }, 503)).toBe(true);
    expect(ehErroDeRede(new Error("Estoque insuficiente"), 400)).toBe(false);
  });
});

import { unidadesPendentes as pendentesCombo } from "@/modules/deu-sede/data/offline";
describe("venda de combo na fila", () => {
  it("desconta os produtos de dentro do combo", () => {
    const fila: ItemFila[] = [{ chave: "a", fn: "registrar_venda", rotulo: "Venda", feito_em: "", usuario: "", estado: "pendente", tentativas: 0, payload: { itens: [{ combo_id: "c", quantidade: 2, componentes: [{ produto_id: "w", quantidade: 1 }, { produto_id: "g", quantidade: 3 }] }, { produto_id: "w", quantidade: 1 }] } }];
    const m = pendentesCombo(fila, () => 1);
    expect(m.get("w")).toBe(3);
    expect(m.get("g")).toBe(6);
  });
});
