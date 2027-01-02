import { useEffect, useState } from "react";
import { Ban, Bike, Check, Copy, KeyRound, Pencil, Plus, RefreshCw, UserRound, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { AvisoDaAba } from "@/modules/deu-sede/components/AvisoDaAba";
import { marcarMotoboysVistos } from "@/modules/deu-sede/data/motoboysVistos";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import { dataHoraBR, moeda } from "@/modules/deu-sede/domain/formatos";
import { linkWhatsapp } from "@/modules/deu-sede/domain/site";
import { useSenha } from "@/modules/deu-sede/senha";

// MOTOBOYS (0092): candidatos que se cadastraram no site ("Seja nosso
// motoboy"), os ativos e os desativados. Cada ativo tem um LINK PESSOAL
// da tela de entregas (/entregador): lá ele vê as entregas confirmadas e
// o primeiro que pegar leva.
//
// 0096: no cadastro o candidato manda uma FOTO (bucket privado
// "deusede-motoboys", só o ADM vê) e recebe um CÓDIGO para ver se foi
// aprovado. Aprovado, ele cria a própria senha. "Novo código" serve para
// quem perdeu o código ou esqueceu a senha: o código antigo, a senha e o
// link param de valer.

type Status = "candidato" | "ativo" | "inativo" | "recusado";

interface Motoboy {
  id: string;
  nome: string;
  telefone: string;
  bairro: string;
  tem_moto: boolean;
  tem_cnh: boolean;
  /** 0121: só vem para administrador */
  cnh_numero?: string | null;
  moto: string;
  disponibilidade: string;
  observacao: string;
  origem: "site" | "adm";
  status: Status;
  acesso?: string;
  foto?: string | null;
  tem_codigo?: boolean;
  tem_senha?: boolean;
  criado_em: string;
  entregas: number;
  fretes: number;
  em_rota: number;
}

const TITULO: Record<Status, string> = {
  candidato: "Candidatos (cadastro pelo site)",
  ativo: "Ativos",
  inativo: "Desativados",
  recusado: "Recusados",
};

const BUCKET_FOTOS = "deusede-motoboys";

const linkDe = (m: Motoboy) => (m.acesso ? `${window.location.origin}/entregador?c=${m.acesso}` : "");

export function MotoboysPage() {
  const { dados, erro } = useConsulta<{ dias: number; motoboys: Motoboy[] }>("motoboys_listar", { dias: 30 });
  const [novo, setNovo] = useState(false);
  const lista = dados?.motoboys ?? [];
  // 0128: abrir esta tela conta como "já vi" os candidatos (o aviso do topo some)
  const candidatos = lista.filter((m) => m.status === "candidato").map((m) => m.id).join(",");
  useEffect(() => {
    if (candidatos) marcarMotoboysVistos(candidatos.split(","));
  }, [candidatos]);
  const site = `${window.location.origin}/contato/motoboy`;
  return (
    <>
      <PageHeader
        title="Motoboys"
        description="Quem faz as entregas. O motoboy ativo recebe um link: lá aparecem as entregas que a loja confirmou, e o primeiro que pegar leva."
        actions={
          <Button onClick={() => setNovo(true)}>
            <Plus className="size-4" /> Cadastrar motoboy
          </Button>
        }
      />
      <AvisoDaAba chave="motoboys" />
      <div className="grid gap-4">
        <Card className="grid gap-2 p-4 text-sm text-verde">
          <p>
            Página de cadastro para divulgar: <strong className="break-all">{site}</strong>
          </p>
          <div>
            <BotaoCopiar texto={site} rotulo="Copiar link do cadastro" />
          </div>
        </Card>
        {novo && <Formulario aoFechar={() => setNovo(false)} />}
        {erro ? (
          <Aviso tom="erro">{erro}</Aviso>
        ) : !dados ? (
          <Carregando />
        ) : lista.length === 0 ? (
          <Card className="p-6 text-center text-texto-suave">Nenhum motoboy ainda. Cadastre um ou divulgue o link “Seja nosso motoboy”.</Card>
        ) : (
          (["candidato", "ativo", "inativo", "recusado"] as Status[]).map((st) => {
            const doGrupo = lista.filter((m) => m.status === st);
            if (!doGrupo.length) return null;
            return (
              <section key={st} className="grid gap-2">
                <h2 className="font-semibold text-verde">
                  {TITULO[st]} <span className="text-texto-suave">({doGrupo.length})</span>
                </h2>
                {doGrupo.map((m) => (
                  <CartaoMotoboy key={m.id} m={m} />
                ))}
              </section>
            );
          })
        )}
      </div>
    </>
  );
}

function BotaoCopiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <Button
      variant="contorno"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 2000);
        } catch {
          /* sem área de transferência */
        }
      }}
    >
      <Copy className="size-4" /> {ok ? "Copiado!" : rotulo}
    </Button>
  );
}

