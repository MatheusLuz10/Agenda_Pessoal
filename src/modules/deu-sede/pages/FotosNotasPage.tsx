import { useState } from "react";
import { Lock } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { AnexarFotoNota, ListaFotosNotas } from "@/modules/deu-sede/components/FotosNotas";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo } from "@/modules/deu-sede/components/ui/input";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataBR } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// FOTOS DAS NOTAS (0095): um lugar só para as fotos das notas e recibos
// de compra. Só administrador (os arquivos ficam com os Documentos).

interface EntradaResumo {
  id: string;
  numero_formatado: string;
  data_entrada: string;
  fornecedor_nome: string | null;
  observacoes: string | null;
}

export function FotosNotasPage() {
  const { operador, autorizador, pedirSenha } = useSenha();
  const admin = autorizador ?? (operador?.papel === "admin" ? operador : null);
  return (
    <>
      <PageHeader title="Fotos das notas" description="Tire foto da nota ou do recibo de compra e guarde aqui. Dá para ligar a foto à entrada no estoque." />
      {admin ? (
        <Fotos />
      ) : (
        <Card className="mx-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
          <Lock className="size-8 text-amarelo" />
          <p className="text-verde">As fotos das notas são só para administrador.</p>
          <Button onClick={() => void pedirSenha("configuracoes")}>Digitar a senha de administrador</Button>
        </Card>
      )}
    </>
  );
}

function Fotos() {
  const { dados: entradas } = useConsulta<EntradaResumo[]>("listar_entradas_nota", {});
  const [notaId, setNotaId] = useState("");
  const recentes = (entradas ?? []).slice(0, 40);
  const escolhida = recentes.find((n) => n.id === notaId);
  return (
    <div className="grid gap-4">
      <Card className="grid gap-3 p-4">
        <Campo rotulo="De qual entrada é essa nota? (opcional)">
          {(id) => (
            <select id={id} value={notaId} onChange={(e) => setNotaId(e.target.value)} className="h-11 rounded-xl border border-linha bg-superficie px-3 text-verde">
              <option value="">Sem entrada ligada</option>
              {recentes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.numero_formatado} · {dataBR(n.data_entrada)} · {n.fornecedor_nome ?? (n.observacoes ?? "sem fornecedor").slice(0, 40)}
                </option>
              ))}
            </select>
          )}
        </Campo>
        <AnexarFotoNota
          notaId={notaId || null}
          nome={escolhida ? `Nota ${escolhida.numero_formatado}${escolhida.fornecedor_nome ? ` · ${escolhida.fornecedor_nome}` : ""}` : undefined}
        />
      </Card>
      <section className="grid gap-2">
        <h2 className="font-semibold text-verde">Fotos guardadas</h2>
        <ListaFotosNotas />
      </section>
    </div>
  );
}
