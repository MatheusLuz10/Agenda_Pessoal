import { useState } from "react";
import { Ban, Bike, Check, Copy, Pencil, Plus, RefreshCw, X } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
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

type Status = "candidato" | "ativo" | "inativo" | "recusado";

interface Motoboy {
  id: string;
  nome: string;
  telefone: string;
  bairro: string;
  tem_moto: boolean;
  tem_cnh: boolean;
  moto: string;
  disponibilidade: string;
  observacao: string;
  origem: "site" | "adm";
  status: Status;
  acesso?: string;
  criado_em: string;
  entregas: number;
  fretes: number;
  em_rota: number;
}

const TITULO: Record<Status, string> = { candidato: "Candidatos (cadastro pelo site)", ativo: "Ativos", inativo: "Desativados", recusado: "Recusados" };

const linkDe = (m: Motoboy) => (m.acesso ? `${window.location.origin}/entregador?c=${m.acesso}` : "");

export function MotoboysPage() {
  const { dados, erro } = useConsulta<{ dias: number; motoboys: Motoboy[] }>("motoboys_listar", { dias: 30 });
  const [novo, setNovo] = useState(false);
  const lista = dados?.motoboys ?? [];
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
  const link = linkDe(m);
  const zap = (msg: string) => linkWhatsapp(m.telefone, msg);

  async function mudar(extra: Partial<Motoboy> & { novo_link?: boolean }) {
    setErro(null);
    setGravando(true);
    try {
      await executar("motoboy_salvar", { ...m, ...extra, quem: operador?.nome });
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

  if (editando) return <Formulario inicial={m} aoFechar={() => setEditando(false)} />;
  return (
    <Card className="grid gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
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
            {m.tem_moto ? "Tem moto" : "Sem moto"} · {m.tem_cnh ? "Tem CNH" : "Sem CNH"}
            {m.disponibilidade && ` · ${m.disponibilidade}`} · cadastrado {m.origem === "site" ? "pelo site" : "no ADM"} em {dataHoraBR(m.criado_em)}
          </p>
          {m.observacao && <p className="text-sm text-verde">Obs.: {m.observacao}</p>}
        </div>
        {m.status === "ativo" && (
          <p className="text-right text-sm text-verde">
            <strong>{m.entregas}</strong> {m.entregas === 1 ? "entrega" : "entregas"} em 30 dias
            <span className="block text-texto-suave">fretes {moeda(Number(m.fretes))}</span>
          </p>
        )}
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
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
          <a href={zap(`Olá, ${m.nome.split(" ")[0]}! Aqui é da DEU SEDE!, sobre o seu cadastro de motoboy.`)} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde">
            WhatsApp
          </a>
        )}
        <Button size="sm" variant="fantasma" onClick={() => setEditando(true)}>
          <Pencil className="size-4" /> Editar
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
      await executar("motoboy_salvar", { ...inicial, ...f, status: inicial?.status ?? "ativo", quem: operador?.nome });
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
