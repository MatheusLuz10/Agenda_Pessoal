import { useEffect, useReducer, useState } from "react";
import { Calculator } from "lucide-react";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { apertar, calcular, mostrarConta, mostrarResultado, TELA_VAZIA } from "@/modules/deu-sede/domain/calculadora";
import { cn } from "@/lib/utils";

// CALCULADORA DO PDV: ícone no topo do PDV que abre uma calculadora simples.
// Não mexe na venda nem no banco: é só para fazer contas.
// No celular: toca nos botões. No computador: dá para usar o teclado
// (números, + - * /, vírgula ou ponto, %, Enter ou =, Backspace, Delete limpa, Esc fecha).
// A conta continua lá se fechar e abrir de novo (até sair do PDV).

const TECLADO: { rotulo: string; tecla: string; tipo?: "op" | "acao" | "igual"; largo?: boolean }[] = [
  { rotulo: "C", tecla: "C", tipo: "acao" },
  { rotulo: "⌫", tecla: "⌫", tipo: "acao" },
  { rotulo: "%", tecla: "%", tipo: "acao" },
  { rotulo: "÷", tecla: "÷", tipo: "op" },
  { rotulo: "7", tecla: "7" },
  { rotulo: "8", tecla: "8" },
  { rotulo: "9", tecla: "9" },
  { rotulo: "×", tecla: "×", tipo: "op" },
  { rotulo: "4", tecla: "4" },
  { rotulo: "5", tecla: "5" },
  { rotulo: "6", tecla: "6" },
  { rotulo: "−", tecla: "−", tipo: "op" },
  { rotulo: "1", tecla: "1" },
  { rotulo: "2", tecla: "2" },
  { rotulo: "3", tecla: "3" },
  { rotulo: "+", tecla: "+", tipo: "op" },
  { rotulo: "0", tecla: "0", largo: true },
  { rotulo: ",", tecla: "," },
  { rotulo: "=", tecla: "=", tipo: "igual" },
];

/** Tecla do teclado do computador → tecla da calculadora. */
function doTeclado(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = e.key;
  if (/^\d$/.test(k)) return k;
  const mapa: Record<string, string> = {
    ",": ",",
    ".": ",",
    "+": "+",
    "-": "−",
    "*": "×",
    x: "×",
    X: "×",
    "/": "÷",
    "%": "%",
    Enter: "=",
    "=": "=",
    Backspace: "⌫",
    Delete: "C",
    c: "C",
    C: "C",
  };
  return mapa[k] ?? null;
}

export function CalculadoraPdv() {
  const [aberta, setAberta] = useState(false);
  // conta, conta já fechada com "=" (fica em cima, pequena) e erro de ÷ 0
  const [{ conta, anterior, erro }, tecla] = useReducer(apertar, TELA_VAZIA);

  // teclado do computador, só com a calculadora aberta (não chega no PDV por trás)
  useEffect(() => {
    if (!aberta) return;
    const aoTeclar = (e: KeyboardEvent) => {
      const t = doTeclado(e);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      tecla(t);
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [aberta]);

  const previa = anterior === null && conta ? calcular(conta) : null;
  const temOperador = /[+×÷]|.−/.test(conta);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        aria-label="Calculadora"
        title="Calculadora"
        className="flex size-10 items-center justify-center rounded-xl border border-linha bg-superficie text-verde hover:bg-offwhite"
      >
        <Calculator className="size-5" />
      </button>
      <Dialogo aberto={aberta} titulo="Calculadora" aoFechar={() => setAberta(false)}>
        <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
          <div className="rounded-xl bg-offwhite px-4 py-3 text-right" aria-live="polite">
            <p className="min-h-5 truncate text-sm text-texto-suave">
              {anterior !== null ? `${mostrarConta(anterior)} =` : temOperador && previa !== null ? `= ${mostrarResultado(previa)}` : "\u00a0"}
            </p>
            <p className={cn("truncate font-bold tabular-nums", erro ? "py-1.5 text-lg text-perigo" : "text-3xl text-verde")}>
              {erro ? "Não dá para dividir por 0" : anterior !== null ? mostrarResultado(calcular(conta) ?? 0) : conta ? mostrarConta(conta) : "0"}
            </p>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {TECLADO.map((b) => (
              <button
                key={b.rotulo}
                type="button"
                // o "=" recebe o foco ao abrir: Enter do teclado já cai nele
                data-principal={b.tipo === "igual" ? "" : undefined}
                onClick={() => tecla(b.tecla)}
                aria-label={b.tecla === "⌫" ? "Apagar" : b.tecla === "C" ? "Limpar" : b.rotulo}
                className={cn(
                  "h-14 rounded-xl text-xl font-semibold transition-colors select-none sm:h-12",
                  b.largo && "col-span-2",
                  b.tipo === "igual"
                    ? "bg-amarelo text-verde hover:bg-ouro"
                    : b.tipo === "op"
                      ? "bg-verde text-creme hover:bg-verde-700"
                      : b.tipo === "acao"
                        ? "border border-linha bg-offwhite text-verde hover:bg-superficie"
                        : "border border-linha bg-superficie text-verde hover:bg-offwhite",
                )}
              >
                {b.rotulo}
              </button>
            ))}
          </div>
        </div>
      </Dialogo>
    </>
  );
}
