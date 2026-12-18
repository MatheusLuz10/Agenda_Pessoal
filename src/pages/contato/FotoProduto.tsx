import { useEffect, useRef, useState } from "react";
import { fotoPadronizada } from "@/modules/deu-sede/data/siteFotos";

// Foto do produto no cartão do site (18/12: "padronize o tamanho da foto").
// Quando o cartão chega perto da tela, a foto é ajustada para o tamanho
// padrão (produto do mesmo tamanho em todo cartão). Se não der para ajustar,
// mostra a foto como ela está, para o cliente nunca ficar sem foto.

type Estado = { tipo: "esperando" } | { tipo: "pronta"; url: string } | { tipo: "original" };

export function FotoProduto({ src, alt }: { src: string; alt: string }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const [estado, setEstado] = useState<Estado>({ tipo: "esperando" });

  // só prepara a foto quando o cartão está perto de aparecer (como o lazy do <img>)
  useEffect(() => {
    const el = caixa.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setPerto(true);
      return;
    }
    const obs = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setPerto(true);
          obs.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!perto) return;
    let vivo = true;
    let criada = "";
    fotoPadronizada(src)
      .then((url) => {
        if (vivo) {
          criada = url;
          setEstado({ tipo: "pronta", url });
        } else URL.revokeObjectURL(url);
      })
      .catch(() => {
        if (vivo) setEstado({ tipo: "original" });
      });
    return () => {
      vivo = false;
      if (criada) URL.revokeObjectURL(criada);
    };
  }, [src, perto]);

  return (
    <div ref={caixa} className="size-full">
      {estado.tipo === "pronta" ? (
        <img src={estado.url} alt={alt} className="size-full object-contain" />
      ) : estado.tipo === "original" ? (
        <img src={src} alt={alt} decoding="async" className="size-full object-contain p-2.5" />
      ) : (
        <span role="img" aria-label={alt} className="block size-full animate-pulse bg-neutral-100" />
      )}
    </div>
  );
}
