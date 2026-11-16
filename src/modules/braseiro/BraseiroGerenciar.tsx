import { useState } from "react";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { PreparoDoDia } from "@/modules/braseiro/PreparoDoDia";
import { ReceitasPrecos } from "@/modules/braseiro/ReceitasPrecos";
import { HistoricoPreparos } from "@/modules/braseiro/HistoricoPreparos";
import { GerenciarCardapio } from "@/modules/braseiro/GerenciarCardapio";
import { BraseiroControle } from "@/modules/braseiro/BraseiroControle";
import { BraseiroVendas } from "@/modules/braseiro/BraseiroVendas";
import { BraseiroRelatorio } from "@/modules/braseiro/BraseiroRelatorio";

// GERENCIAR do Braseiro (senha do ADM): preparo do dia, vendas, relatório,
// receitas e preços, histórico, cardápio e controle, tudo junto.

type Parte = "preparo" | "vendas" | "relatorio" | "receitas" | "historico" | "cardapio" | "controle";

const PARTES: [Parte, string][] = [
  ["preparo", "Preparo do dia"],
  ["vendas", "Vendas"],
  ["relatorio", "Relatório"],
  ["receitas", "Receitas e preços"],
  ["historico", "Histórico"],
  ["cardapio", "Cardápio"],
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
      {parte === "preparo" && <PreparoDoDia itens={itens} aoIrParaReceitas={() => setParte("receitas")} />}
      {parte === "vendas" && <BraseiroVendas />}
      {parte === "relatorio" && <BraseiroRelatorio />}
      {parte === "receitas" && <ReceitasPrecos itens={itens} />}
      {parte === "historico" && <HistoricoPreparos />}
      {parte === "cardapio" && <GerenciarCardapio itens={itens} />}
      {parte === "controle" && <BraseiroControle />}
    </section>
  );
}
