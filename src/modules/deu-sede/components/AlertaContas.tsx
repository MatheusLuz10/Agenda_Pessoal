import { Link } from "react-router-dom";
import { AlertaEmergencia } from "@/modules/deu-sede/components/ui/aviso";
import { rota } from "@/modules/deu-sede/config/modules";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ContasPagarResumo } from "@/modules/deu-sede/data/tipos";
import { parcelasNoVencimento, situacaoVencimento } from "@/modules/deu-sede/domain/financeiro";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

/** Topo do app: conta vencida ou vencendo hoje. Fica até pagar. Só administrador vê. */
export function AlertaContas() {
  const { operador, autorizador } = useSenha();
  const ehAdmin = operador?.papel === "admin" || !!autorizador;
  const { dados } = useConsulta<ContasPagarResumo>("contas_pagar", ehAdmin ? { status: "abertas" } : null);
  const lista = parcelasNoVencimento(dados?.contas ?? []);
  if (!ehAdmin || !lista.length) return null;
  const vencidas = lista.some((p) => situacaoVencimento(p.vencimento).tom === "perigo");
  return (
    <AlertaEmergencia className="mb-4" titulo={vencidas ? "Conta vencida" : "Conta vence hoje"}>
      <ul className="flex flex-col gap-0.5">
        {lista.map((p) => (
          <li key={p.id}>
            <strong>{p.descricao}</strong>: {moeda(p.valor)} · {situacaoVencimento(p.vencimento).texto}
          </li>
        ))}
      </ul>
      <Link to={rota("contas")} className="mt-2 inline-block font-semibold underline">
        Abrir contas a pagar
      </Link>
    </AlertaEmergencia>
  );
}
