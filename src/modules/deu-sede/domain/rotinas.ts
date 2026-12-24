// ROTINAS (0111): checklist do dia, por parte do dia.

export type PeriodoRotina = "comeco" | "meio" | "tarde" | "noite" | "final";

export const PERIODOS: { valor: PeriodoRotina; rotulo: string }[] = [
  { valor: "comeco", rotulo: "Começo do dia" },
  { valor: "meio", rotulo: "Meio do dia" },
  { valor: "tarde", rotulo: "Tarde" },
  { valor: "noite", rotulo: "Noite" },
  { valor: "final", rotulo: "Final do dia" },
];

export const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export interface ItemRotina {
  id: string;
  periodo: PeriodoRotina;
  texto: string;
  /** 0 = domingo; null = todo dia */
  dia_semana: number | null;
  /** vale para o dia de hoje? */
  hoje: boolean;
  feito_em: string | null;
  quem: string | null;
}

export interface DadosRotinas {
  dia: string;
  hora: number;
  itens: ItemRotina[];
}

/** Parte do dia que abre primeiro. A loja vende até de madrugada: até 6h ainda é o final do dia. */
export function periodoDaHora(hora: number): PeriodoRotina {
  if (hora < 6 || hora >= 23) return "final";
  if (hora < 12) return "comeco";
  if (hora < 14) return "meio";
  if (hora < 18) return "tarde";
  return "noite";
}

export function contar(itens: ItemRotina[], periodo?: PeriodoRotina): { feitos: number; total: number } {
  const l = itens.filter((i) => i.hoje && (!periodo || i.periodo === periodo));
  return { feitos: l.filter((i) => i.feito_em).length, total: l.length };
}
