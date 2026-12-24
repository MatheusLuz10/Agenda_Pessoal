import { expect, it } from "vitest";
import { parcelasNoVencimento } from "./financeiro";

it("alerta só o que está em aberto e já venceu ou vence hoje", () => {
  const p = (id: string, vencimento: string, status = "aberta") => ({ id, vencimento, status, valor: 10 });
  const contas = [
    { descricao: "Energia", parcelas: [p("a", "2027-01-23"), p("b", "2027-02-23")] },
    { descricao: "Internet", parcelas: [p("c", "2027-01-20"), p("d", "2026-12-20", "paga")] },
  ];
  expect(parcelasNoVencimento(contas, "2027-01-23").map((x) => `${x.descricao} ${x.id}`)).toEqual(["Internet c", "Energia a"]);
  expect(parcelasNoVencimento(contas, "2027-01-19")).toEqual([]);
});
