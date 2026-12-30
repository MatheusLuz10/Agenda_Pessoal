import { useEffect, useRef, useState } from "react";
import { LoaderCircle, X } from "lucide-react";
import { C } from "@/pages/contato/cores";
import { enviarAvaliacao, marcarPesquisa, pesquisaJaFeita } from "@/pages/contato/avaliacao";

// Pesquisa de satisfação (0126): o cliente toca de 1 a 5 estrelas e envia.
// Aparece uma vez só por aparelho: na tela de "Pedido enviado" e, no
// computador, quando o mouse vai para fechar a aba.

function Estrela({ cheia }: { cheia: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-9" fill={cheia ? C.ouro : "none"} stroke={cheia ? C.dourado : C.suave} strokeWidth={1.6} strokeLinejoin="round">
      <path d="M12 2.8l2.84 5.76 6.36.92-4.6 4.48 1.09 6.33L12 17.3l-5.69 2.99 1.09-6.33-4.6-4.48 6.36-.92z" />
    </svg>
  );
}

export function PesquisaSatisfacao({ aoTerminar }: { aoTerminar?: () => void }) {
  const [estrelas, setEstrelas] = useState(0);
  const [situacao, setSituacao] = useState<"escolhendo" | "enviando" | "obrigado">("escolhendo");
  const [erro, setErro] = useState<string | null>(null);
  // apareceu uma vez: não volta a aparecer neste aparelho
  useEffect(() => marcarPesquisa("mostrada"), []);

  async function enviar() {
    if (!estrelas) return setErro("Toque nas estrelas para dar a sua nota.");
    setErro(null);
    setSituacao("enviando");
    try {
      await enviarAvaliacao(estrelas);
      marcarPesquisa("respondida");
      setSituacao("obrigado");
      if (aoTerminar) window.setTimeout(aoTerminar, 1800);
    } catch (e) {
      const m = (e as Error).message;
      setErro(/fetch|network|load failed/i.test(m) ? "Sem internet agora. Tente de novo." : "Não deu para enviar. Tente de novo.");
      setSituacao("escolhendo");
    }
  }

  function agoraNao() {
    marcarPesquisa("dispensada");
    aoTerminar?.();
  }

  if (situacao === "obrigado") {
    return (
      <div className="grid w-full gap-1 rounded-2xl p-4 text-center ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: C.ouro }} role="status">
        <p className="text-lg font-black">Obrigado pelo feedback!</p>
      </div>
    );
  }

  return (
    <div className="grid w-full gap-3 rounded-2xl p-4 text-center ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: C.ouro }}>
      <p className="text-[15px] font-bold">Como foi a sua experiência com a gente?</p>
      <div role="radiogroup" aria-label="Sua nota de 1 a 5 estrelas" className="flex justify-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={estrelas === n}
            aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
            onClick={() => setEstrelas(n)}
            className="rounded-full p-0.5"
          >
            <Estrela cheia={n <= estrelas} />
          </button>
        ))}
      </div>
      {erro && (
        <p className="text-sm font-semibold" style={{ color: C.erro }}>
          {erro}
        </p>
      )}
      <div className="flex justify-center gap-2">
        <button type="button" onClick={agoraNao} className="rounded-full px-4 py-2.5 text-sm font-semibold" style={{ color: C.suave }}>
          Agora não
        </button>
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={situacao === "enviando"}
          className="flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-black disabled:opacity-60"
          style={{ background: C.escuro, color: C.creme }}
        >
          {situacao === "enviando" && <LoaderCircle className="size-4 animate-spin" />} Enviar
        </button>
      </div>
    </div>
  );
}

/** A mesma pesquisa numa janela, para quem vai fechar o site. */
export function JanelaPesquisa({ aoFechar }: { aoFechar: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Pesquisa de satisfação" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.55)" }}>
      <div className="relative w-full max-w-sm rounded-3xl p-4 pt-10" style={{ background: C.papel, color: C.tinta }}>
        <button
          type="button"
          aria-label="Fechar"
          onClick={() => {
            marcarPesquisa("dispensada");
            aoFechar();
          }}
          className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full"
          style={{ color: C.suave }}
        >
          <X className="size-5" />
        </button>
        <PesquisaSatisfacao aoTerminar={aoFechar} />
      </div>
    </div>
  );
}

/** Na tela de "Pedido enviado": aparece se este aparelho ainda não viu a pesquisa. */
export function PesquisaNoFim() {
  const [ver, setVer] = useState(() => !pesquisaJaFeita());
  if (!ver) return null;
  return <PesquisaSatisfacao aoTerminar={() => setVer(false)} />;
}

/**
 * Computador: quando o mouse sai pelo topo da janela (indo fechar a aba),
 * depois de 40 s no site, abre a pesquisa. Uma vez só por aparelho; não abre
 * com a tela do pedido aberta (lá ela já aparece no fim).
 */
export function PesquisaAoSair({ desligada }: { desligada: boolean }) {
  const [aberta, setAberta] = useState(false);
  const desligadaRef = useRef(desligada);
  useEffect(() => {
    desligadaRef.current = desligada;
  }, [desligada]);
  useEffect(() => {
    if (pesquisaJaFeita()) return;
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    const desde = Date.now();
    const sair = (e: MouseEvent) => {
      if (e.relatedTarget || e.clientY > 0) return;
      if (Date.now() - desde < 40000 || desligadaRef.current || pesquisaJaFeita()) return;
      document.removeEventListener("mouseout", sair);
      setAberta(true);
    };
    document.addEventListener("mouseout", sair);
    return () => document.removeEventListener("mouseout", sair);
  }, []);
  if (!aberta) return null;
  return <JanelaPesquisa aoFechar={() => setAberta(false)} />;
}
