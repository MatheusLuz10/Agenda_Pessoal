import { useState } from "react";
import { Link } from "react-router-dom";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { rota } from "@/modules/deu-sede/config/modules";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { alertasDeCombo, MARGEM_MINIMA_COMBO, type ComboParaAlerta } from "@/modules/deu-sede/domain/lucroCombo";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

const MOSTRAR = 5;
const pct = (m: number) => `${Math.round(m * 100)}%`;

/**
 * Topo do app: combo ativo sem lucro, com lucro baixo (abaixo de 15% do preço)
 * ou com produto sem custo no cadastro. Só administrador vê. Usa a mesma
 * lista da tela de combos (listar_combos), sem mudar nada no banco.
 */
export function AlertaLucroCombo() {
  const { operador, autorizador } = useSenha();
  const ehAdmin = operador?.papel === "admin" || !!autorizador;
  const { dados } = useConsulta<ComboParaAlerta[]>("listar_combos", ehAdmin ? {} : null);
  const [todos, setTodos] = useState(false);
  const lista = ehAdmin && Array.isArray(dados) ? alertasDeCombo(dados) : [];
  if (!lista.length) return null;
  const grave = lista.some((a) => a.motivo !== "lucro_baixo");
  const visiveis = todos ? lista : lista.slice(0, MOSTRAR);
  return (
    <Aviso tom={grave ? "erro" : "atencao"} className="mb-4">
      <div className="min-w-0">
        <p className="font-bold">
          {lista.length === 1 ? "Alerta de combo: 1 combo precisa de atenção" : `Alerta de combo: ${lista.length} combos precisam de atenção`}
        </p>
        <ul className="mt-1 flex flex-col gap-0.5">
          {visiveis.map((a) => (
            <li key={a.id}>
              <strong>{a.nome}</strong>:{" "}
              {a.motivo === "sem_custo"
                ? `sem custo no cadastro (${a.semCusto.join(", ") || "algum produto"}); o lucro não dá para conferir`
                : a.motivo === "sem_lucro"
                  ? `dá prejuízo: vende a ${moeda(a.preco)} e custa ${moeda(a.custo)}`
                  : `lucro baixo: ${moeda(a.lucro)} por combo (${pct(a.margem)}). Vende a ${moeda(a.preco)}, custa ${moeda(a.custo)}`}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs">Lucro baixo = menos de {pct(MARGEM_MINIMA_COMBO)} do preço do combo.</p>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {lista.length > MOSTRAR && (
            <button type="button" className="font-semibold underline" onClick={() => setTodos((v) => !v)}>
              {todos ? "Mostrar menos" : `Ver todos (${lista.length})`}
            </button>
          )}
          <Link to={rota("produtos")} className="font-semibold underline">
            Abrir combos
          </Link>
        </div>
      </div>
    </Aviso>
  );
}
