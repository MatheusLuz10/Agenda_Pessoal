import { useState } from "react";
import { C } from "@/pages/contato/cores";
import { guardarMaiorDeIdade } from "@/pages/contato/idade18";

export function PerguntaIdade({ aoConfirmar }: { aoConfirmar: () => void }) {
  const [menor, setMenor] = useState(false);
  function sim() {
    guardarMaiorDeIdade();
    aoConfirmar();
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center" style={{ background: "#121314", color: "#f2f2f2" }}>
      <img src="/logo-deu-sede.webp" alt="Deu Sede" className="h-36 w-auto max-w-[85%] object-contain" />
      {menor ? (
        <>
          <h1 className="text-2xl font-black">Este site é só para maiores de 18 anos</h1>
          <p className="max-w-xs text-[15px]" style={{ color: "#aeb2b7" }}>A venda de bebida alcoólica para menores de 18 anos é proibida.</p>
          <button type="button" onClick={() => setMenor(false)} className="text-[14px] font-bold underline" style={{ color: "#aeb2b7" }}>
            Toquei errado, voltar
          </button>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-black">Você tem mais de 18 anos?</h1>
          <div className="grid w-full max-w-xs grid-cols-2 gap-3">
            <button type="button" onClick={sim} className="h-14 rounded-full text-[17px] font-extrabold active:scale-95" style={{ background: C.amarelo, color: "#121314" }}>
              Sim
            </button>
            <button type="button" onClick={() => setMenor(true)} className="h-14 rounded-full text-[17px] font-extrabold ring-2 active:scale-95" style={{ color: "#f2f2f2", ["--tw-ring-color" as string]: "#3e4145" }}>
              Não
            </button>
          </div>
        </>
      )}
    </main>
  );
}
