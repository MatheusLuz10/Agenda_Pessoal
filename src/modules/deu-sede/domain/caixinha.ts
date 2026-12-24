// CAIXINHA DO LUCRO (0108): quanto separar das vendas de cada dia.

export interface DiaCaixinha {
  dia: string;
  vendas: number;
  percentual: number;
  separar: number;
  retirado: number;
  falta: number;
}

export interface RetiradaCaixinha {
  id: number;
  created_at: string;
  valor: number;
  descricao: string;
  dias: number;
  desfeita: boolean;
}

export interface DadosCaixinha {
  hoje: string;
  percentual: number;
  saldo_caixa: number;
  pendente: number;
  guardado: number;
  dias: DiaCaixinha[];
  retiradas: RetiradaCaixinha[];
}

/** O banco pode devolver números como texto: converte tudo. */
export function lerCaixinha(d: DadosCaixinha): DadosCaixinha {
  return {
    hoje: d.hoje,
    percentual: Number(d.percentual) || 0,
    saldo_caixa: Number(d.saldo_caixa) || 0,
    pendente: Number(d.pendente) || 0,
    guardado: Number(d.guardado) || 0,
    dias: (d.dias ?? []).map((x) => ({
      dia: x.dia,
      vendas: Number(x.vendas) || 0,
      percentual: Number(x.percentual) || 0,
      separar: Number(x.separar) || 0,
      retirado: Number(x.retirado) || 0,
      falta: Number(x.falta) || 0,
    })),
    retiradas: (d.retiradas ?? []).map((r) => ({ ...r, valor: Number(r.valor) || 0, dias: Number(r.dias) || 0 })),
  };
}

export type SituacaoDia = "pendente" | "retirado" | "sem_venda";

export function situacaoDoDia(d: Pick<DiaCaixinha, "falta" | "retirado">): SituacaoDia {
  if (d.falta > 0) return "pendente";
  return d.retirado > 0 ? "retirado" : "sem_venda";
}

/** Dias anteriores a hoje que ainda não foram retirados. */
export function diasAcumulados(d: Pick<DadosCaixinha, "dias" | "hoje">): number {
  return d.dias.filter((x) => x.falta > 0 && x.dia < d.hoje).length;
}
