import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, ShoppingCart, TrendingUp } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { rota } from "@/modules/deu-sede/config/modules";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ItemEstoque, MovimentoEstoque } from "@/modules/deu-sede/data/tipos";
import { contemBusca, dataBR, descreverEmbalagem, descreverQuantidade, numero } from "@/modules/deu-sede/domain/formatos";
import { calcularRisco, DIAS_RECENTES, hojeBrasilia, LIMITES, NIVEL_ROTULO, somarDias, type LinhaRisco, type NivelRisco } from "@/modules/deu-sede/domain/risco";
import { cn } from "@/lib/utils";

// SISTEMA DE RISCO: produtos que vendem rápido e estão com pouco estoque.
// Só lê o estoque e as vendas do PDV que já existem; não grava nada.

type Periodo = "7" | "15" | "30";
type FiltroNivel = "todos" | NivelRisco;

const COR: Record<NivelRisco, { borda: string; fundo: string; badge: "perigo" | "marrom" | "amarelo" }> = {
  critico: { borda: "border-perigo/40", fundo: "bg-perigo/5", badge: "perigo" },
  alto: { borda: "border-marrom/40", fundo: "bg-marrom/5", badge: "marrom" },
  atencao: { borda: "border-amarelo/60", fundo: "bg-amarelo/10", badge: "amarelo" },
};

export function RiscoPage() {
  const [periodo, setPeriodo] = useState<Periodo>("7");
  const [filtro, setFiltro] = useState<FiltroNivel>("todos");
  const [busca, setBusca] = useState("");
  const hoje = hojeBrasilia();
  const dias = Number(periodo);
  const estoque = useConsulta<ItemEstoque[]>("estoque");
  const movimentos = useConsulta<MovimentoEstoque[]>("movimentos_estoque", { de: somarDias(hoje, -(dias - 1)), limite: 50000 });

  const linhas = useMemo(
    () => (estoque.dados && movimentos.dados ? calcularRisco(estoque.dados, movimentos.dados, { dias, hoje }) : null),
    [estoque.dados, movimentos.dados, dias, hoje],
  );
  const conta = (n: NivelRisco) => (linhas ?? []).filter((l) => l.nivel === n).length;
  const visiveis = (linhas ?? []).filter(
    (l) => (filtro === "todos" || l.nivel === filtro) && contemBusca(busca, l.item.produto_nome, l.item.codigo),
  );

  const erro = estoque.erro ?? movimentos.erro;
  return (
    <>
      <PageHeader
        title="Sistema de risco"
        description="Produtos que estão vendendo e podem acabar logo. A conta usa as vendas do PDV e o saldo do estoque."
        actions={
          <LinkBotao to={rota("pedidos", "montar")}>
            <ShoppingCart className="size-4" /> Montar pedido
          </LinkBotao>
        }
      />
      <div className="sticky top-0 z-20 -mx-4 mb-4 flex flex-col gap-3 bg-fundo px-4 py-2 sm:-mx-6 sm:flex-row sm:items-center sm:px-6 lg:-mx-8 lg:px-8">
        <Segmentado<Periodo>
          rotulo="Período das vendas"
          valor={periodo}
          aoMudar={setPeriodo}
          opcoes={[
            { valor: "7", rotulo: "Últimos 7 dias" },
            { valor: "15", rotulo: "15 dias" },
            { valor: "30", rotulo: "30 dias" },
          ]}
        />
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar produto ou código" className="sm:flex-1" />
      </div>

      {erro ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : !linhas ? (
        <Carregando texto="Calculando o risco…" />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {(["critico", "alto", "atencao"] as NivelRisco[]).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setFiltro(filtro === n ? "todos" : n)}
                aria-pressed={filtro === n}
                className={cn(
                  "min-w-0 rounded-xl border px-3 py-3 text-left transition-colors sm:px-4",
                  COR[n].borda,
                  filtro === n ? COR[n].fundo + " ring-2 ring-verde/30" : "bg-superficie",
                )}
              >
                <span className="block text-xs font-medium tracking-wide text-texto-suave uppercase">{NIVEL_ROTULO[n]}</span>
                <span className="mt-1 block text-2xl font-bold text-verde tabular-nums">{conta(n)}</span>
                <span className="block text-xs text-texto-suave">
                  {n === "critico" ? `acaba em menos de ${LIMITES.critico} dias` : n === "alto" ? `menos de ${LIMITES.alto} dias` : `menos de ${LIMITES.atencao} dias`}
                </span>
              </button>
            ))}
          </div>

          {linhas.length === 0 ? (
            <Vazio icone={ShieldCheck} titulo="Nenhum produto em risco">
              Nos últimos {dias} dias, nenhum produto vendido está perto de acabar.
            </Vazio>
          ) : visiveis.length === 0 ? (
            <Aviso>Nenhum produto com esse filtro.</Aviso>
          ) : (
            <ul className="flex flex-col gap-2">
              {visiveis.map((l) => (
                <ItemRisco key={l.item.produto_id} l={l} dias={dias} />
              ))}
            </ul>
          )}

          <p className="text-xs text-texto-suave">
            Como é calculado: vendas do PDV no período (vendas canceladas não contam) divididas pelos dias, ou o ritmo dos
            últimos {DIAS_RECENTES} dias, se for maior. O estoque atual dividido por esse ritmo dá quantos dias ainda faltam. A
            compra sugerida cobre {LIMITES.atencao} dias de vendas.
          </p>
        </div>
      )}
    </>
  );
}

