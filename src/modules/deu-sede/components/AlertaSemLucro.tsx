import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertaEmergencia } from "@/modules/deu-sede/components/ui/aviso";
import { rota } from "@/modules/deu-sede/config/modules";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ItemSemLucro } from "@/modules/deu-sede/domain/lucroMinimo";
import { moeda } from "@/modules/deu-sede/domain/formatos";

const TIPO: Record<ItemSemLucro["tipo"], string> = { produto: "", combo: "Combo ", promocao: "Promoção " };
const MOSTRAR = 5;

/**
 * Alerta de emergência no topo do app: produto, combo ou promoção ATIVO com
 * preço que não cobre o custo do cadastro (0098). O caixa já não deixa vender
 * esses itens; aqui o ADM vê o que corrigir. Atendente não vê (lista vazia).
 * Sem a migração 0098, ou sem internet, não mostra nada.
 */
export function AlertaSemLucro() {
  const { dados } = useConsulta<ItemSemLucro[]>("itens_sem_lucro");
  const [todos, setTodos] = useState(false);
  if (!Array.isArray(dados) || dados.length === 0) return null;
  const lista = todos ? dados : dados.slice(0, MOSTRAR);
  return (
    <AlertaEmergencia
      className="mb-4"
      titulo={dados.length === 1 ? "Alerta de emergência: 1 item sem lucro" : `Alerta de emergência: ${dados.length} itens sem lucro`}
    >
      <p>O preço não cobre o custo. O caixa e o site não vendem esses itens até você corrigir o preço (ou o custo, se estiver errado).</p>
      <ul className="mt-2 flex flex-col gap-0.5">
        {lista.map((i) => (
          <li key={`${i.tipo}-${i.id}-${i.nome}`}>
            <strong>
              {TIPO[i.tipo]}
              {i.nome}
            </strong>
            : vende a {moeda(i.preco)}, custa {moeda(i.custo)}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {dados.length > MOSTRAR && (
          <button type="button" className="font-semibold underline" onClick={() => setTodos((v) => !v)}>
            {todos ? "Mostrar menos" : `Ver todos (${dados.length})`}
          </button>
        )}
        <Link to={rota("produtos")} className="font-semibold underline">
          Abrir produtos
        </Link>
      </div>
    </AlertaEmergencia>
  );
}
