// Alerta de lucro dos combos (pedido do dono, 24/12): combo ativo sem lucro,
// com lucro baixo ou com produto sem custo aparece no topo do app.
// Combo com preço menor ou igual ao custo já cai no alerta de emergência
// (AlertaSemLucro, 0098); aqui entram os outros casos.

/** Abaixo desta margem (lucro ÷ preço) o combo entra no alerta. */
export const MARGEM_MINIMA_COMBO = 0.15;

export type ComboParaAlerta = {
  id: string;
  nome: string;
  preco: number;
  custo: number;
  ativo: boolean;
  sem_custo: boolean | null;
  itens: { nome: string; custo_unitario: number | null; ativo?: boolean }[];
};

export type AlertaCombo = {
  id: string;
  nome: string;
  motivo: "sem_lucro" | "lucro_baixo" | "sem_custo";
  preco: number;
  custo: number;
  lucro: number;
  margem: number;
  /** produtos do combo sem custo no cadastro */
  semCusto: string[];
};

const ORDEM: Record<AlertaCombo["motivo"], number> = { sem_lucro: 0, sem_custo: 1, lucro_baixo: 2 };

export function alertasDeCombo(combos: ComboParaAlerta[], margemMinima = MARGEM_MINIMA_COMBO): AlertaCombo[] {
  const r: AlertaCombo[] = [];
  for (const c of combos) {
    if (!c.ativo) continue;
    const preco = Number(c.preco) || 0;
    const custo = Number(c.custo) || 0;
    const lucro = Math.round((preco - custo) * 100) / 100;
    const margem = preco > 0 ? lucro / preco : 0;
    const semCusto = (c.itens ?? []).filter((i) => i.custo_unitario == null || Number(i.custo_unitario) <= 0).map((i) => i.nome);
    const motivo: AlertaCombo["motivo"] | null =
      semCusto.length > 0 || c.sem_custo ? "sem_custo" : lucro <= 0 ? "sem_lucro" : margem < margemMinima ? "lucro_baixo" : null;
    if (motivo) r.push({ id: c.id, nome: c.nome, motivo, preco, custo, lucro, margem, semCusto });
  }
  return r.sort((a, b) => ORDEM[a.motivo] - ORDEM[b.motivo] || a.margem - b.margem);
}