function ItemRisco({ l, dias }: { l: LinhaRisco; dias: number }) {
  const { item } = l;
  const qtd = (un: number) => descreverQuantidade(un, item.unidades_por_embalagem, item.tipo_embalagem);
  return (
    <li className={cn("rounded-xl border p-3 sm:p-4", COR[l.nivel].borda, COR[l.nivel].fundo)}>
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
        <Link to={rota("produtos", item.produto_id)} className="min-w-0 font-semibold break-words text-verde underline-offset-2 hover:underline sm:flex-1">
          {item.produto_nome}
        </Link>
        <div className="flex flex-wrap gap-1.5 sm:shrink-0">
          {l.acelerou && (
            <Badge tone="marrom" className="gap-1">
              <TrendingUp className="size-3.5" /> vendendo mais rápido
            </Badge>
          )}
          <Badge tone={COR[l.nivel].badge}>{NIVEL_ROTULO[l.nivel]}</Badge>
        </div>
      </div>
      <p className="mt-1 text-sm text-texto">{l.motivo}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-texto-suave">Estoque agora</dt>
          <dd className="font-semibold text-verde">{qtd(l.saldo)}</dd>
        </div>
        <div>
          <dt className="text-xs text-texto-suave">Vende por dia</dt>
          <dd className="font-semibold text-verde">~{numero(l.porDia, 1)} un</dd>
        </div>
        <div>
          <dt className="text-xs text-texto-suave">Deve acabar</dt>
          <dd className="font-semibold text-verde">{l.acabaEm ? dataBR(l.acabaEm) : "já acabou"}</dd>
        </div>
        <div>
          <dt className="text-xs text-texto-suave">Vendido</dt>
          <dd className="text-texto">
            {qtd(l.vendidoPeriodo)} em {dias} dias
            {l.vendidoRecente > 0 && dias > DIAS_RECENTES && (
              <span className="block text-xs text-texto-suave">
                {qtd(l.vendidoRecente)} nos últimos {DIAS_RECENTES}
              </span>
            )}
          </dd>
        </div>
      </dl>
      {l.comprarEmbalagens > 0 && (
        <p className="mt-2 text-sm text-texto">
          <strong className="text-verde">Comprar cerca de {l.comprarEmbalagens}</strong>{" "}
          {item.unidades_por_embalagem > 1 && item.tipo_embalagem !== "unidade"
            ? `× ${descreverEmbalagem(item.tipo_embalagem, item.unidades_por_embalagem).toLowerCase()} (${l.comprarUnidades} un)`
            : "un"}{" "}
          para {LIMITES.atencao} dias de vendas.
        </p>
      )}
    </li>
  );
}
