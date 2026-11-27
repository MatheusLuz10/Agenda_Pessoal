import { useState } from "react";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { ListaCompras } from "@/modules/braseiro/ListaCompras";
import { LancarCompra } from "@/modules/braseiro/LancarCompra";
import { PreparoDoDia } from "@/modules/braseiro/PreparoDoDia";
import { ReceitasPrecos } from "@/modules/braseiro/ReceitasPrecos";
import { HistoricoPreparos } from "@/modules/braseiro/HistoricoPreparos";
import { BraseiroControle } from "@/modules/braseiro/BraseiroControle";
import { BraseiroVendas } from "@/modules/braseiro/BraseiroVendas";
import { BraseiroRelatorio } from "@/modules/braseiro/BraseiroRelatorio";
import { BraseiroEntregas } from "@/modules/braseiro/BraseiroEntregas";

// GERENCIAR do Braseiro (senha do ADM): preparo do dia, vendas, relatório,
// receitas e preços, histórico e controle (sem cardápio).

type Parte = "entregas" | "preparo" | "lancar" | "compras" | "vendas" | "relatorio" | "receitas" | "historico" | "controle";

const PARTES: [Parte, string][] = [
  ["entregas", "Entregas"],
  ["preparo", "Preparo do dia"],
  ["lancar", "Lançar compra"],
  ["compras", "Lista de compras"],
  ["vendas", "Vendas"],
  ["relatorio", "Relatório"],
  ["receitas", "Receitas e preços"],
  ["historico", "Histórico"],
  ["controle", "Controle"],
];

export function BraseiroGerenciar({ itens }: { itens: ItemCardapio[] }) {
  const [parte, setParte] = useState<Parte>("preparo");
  return (
    <section>
      <nav className="mb-4 flex gap-2 overflow-x-auto pb-1" aria-label="Partes do Gerenciar">
        {PARTES.map(([id, rotulo]) => (
          <button
            key={id}
            type="button"
            onClick={() => setParte(id)}
            aria-pressed={parte === id}
            className={`h-10 shrink-0 rounded-lg px-3 text-sm font-semibold ${parte === id ? "bg-[var(--brs-brasa)] text-black" : "border border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"}`}
          >
            {rotulo}
          </button>
        ))}
      </nav>
      {parte === "entregas" && <BraseiroEntregas />}
      {parte === "preparo" && <PreparoDoDia itens={itens} aoIrParaReceitas={() => setParte("receitas")} />}
      {parte === "lancar" && <LancarCompra />}
      {parte === "compras" && <ListaCompras />}
      {parte === "vendas" && <BraseiroVendas />}
      {parte === "relatorio" && <BraseiroRelatorio />}
      {parte === "receitas" && <ReceitasPrecos itens={itens} />}
      {parte === "historico" && <HistoricoPreparos />}
      {parte === "controle" && <BraseiroControle />}
    </section>
  );
}
