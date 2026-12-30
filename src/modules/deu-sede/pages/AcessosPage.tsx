import { useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Secao } from "@/modules/deu-sede/components/ui/secao";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataHoraBR, formatarTelefone } from "@/modules/deu-sede/domain/formatos";
import { Destrancar } from "@/modules/deu-sede/pages/ContasPessoaisPage";
import { useSenha } from "@/modules/deu-sede/senha";

// ACESSOS E CLIENTES (migração 0124): aba só do Matheus Luz.
// Quem acessou o site, os clientes que já pediram pelo site, os horários com
// mais visitas e a pesquisa de satisfação. O banco só entrega com o login do
// dono e a senha do Matheus (o mesmo cadeado das Contas pessoais); nada daqui
// fica guardado no aparelho e a senha some depois de 10 min sem uso.

interface Dados {
  ok: boolean;
  erro?: string;
  dias: number;
  visitas: number;
  visitantes: number;
  quem: { visitante: string; vezes: number; ultima: string; nome: string | null; telefone: string | null }[];
  por_hora: { hora: number; visitas: number }[];
  por_dia_semana: { dia: number; visitas: number }[];
  clientes: {
    nome: string;
    telefone: string;
    bairro: string | null;
    idade: number | null;
    cadastrado_em: string | null;
    pedidos: number;
    ultimo_pedido: string | null;
  }[];
  avaliacoes: {
    total: number;
    media: number | null;
    por_estrela: { estrelas: number; vezes: number }[];
    ultimas: { estrelas: number; em: string; nome: string | null }[];
  };
  equipe: { quem: string; em: string }[];
}

type Periodo = "7" | "30" | "90";
const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const INATIVIDADE_MS = 10 * 60 * 1000;
const estrelasTexto = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function AcessosPage() {
  const { operador, autorizador } = useSenha();
  const ehMatheus = operador?.nome === "Matheus Luz" || autorizador?.nome === "Matheus Luz";
  const [pin, setPin] = useState<string | null>(null);
  const ultimoUso = useRef(0);

  // tranca sozinha depois de 10 minutos sem uso
  useEffect(() => {
    if (!pin) return;
    ultimoUso.current = Date.now();
    const toque = () => (ultimoUso.current = Date.now());
    window.addEventListener("pointerdown", toque);
    window.addEventListener("keydown", toque);
    const t = setInterval(() => Date.now() - ultimoUso.current > INATIVIDADE_MS && setPin(null), 15000);
    return () => {
      window.removeEventListener("pointerdown", toque);
      window.removeEventListener("keydown", toque);
      clearInterval(t);
    };
  }, [pin]);

  return (
    <>
      <PageHeader
        title="Acessos e clientes"
        description="Quem entra no site, os clientes, os horários com mais visitas e a pesquisa de satisfação. Só abre com a senha do Matheus Luz."
        actions={
          pin ? (
            <Button variant="contorno" onClick={() => setPin(null)}>
              <Lock className="size-4" /> Trancar
            </Button>
          ) : undefined
        }
      />
      {!ehMatheus ? (
        <Aviso tom="atencao">Esta aba é só do Matheus Luz. Entre com a senha dele.</Aviso>
      ) : !pin ? (
        <Destrancar aoAbrir={setPin} funcao="acessos_painel" />
      ) : (
        <Painel pin={pin} aoNegado={() => setPin(null)} />
      )}
    </>
  );
}

