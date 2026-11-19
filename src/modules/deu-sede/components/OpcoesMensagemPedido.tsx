import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import type { PreferenciaMensagem } from "@/modules/deu-sede/components/usarMensagemPedido";

// Escolher o que vai na mensagem do pedido: completa ou só a lista (com ou
// sem embalagem, valor do fornecedor e total).
export function OpcoesMensagemPedido({ pref, mudar }: { pref: PreferenciaMensagem; mudar: (c: Partial<PreferenciaMensagem>) => void }) {
  return (
    <div className="mb-3 flex flex-col gap-2">
      <Segmentado<PreferenciaMensagem["modo"]>
        rotulo="O que copiar"
        opcoes={[
          { valor: "completa", rotulo: "Mensagem completa" },
          { valor: "lista", rotulo: "Só a lista" },
        ]}
        valor={pref.modo}
        aoMudar={(modo) => mudar({ modo })}
      />
      {pref.modo === "lista" && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-verde" role="group" aria-label="O que vai na lista">
          <span className="text-texto-suave">Quantidade e nome sempre vão. Incluir:</span>
          {(
            [
              ["embalagem", "Embalagem"],
              ["valor", "Valor do fornecedor"],
              ["total", "Total"],
            ] as const
          ).map(([k, rotulo]) => (
            <label key={k} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-verde"
                checked={pref[k]}
                disabled={k === "total" && !pref.valor}
                onChange={(e) => mudar({ [k]: e.target.checked })}
              />
              {rotulo}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