function CartaoMotoboy({ m }: { m: Motoboy }) {
  const { operador } = useSenha();
  const [editando, setEditando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const link = linkDe(m);
  const zap = (msg: string) => linkWhatsapp(m.telefone, msg);

  async function mudar(extra: Partial<Motoboy> & { novo_link?: boolean }) {
    setErro(null);
    setGravando(true);
    try {
      await executar("motoboy_salvar", {
        ...m,
        ...extra,
        quem: operador?.nome,
      });
    } catch (e) {
      // sem internet: ficou guardado no aparelho e vai sozinho quando a internet voltar
      if (e instanceof PendenteOffline) {
        setErro("Sem internet: ficou guardado e vai sozinho quando a internet voltar.");
        return;
      }
      setErro((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  async function gerarCodigo() {
    const aviso =
      m.status === "ativo"
        ? "Gerar um novo código? O código antigo, a senha e o link de entregas dele param de valer. Ele vai precisar criar a senha de novo."
        : "Gerar um novo código? O código antigo para de valer.";
    if (!window.confirm(aviso)) return;
    setErro(null);
    setGravando(true);
    try {
      const r = await executar<{ codigo: string }>("motoboy_novo_codigo", {
        id: m.id,
        quem: operador?.nome,
      });
      setCodigo(r.codigo);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  if (editando) return <Formulario inicial={m} aoFechar={() => setEditando(false)} />;
  return (
    <Card className="grid gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <FotoMotoboy caminho={m.foto ?? null} nome={m.nome} />
          <div>
            <p className="flex flex-wrap items-center gap-2 text-lg font-bold text-verde">
              {m.nome}
              {m.em_rota > 0 && <Badge tone="marrom">{m.em_rota} em rota</Badge>}
            </p>
            <p className="text-sm text-texto-suave">
              {m.telefone} · {m.bairro || "bairro não informado"}
              {m.moto && ` · ${m.moto}`}
            </p>
            <p className="text-xs text-texto-suave">
              {m.tem_moto ? "Tem moto" : "Sem moto"} · {m.tem_cnh ? (m.cnh_numero ? `CNH ${m.cnh_numero}` : "Tem CNH") : "Sem CNH"}
              {m.disponibilidade && ` · ${m.disponibilidade}`} · cadastrado {m.origem === "site" ? "pelo site" : "no ADM"} em {dataHoraBR(m.criado_em)}
            </p>
            {m.observacao && <p className="text-sm text-verde">Obs.: {m.observacao}</p>}
            {m.status === "ativo" && <p className="text-xs text-texto-suave">{m.tem_senha ? "Já criou a senha de acesso." : "Ainda não criou a senha de acesso."}</p>}
          </div>
        </div>
        {m.status === "ativo" && (
          <p className="text-right text-sm text-verde">
            <strong>{m.entregas}</strong> {m.entregas === 1 ? "entrega" : "entregas"} em 30 dias
            <span className="block text-texto-suave">fretes {moeda(Number(m.fretes))}</span>
          </p>
        )}
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {codigo && <NovoCodigo m={m} codigo={codigo} aoFechar={() => setCodigo(null)} />}
      <div className="flex flex-wrap gap-2">
        {m.status === "candidato" && (
          <>
            <Button size="sm" disabled={gravando} onClick={() => void mudar({ status: "ativo" })}>
              <Check className="size-4" /> Aprovar
            </Button>
            <Button size="sm" variant="contorno" disabled={gravando} onClick={() => void mudar({ status: "recusado" })}>
              <X className="size-4" /> Recusar
            </Button>
          </>
        )}
        {m.status === "ativo" && link && (
          <>
            {zap("x") && (
              <a
                href={zap(`Olá, ${m.nome.split(" ")[0]}! Este é o seu link de entregas da DEU SEDE!. Deixe aberto: quando tiver entrega, aparece aqui e o primeiro que pegar leva.\n${link}`)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#1faa59] px-3 text-sm font-semibold text-white"
              >
                Mandar link no WhatsApp
              </a>
            )}
            <BotaoCopiar texto={link} rotulo="Copiar link" />
            <Button size="sm" variant="fantasma" disabled={gravando} onClick={() => window.confirm("Trocar o link? O link antigo para de funcionar.") && void mudar({ novo_link: true })}>
              <RefreshCw className="size-4" /> Trocar link
            </Button>
            <Button size="sm" variant="fantasma" disabled={gravando} onClick={() => void mudar({ status: "inativo" })}>
              <Ban className="size-4" /> Desativar
            </Button>
          </>
        )}
        {(m.status === "inativo" || m.status === "recusado") && (
          <Button size="sm" variant="contorno" disabled={gravando} onClick={() => void mudar({ status: "ativo" })}>
            <Check className="size-4" /> Ativar
          </Button>
        )}
        {m.status !== "ativo" && zap("x") && (
          <a
            href={zap(`Olá, ${m.nome.split(" ")[0]}! Aqui é da DEU SEDE!, sobre o seu cadastro de motoboy.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde"
          >
            WhatsApp
          </a>
        )}
        {(m.status === "candidato" || m.status === "ativo") && (
          <Button size="sm" variant="fantasma" disabled={gravando} onClick={() => void gerarCodigo()}>
            <KeyRound className="size-4" /> Novo código
          </Button>
        )}
        <Button size="sm" variant="fantasma" onClick={() => setEditando(true)}>
          <Pencil className="size-4" /> Editar
        </Button>
      </div>
    </Card>
  );
}

/** Foto do cadastro. O bucket é privado: abre por um link que vale 10 minutos. */
function FotoMotoboy({ caminho, nome }: { caminho: string | null; nome: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (!caminho || !supabase) return;
    let vivo = true;
    supabase.storage
      .from(BUCKET_FOTOS)
      .createSignedUrl(caminho, 600)
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error || !data) setFalhou(true);
        else setUrl(data.signedUrl);
      });
    return () => {
      vivo = false;
    };
  }, [caminho]);

  const caixa = "flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-linha bg-offwhite text-texto-suave";
  if (!caminho || falhou || !url)
    return (
      <div className={caixa} title={caminho ? "Não deu para abrir a foto" : "Sem foto"}>
        <UserRound className="size-7" />
        <span className="sr-only">{caminho ? "Foto indisponível" : "Sem foto"}</span>
      </div>
    );
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={caixa} title={`Foto de ${nome} (abrir maior)`}>
      <img src={url} alt={`Foto de ${nome}`} className="size-full object-cover" />
    </a>
  );
}

/** Mostra o código novo UMA vez (o banco guarda só a impressão dele). */
function NovoCodigo({ m, codigo, aoFechar }: { m: Motoboy; codigo: string; aoFechar: () => void }) {
  const status = `${window.location.origin}/contato/motoboy/status`;
  const msg =
    `Olá, ${m.nome.split(" ")[0]}! Aqui é da DEU SEDE!. Seu novo código de motoboy é ${codigo}. ` +
    `Use ele aqui para ver sua aprovação${m.status === "ativo" ? " e criar sua senha" : ""}:\n${status}`;
  const zap = linkWhatsapp(m.telefone, msg);
  return (
    <Card className="grid gap-2 border-amarelo bg-offwhite p-3 text-sm text-verde">
      <p>
        Novo código de {m.nome.split(" ")[0]}: <strong className="font-mono text-lg tracking-widest">{codigo}</strong>
      </p>
      <p className="text-texto-suave">Mande agora para ele. Depois de fechar, o código não aparece mais.</p>
      <div className="flex flex-wrap gap-2">
        {zap && (
          <a href={zap} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#1faa59] px-3 text-sm font-semibold text-white">
            Mandar código no WhatsApp
          </a>
        )}
        <BotaoCopiar texto={codigo} rotulo="Copiar código" />
        <Button size="sm" variant="fantasma" onClick={aoFechar}>
          Fechar
        </Button>
      </div>
    </Card>
  );
}

function Formulario({ inicial, aoFechar }: { inicial?: Motoboy; aoFechar: () => void }) {
  const { operador } = useSenha();
  const [f, setF] = useState({
    nome: inicial?.nome ?? "",
    telefone: inicial?.telefone ?? "",
    bairro: inicial?.bairro ?? "",
    moto: inicial?.moto ?? "",
    disponibilidade: inicial?.disponibilidade ?? "",
    observacao: inicial?.observacao ?? "",
    tem_moto: inicial?.tem_moto ?? true,
    tem_cnh: inicial?.tem_cnh ?? true,
  });
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const mudar = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));

  async function salvar() {
    setErro(null);
    setGravando(true);
    try {
      await executar("motoboy_salvar", {
        ...inicial,
        ...f,
        status: inicial?.status ?? "ativo",
        quem: operador?.nome,
      });
      aoFechar();
    } catch (e) {
      // sem internet: ficou guardado no aparelho e vai sozinho quando a internet voltar
      if (e instanceof PendenteOffline) {
        setErro("Sem internet: ficou guardado e vai sozinho quando a internet voltar.");
        return;
      }
      setErro((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  return (
    <Card className="grid gap-3 p-4">
      <p className="flex items-center gap-2 font-semibold text-verde">
        <Bike className="size-5" /> {inicial ? `Editar ${inicial.nome}` : "Novo motoboy (já entra como ativo)"}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Nome">{(id) => <Input id={id} value={f.nome} maxLength={80} onChange={(e) => mudar({ nome: e.target.value })} />}</Campo>
        <Campo rotulo="WhatsApp com DDD">{(id) => <Input id={id} inputMode="tel" value={f.telefone} maxLength={20} onChange={(e) => mudar({ telefone: e.target.value })} />}</Campo>
        <Campo rotulo="Bairro">{(id) => <Input id={id} value={f.bairro} maxLength={60} onChange={(e) => mudar({ bairro: e.target.value })} />}</Campo>
        <Campo rotulo="Moto (opcional)">{(id) => <Input id={id} value={f.moto} maxLength={60} onChange={(e) => mudar({ moto: e.target.value })} />}</Campo>
        <Campo rotulo="Dias e horários (opcional)">{(id) => <Input id={id} value={f.disponibilidade} maxLength={120} onChange={(e) => mudar({ disponibilidade: e.target.value })} />}</Campo>
        <Campo rotulo="Observação (opcional)">{(id) => <Input id={id} value={f.observacao} maxLength={300} onChange={(e) => mudar({ observacao: e.target.value })} />}</Campo>
      </div>
      <div className="grid gap-1 sm:grid-cols-2">
        <Interruptor ligado={f.tem_moto} aoMudar={(v) => mudar({ tem_moto: v })} rotulo="Tem moto própria" />
        <Interruptor ligado={f.tem_cnh} aoMudar={(v) => mudar({ tem_cnh: v })} rotulo="Tem CNH" />
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex gap-2">
        <Button onClick={() => void salvar()} disabled={gravando}>
          {gravando ? "Salvando…" : "Salvar"}
        </Button>
        <Button variant="contorno" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}
