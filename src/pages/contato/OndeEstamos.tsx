import { Clock, MapPin } from "lucide-react";
import { linkMapa, type InfoSite } from "@/modules/deu-sede/domain/site";
import { TEXTO_HORARIO_LOJA } from "@/modules/deu-sede/domain/horarioPedidos";

// "ONDE ESTAMOS!" (pedido do dono em 29/12): foto da loja, endereço, horário e
// o botão que abre o mapa. A foto entra em public/ e o caminho dela aqui;
// enquanto não tem foto, o cartão aparece sem ela.
const FOTO_LOJA: string | null = null;

export function OndeEstamos({ info }: { info: InfoSite }) {
  const mapa = linkMapa(info);
  if (!mapa) return null;
  return (
    <section aria-labelledby="onde-estamos" className="overflow-hidden rounded-2xl ring-1" style={{ background: "#2d2f32", ["--tw-ring-color" as string]: "#3e4145" }}>
      {FOTO_LOJA && <img src={FOTO_LOJA} alt="Frente da loja Deu Sede" loading="lazy" className="aspect-video w-full object-cover" />}
      <div className="flex flex-col gap-3 p-4">
        <h2 id="onde-estamos" className="sr-only">Onde estamos</h2>
        {info.endereco && (
          <p className="flex items-start gap-2 text-[15px] leading-snug font-semibold" style={{ color: "#f2f2f2" }}>
            <MapPin className="mt-0.5 size-5 shrink-0" style={{ color: "#f0b43c" }} aria-hidden /> {info.endereco}
          </p>
        )}
        <p className="flex items-start gap-2 text-[13.5px] leading-snug" style={{ color: "#aeb2b7" }}>
          <Clock className="mt-0.5 size-5 shrink-0" style={{ color: "#f0b43c" }} aria-hidden />
          <span>
            {TEXTO_HORARIO_LOJA.map((t) => (
              <span key={t} className="block">{t}</span>
            ))}
          </span>
        </p>
        <a href={mapa} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold active:scale-[0.98]" style={{ background: "#ffd23f", color: "#121314" }}>
          <MapPin className="size-5" /> Onde estamos!
        </a>
      </div>
    </section>
  );
}
