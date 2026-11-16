import { useMemo, useRef, useState } from "react";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { useSenha } from "@/modules/deu-sede/senha";
import type { ConfigCustos, InsumoCusto, LinhaReceita, ReceitaFormato } from "@/modules/braseiro/custos";

// Peças usadas pelas telas do Gerenciar do Braseiro (preparo, receitas, histórico).

export const campo =
  "h-11 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";
export const campoPequeno =
  "h-10 w-full rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-2 text-sm text-white tabular-nums placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";
export const botao = "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brs-vermelho)] px-5 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro,#9e1510)] disabled:opacity-50";
export const botaoContorno = "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[var(--brs-linha)] px-4 text-sm font-semibold text-white hover:border-[var(--brs-vermelho)] disabled:opacity-50";

export const real = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number.isFinite(v) ? v : 0);
export const numero = (v: number, casas = 2) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas }).format(Number.isFinite(v) ? v : 0);

/** Toda gravação confere a senha do ADM de novo (renova os 10 minutos). */
export function useGravar() {
  const { pedirSenha } = useSenha();
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ocupado = useRef(false);
  async function gravar(acao: () => Promise<unknown>, sucesso?: string) {
    if (ocupado.current) return false;
    if (!(await pedirSenha("braseiro"))) return false;
    ocupado.current = true;
    setEnviando(true);
    setErro(null);
    try {
      await acao();
      if (sucesso) {
        setAviso(sucesso);
        setTimeout(() => setAviso(null), 3500);
      }
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }
  return { gravar, erro, aviso, enviando, setErro };
}

const CONFIG_PADRAO: ConfigCustos = { extra_por_espeto: 0, carvao_por_dia: 0, margem_pct: 60 };

/** Insumos (com preço e perda), receitas e configuração dos custos. */
export function useDadosCustos() {
  const estoque = useConsulta<InsumoCusto[]>("braseiro_estoque");
  const receitas = useConsulta<(LinhaReceita & { insumo_nome: string; unidade: string })[]>("braseiro_receitas");
  const config = useConsulta<ConfigCustos & { sem_acesso?: boolean }>("braseiro_config_custos");
  const formatosQ = useConsulta<ReceitaFormato[]>("braseiro_formatos");
  const insumos = useMemo(
    () =>
      (estoque.dados ?? []).map((i) => ({
        ...i,
        perda_pct: Number(i.perda_pct ?? 0),
        saldo: Number(i.saldo ?? 0),
        minimo: Number(i.minimo ?? 0),
        custo_ultimo: i.custo_ultimo === null || i.custo_ultimo === undefined ? null : Number(i.custo_ultimo),
        custo_medio: i.custo_medio === null || i.custo_medio === undefined ? null : Number(i.custo_medio),
        custo_referencia: i.custo_referencia === null || i.custo_referencia === undefined ? null : Number(i.custo_referencia),
      })),
    [estoque.dados],
  );
  const linhas = useMemo(() => (receitas.dados ?? []).map((r) => ({ ...r, quantidade: Number(r.quantidade) })), [receitas.dados]);
  const cfg: ConfigCustos = useMemo(
    () =>
      config.dados && !config.dados.sem_acesso
        ? { extra_por_espeto: Number(config.dados.extra_por_espeto), carvao_por_dia: Number(config.dados.carvao_por_dia), margem_pct: Number(config.dados.margem_pct) }
        : CONFIG_PADRAO,
    [config.dados],
  );
  const formatos = useMemo(
    () => (formatosQ.dados ?? []).map((f) => ({ ...f, receita: f.receita.map((r) => ({ ...r, quantidade: Number(r.quantidade) })) })),
    [formatosQ.dados],
  );
  return {
    insumos,
    formatos,
    receitas: linhas,
    config: cfg,
    carregando: !estoque.dados || !receitas.dados || !config.dados,
    erro: estoque.erro || receitas.erro || config.erro || formatosQ.erro,
  };
}

export const ROTULO_TIPO: Record<string, string> = { carne: "Carne", ingrediente: "Ingrediente", descartavel: "Descartável" };