function Painel({ pin, aoNegado }: { pin: string; aoNegado: () => void }) {
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const { dados, erro } = useConsulta<Dados>("acessos_painel", { pin, dias: Number(periodo) });

  useEffect(() => {
    if (dados && !dados.ok) aoNegado();
  }, [dados, aoNegado]);

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados || !dados.ok) return <Carregando />;

  const maxHora = Math.max(1, ...dados.por_hora.map((h) => h.visitas));
  const horas = Array.from({ length: 24 }, (_, h) => ({ hora: h, visitas: dados.por_hora.find((x) => x.hora === h)?.visitas ?? 0 }));
  const pico = [...dados.por_hora].sort((a, b) => b.visitas - a.visitas).slice(0, 3);
  const maxDia = Math.max(1, ...dados.por_dia_semana.map((d) => d.visitas));
  const av = dados.avaliacoes;
  const maxEstrela = Math.max(1, ...av.por_estrela.map((e) => e.vezes));

  return (
    <div className="grid gap-4">
      <Segmentado
        rotulo="Período"
        valor={periodo}
        aoMudar={setPeriodo}
        opcoes={[
          { valor: "7", rotulo: "7 dias" },
          { valor: "30", rotulo: "30 dias" },
          { valor: "90", rotulo: "90 dias" },
        ]}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Numero rotulo="Visitas no site" valor={String(dados.visitas)} />
        <Numero rotulo="Aparelhos diferentes" valor={String(dados.visitantes)} />
        <Numero rotulo="Nota média" valor={av.media !== null ? `${String(av.media).replace(".", ",")} de 5 (${av.total})` : "Sem notas"} />
      </div>

      <Secao
        titulo="Horários com mais visitas"
        descricao={pico.length ? `Mais movimento: ${pico.map((p) => `${p.hora}h`).join(", ")} (hora de Belém).` : "Ainda não tem visita no período."}
      >
        <div className="flex h-32 items-end gap-0.5" aria-hidden>
          {horas.map((h) => (
            <div key={h.hora} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${h.hora}h: ${h.visitas}`}>
              <div className="w-full rounded-t bg-amarelo" style={{ height: `${(h.visitas / maxHora) * 100}%`, minHeight: h.visitas ? 3 : 0 }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-texto-suave" aria-hidden>
          <span>0h</span>
          <span>6h</span>
          <span>12h</span>
          <span>18h</span>
          <span>23h</span>
        </div>
        <ul className="sr-only">
          {horas.filter((h) => h.visitas).map((h) => (
            <li key={h.hora}>
              {h.hora}h: {h.visitas} visitas
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-1.5">
          {DIAS_SEMANA.map((nome, i) => {
            const v = dados.por_dia_semana.find((d) => d.dia === i)?.visitas ?? 0;
            return (
              <div key={nome} className="flex items-center gap-2 text-sm">
                <span className="w-16 shrink-0 text-texto-suave">{nome}</span>
                <span className="h-3 flex-1 rounded bg-offwhite">
                  <span className="block h-3 rounded bg-verde" style={{ width: `${(v / maxDia) * 100}%` }} />
                </span>
                <span className="w-8 text-right tabular-nums">{v}</span>
              </div>
            );
          })}
        </div>
      </Secao>

      <Secao titulo="Pesquisa de satisfação" descricao={`${av.total} ${av.total === 1 ? "resposta" : "respostas"} no período. Cada aparelho responde uma vez só.`}>
        {av.total === 0 ? (
          <p className="text-sm text-texto-suave">Nenhuma nota ainda.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              {[5, 4, 3, 2, 1].map((n) => {
                const v = av.por_estrela.find((e) => e.estrelas === n)?.vezes ?? 0;
                return (
                  <div key={n} className="flex items-center gap-2 text-sm">
                    <span className="w-24 shrink-0 text-amarelo" aria-label={`${n} estrelas`}>
                      {estrelasTexto(n)}
                    </span>
                    <span className="h-3 flex-1 rounded bg-offwhite">
                      <span className="block h-3 rounded bg-amarelo" style={{ width: `${(v / maxEstrela) * 100}%` }} />
                    </span>
                    <span className="w-8 text-right tabular-nums">{v}</span>
                  </div>
                );
              })}
            </div>
            <ul className="grid gap-1.5">
              {av.ultimas.slice(0, 10).map((u, i) => (
                <li key={`${u.em}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border border-linha px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">{u.nome ?? "Cliente sem pedido"}</span>
                  <span className="shrink-0 text-texto-suave">
                    <span className="text-amarelo" aria-label={`${u.estrelas} estrelas`}>
                      {estrelasTexto(u.estrelas)}
                    </span>{" "}
                    · {dataHoraBR(u.em)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Secao>

      <Secao titulo="Quem acessou o site" descricao="Cada linha é um aparelho. O nome aparece quando a pessoa já fez pedido pelo site.">
        {dados.quem.length === 0 ? (
          <p className="text-sm text-texto-suave">Nenhuma visita no período.</p>
        ) : (
          <ul className="grid gap-1.5">
            {dados.quem.map((q) => (
              <li key={q.visitante} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-linha px-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium">
                  {q.nome ?? `Visitante ${q.visitante}`}
                  {q.telefone && <span className="font-normal text-texto-suave"> · {formatarTelefone(q.telefone)}</span>}
                </span>
                <span className="shrink-0 text-texto-suave">
                  {q.vezes} {q.vezes === 1 ? "visita" : "visitas"} · última {dataHoraBR(q.ultima)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <Secao titulo="Clientes cadastrados" descricao={`${dados.clientes.length} no total: quem se cadastrou na tela inicial e quem já pediu pelo site, juntos pelo WhatsApp.`}>
        {dados.clientes.length === 0 ? (
          <p className="text-sm text-texto-suave">Nenhum cliente ainda.</p>
        ) : (
          <ul className="grid gap-1.5">
            {dados.clientes.map((c) => (
              <li key={c.telefone} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-linha px-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium">
                  {c.nome}
                  <span className="font-normal text-texto-suave">
                    {" "}
                    · {formatarTelefone(c.telefone)}
                    {c.bairro && ` · ${c.bairro}`}
                    {c.idade !== null && ` · ${c.idade} anos`}
                  </span>
                </span>
                <span className="shrink-0 text-texto-suave">
                  {c.pedidos > 0 ? `${c.pedidos} ${c.pedidos === 1 ? "pedido" : "pedidos"} · último ${dataHoraBR(c.ultimo_pedido)}` : `Cadastro em ${dataHoraBR(c.cadastrado_em)} · sem pedido`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <Secao titulo="Equipe no app" descricao="Quem entrou no app no período (o mesmo que fica nos Registros).">
        {dados.equipe.length === 0 ? (
          <p className="text-sm text-texto-suave">Ninguém entrou no período.</p>
        ) : (
          <ul className="grid gap-1.5">
            {dados.equipe.map((e, i) => (
              <li key={`${e.em}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border border-linha px-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium">{e.quem}</span>
                <span className="shrink-0 text-texto-suave">{dataHoraBR(e.em)}</span>
              </li>
            ))}
          </ul>
        )}
      </Secao>
    </div>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-xl border border-linha bg-superficie p-4">
      <p className="text-xs font-medium text-texto-suave">{rotulo}</p>
      <p className="text-xl font-bold text-verde">{valor}</p>
    </div>
  );
}
