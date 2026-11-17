import { Minus, Plus } from "lucide-react";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { arredondar, lerDecimal, paraCampo } from "@/modules/deu-sede/domain/formatos";

// Quantidade com − e + ao lado (o campo continua editável). "+" num produto
// não marcado já marca com 1; "−" até zero desmarca.
export function Contador({ nome, valor, aoMudar }: { nome: string; valor: string; aoMudar: (qtd: string | null) => void }) {
  const n = lerDecimal(valor);
  const atual = n === null || Number.isNaN(n) ? 0 : n;
  const botao =
    "flex size-10 shrink-0 items-center justify-center rounded-xl border border-linha bg-superficie text-verde hover:border-amarelo disabled:opacity-40";
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={botao}
        aria-label={`Diminuir ${nome}`}
        disabled={atual <= 0}
        onClick={() => {
          const novo = arredondar(atual - 1, 3);
          aoMudar(novo <= 0 ? null : paraCampo(novo));
        }}
      >
        <Minus className="size-4" />
      </button>
      <Input
        aria-label={`Quantidade de ${nome}`}
        inputMode="decimal"
        placeholder="0"
        className="h-10 w-12 min-w-0 px-1 text-center"
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
      />
      <button type="button" className={botao} aria-label={`Aumentar ${nome}`} onClick={() => aoMudar(paraCampo(arredondar(atual + 1, 3)))}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}
