import { describe, expect, it } from "vitest";
import { montarConsumo, quemDoMotivo, totaisPorPessoa, type ItemConsumo } from "@/modules/deu-sede/domain/consumoPessoal";

const item = (o: Partial<ItemConsumo>): ItemConsumo => ({
  origem: "deusede", id: "1", quando: "2026-11-17T10:00:00Z", dia: "2026-11-17", produto: "Gelo", quantidade: 2, unidade: "un",
  custo_unitario: 8, preco_venda_unitario: 15, motivo: "Consumo pessoal — Matheus Luz", ...o,
});

describe("motivo escrito à mão", () => {
  it("acha o nome no texto", () => {
    expect(quemDoMotivo("consumo pessoall do Matheus")).toEqual(["Matheus Luz"]);
    expect(quemDoMotivo("uso pessoal heron e matheus")).toEqual(["Matheus Luz", "J. Heron"]);
    expect(quemDoMotivo("Uso próprio")).toEqual([]);
  });
});

describe("consumo pessoal", () => {
  it("lê quem consumiu do motivo", () => {
    expect(quemDoMotivo("Consumo pessoal — Matheus Luz")).toEqual(["Matheus Luz"]);
    expect(quemDoMotivo("Consumo pessoal — Matheus Luz e J. Heron")).toEqual(["Matheus Luz", "J. Heron"]);
    expect(quemDoMotivo("Consumo pessoal — J. Heron · churrasco de domingo")).toEqual(["J. Heron"]);
    expect(quemDoMotivo("Consumo pessoal")).toEqual([]);
  });
  it("valores e totais por pessoa (os dois dividem ao meio)", () => {
    const l = montarConsumo([
      item({ id: "a" }),
      item({ id: "b", quantidade: 1, motivo: "Consumo pessoal — Matheus Luz e J. Heron" }),
      item({ id: "c", origem: "braseiro", quantidade: 200, unidade: "g", custo_unitario: 0.06, preco_venda_unitario: null, motivo: "Consumo pessoal — J. Heron" }),
    ]);
    expect(l[0].valorCusto).toBe(16);
    expect(l[0].valorVenda).toBe(30);
    expect(l[2].valorCusto).toBe(12);
    expect(l[2].valorVenda).toBeNull();
    const t = totaisPorPessoa(l);
    const ml = t.find((x) => x.nome === "Matheus Luz")!;
    const jh = t.find((x) => x.nome === "J. Heron")!;
    expect(ml.custo).toBe(20); // 16 + 8/2
    expect(ml.venda).toBe(37.5); // 30 + 15/2
    expect(jh.custo).toBe(16); // 12 + 8/2
    expect(ml.sozinho).toBe(1);
    expect(ml.dividido).toBe(1);
  });
});
