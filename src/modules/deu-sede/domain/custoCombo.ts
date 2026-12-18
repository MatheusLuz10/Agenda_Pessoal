// Custo de um produto dentro do combo: o "Preço de custo" do cadastro
// (as notas e recebimentos já atualizam esse campo). Só se o cadastro
// estiver vazio vale o custo da última entrada do estoque.
// Igual ao banco: deusede.custo_combo_item (migração 0097).
export function custoDoItemDoCombo(custoCadastro: number | string | null | undefined, ultimoCustoEntrada: number | string | null | undefined): number | null {
  const ler = (v: number | string | null | undefined) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return ler(custoCadastro) ?? ler(ultimoCustoEntrada);
}
