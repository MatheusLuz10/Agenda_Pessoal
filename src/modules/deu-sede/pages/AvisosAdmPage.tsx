import { useMemo, useState } from "react";
import { CheckCheck, ChevronDown, Megaphone, MessageSquare, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Select, Textarea } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { contemBusca } from "@/modules/deu-sede/domain/formatos";
import { useSenha, type Operador } from "@/modules/deu-sede/senha";
import { veBraseiro } from "@/modules/deu-sede/acessoBraseiro";
import { cn } from "@/lib/utils";

// AVISOS ENTRE ADMINISTRADORES (migração 0036): mural em tabela (quem
// escreveu, para quem, prioridade, prazo, quem já leu, respostas,
// resolvido) e quadro de informações fixas. Quem escreve é o administrador
// que está com a senha valendo.

const CATEGORIAS: [string, string][] = [
  ["geral", "Geral"],
  ["compras", "Compras"],
  ["estoque", "Estoque"],
  ["financeiro", "Financeiro"],
  ["vendas", "Vendas"],
  ["braseiro", "Braseiro"],
  ["equipe", "Equipe"],
];
const ROT_CAT = Object.fromEntries(CATEGORIAS);
const PRIORIDADE: Record<string, { rotulo: string; tom: "perigo" | "amarelo" | "neutro" }> = {
  urgente: { rotulo: "Urgente", tom: "perigo" },
  importante: { rotulo: "Importante", tom: "amarelo" },
  normal: { rotulo: "Normal", tom: "neutro" },
};

interface Recado {
  id: string;
  numero: number;
  autor: string;
  para: string;
  categoria: string;
  prioridade: "normal" | "importante" | "urgente";
  assunto: string;
  texto: string;
  prazo: string | null;
  situacao: "aberto" | "resolvido";
  resolvido_por: string | null;
  resolvido_em: string | null;
  lido_por: string[];
  criado_em: string;
  respostas: { id: string; autor: string; texto: string; criado_em: string }[];
}
interface Informacao {
  id: string;
  categoria: string;
  assunto: string;
  informacao: string;
  atualizado_por: string;
  atualizado_em: string;
}

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dataCurta = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const hojeISO = () => new Date().toLocaleDateString("en-CA");

type Filtro = "abertos" | "para_mim" | "enviados" | "resolvidos" | "todos";

export function AvisosAdmPage() {
  const { autorizador } = useSenha();
  const eu = autorizador;
  const [aba, setAba] = useState<"avisos" | "quadro">("avisos");
  return (
    <>
      <PageHeader
        title="Avisos entre administradores"
        description="Recados entre Matheus Luz e J. Heron, com prioridade, prazo, quem já leu e respostas, e um quadro de informações fixas."
      />
      {!eu ? (
        <Aviso tom="atencao">Entre com a senha de um administrador para usar os avisos.</Aviso>
      ) : (
        <>
          <div className="mb-4">
            <Segmentado
              valor={aba}
              aoMudar={setAba}
              rotulo="Parte dos avisos"
              opcoes={[
                { valor: "avisos", rotulo: "Avisos" },
                { valor: "quadro", rotulo: "Quadro de informações" },
              ]}
            />
          </div>
          {aba === "avisos" ? <Mural eu={eu} /> : <Quadro eu={eu} />}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ mural
function Mural({ eu }: { eu: Operador }) {
  const [filtro, setFiltro] = useState<Filtro>("abertos");
  const [busca, setBusca] = useState("");
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const { dados, erro: erroLista } = useConsulta<Recado[]>("recados", { situacao: filtro === "resolvidos" ? "resolvido" : filtro === "abertos" ? "aberto" : "todos" });
  const { dados: pessoas } = useConsulta<Operador[]>("listar_operadores");
  const admins = (pessoas ?? []).filter((o) => o.papel === "admin");

  const lista = useMemo(
    () =>
      (dados ?? [])
        // "Para mim": só os endereçados a mim; "Enviados por mim": os que eu escrevi
        .filter((r) => (filtro === "para_mim" ? r.para === eu.nome : filtro === "enviados" ? r.autor === eu.nome : true))
        // recados do BRASEIRO: só administradores veem
        .filter((r) => veBraseiro(null, eu) || r.categoria !== "braseiro")
        .filter((r) => contemBusca(busca, r.assunto, r.texto, r.autor, ROT_CAT[r.categoria], ...r.respostas.map((x) => x.texto))),
    [dados, filtro, busca, eu],
  );
  const naoLidos = (dados ?? []).filter((r) => r.situacao === "aberto" && (r.para === "todos" || r.para === eu.nome || r.autor === eu.nome) && !r.lido_por.includes(eu.nome)).length;

  async function marcar(r: Recado, acao: "lido" | "resolver" | "reabrir") {
    setErro(null);
    try {
      await executar("marcar_recado", { id: r.id, autor: eu.nome, acao });
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  function abrir(r: Recado) {
    const vai = aberto === r.id ? null : r.id;
    setAberto(vai);
    if (vai && r.situacao === "aberto" && !r.lido_por.includes(eu.nome)) void marcar(r, "lido");
  }

  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Segmentado
            valor={filtro}
            aoMudar={setFiltro}
            rotulo="Filtro dos avisos"
            opcoes={[
              { valor: "abertos", rotulo: "Abertos" },
              { valor: "para_mim", rotulo: "Para mim" },
              { valor: "enviados", rotulo: "Enviados por mim" },
              { valor: "resolvidos", rotulo: "Resolvidos" },
              { valor: "todos", rotulo: "Todos" },
            ]}
          />
          {naoLidos > 0 && <Badge tone="perigo">{naoLidos} não {naoLidos === 1 ? "lido" : "lidos"}</Badge>}
        </div>
        <Button onClick={() => setNovo(true)}>
          <Plus className="size-4" /> Novo aviso
        </Button>
      </div>
      <div className="mb-3">
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar nos avisos e respostas" />
      </div>
      {(erro || erroLista) && <Aviso tom="erro">{erro || erroLista}</Aviso>}
      {!dados && !erroLista && <Carregando />}
      {dados && lista.length === 0 && (
        <Vazio icone={Megaphone} titulo="Nenhum aviso aqui">
          Use "Novo aviso" para combinar algo com o outro administrador.
        </Vazio>
      )}
      {lista.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-linha bg-superficie">
          {/* cabeçalho da tabela (computador) */}
          <div className="hidden grid-cols-[6.5rem_minmax(0,1fr)_7rem_9rem_5.5rem_8rem_2rem] gap-3 border-b border-linha bg-offwhite px-4 py-2 text-xs font-semibold tracking-wide text-texto-suave uppercase lg:grid">
            <span>Prioridade</span>
            <span>Assunto</span>
            <span>Categoria</span>
            <span>De → Para</span>
            <span>Prazo</span>
            <span>Situação</span>
            <span />
          </div>
          <ul className="divide-y divide-linha">
            {lista.map((r) => {
              const lido = r.lido_por.includes(eu.nome);
              const vencido = r.situacao === "aberto" && r.prazo && r.prazo < hojeISO();
              const p = PRIORIDADE[r.prioridade];
              const estaAberto = aberto === r.id;
              return (
                <li key={r.id} className={cn(r.situacao === "resolvido" && "opacity-70")}>
                  <button
                    type="button"
                    onClick={() => abrir(r)}
                    aria-expanded={estaAberto}
                    className={cn(
                      "grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-offwhite lg:grid-cols-[6.5rem_minmax(0,1fr)_7rem_9rem_5.5rem_8rem_2rem] lg:items-center",
                      !lido && r.situacao === "aberto" && "bg-amarelo/10",
                    )}
                  >
                    <span className="order-2 lg:order-none">
                      <Badge tone={p.tom}>{p.rotulo}</Badge>
                    </span>
                    <span className="order-1 col-span-1 min-w-0 lg:order-none">
                      <span className={cn("block break-words text-verde", !lido && r.situacao === "aberto" ? "font-bold" : "font-semibold")}>
                        #{r.numero} {r.assunto}
                      </span>
                      {r.texto && <span className="line-clamp-1 block text-xs text-texto-suave">{r.texto}</span>}
                    </span>
                    <span className="order-3 text-xs text-texto-suave lg:order-none lg:text-sm">{ROT_CAT[r.categoria] ?? r.categoria}</span>
                    <span className="order-4 text-xs text-texto-suave lg:order-none lg:text-sm">
                      {r.autor} → {r.para === "todos" ? "todos" : r.para}
                    </span>
                    <span className={cn("order-5 text-xs lg:order-none lg:text-sm", vencido ? "font-bold text-perigo" : "text-texto-suave")}>
                      {r.prazo ? `${vencido ? "venceu " : "até "}${dataCurta(r.prazo)}` : "—"}
                    </span>
                    <span className="order-6 flex flex-wrap items-center gap-1 text-xs lg:order-none">
                      {r.situacao === "resolvido" ? (
                        <Badge tone="verde">Resolvido</Badge>
                      ) : (
                        <Badge tone="neutro">Aberto</Badge>
                      )}
                      {r.respostas.length > 0 && (
                        <span className="flex items-center gap-0.5 text-texto-suave">
                          <MessageSquare className="size-3.5" /> {r.respostas.length}
                        </span>
                      )}
                    </span>
                    <ChevronDown className={cn("order-7 hidden size-4 text-texto-suave transition-transform lg:block", estaAberto && "rotate-180")} />
                  </button>
                  {estaAberto && <DetalheRecado r={r} eu={eu} aoMarcar={(a) => void marcar(r, a)} aoErro={setErro} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {novo && <NovoRecado eu={eu} admins={admins} aoFechar={() => setNovo(false)} />}
    </div>
  );
}

function DetalheRecado({ r, eu, aoMarcar, aoErro }: { r: Recado; eu: Operador; aoMarcar: (a: "resolver" | "reabrir") => void; aoErro: (e: string | null) => void }) {
  const [resposta, setResposta] = useState("");
  const [enviando, setEnviando] = useState(false);
  async function responder() {
    if (!resposta.trim()) return;
    setEnviando(true);
    aoErro(null);
    try {
      await executar("responder_recado", { id: r.id, autor: eu.nome, texto: resposta.trim() });
      setResposta("");
    } catch (e) {
      aoErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }
  return (
    <div className="border-t border-linha bg-fundo px-4 py-3 text-sm">
      {r.texto && <p className="mb-3 whitespace-pre-wrap text-texto">{r.texto}</p>}
      <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-texto-suave">Escrito</dt>
          <dd>{quando(r.criado_em)}</dd>
        </div>
        <div>
          <dt className="text-texto-suave">Leram</dt>
          <dd>{r.lido_por.length ? r.lido_por.join(", ") : "ninguém"}</dd>
        </div>
        <div>
          <dt className="text-texto-suave">Prazo</dt>
          <dd>{r.prazo ? dataCurta(r.prazo) : "sem prazo"}</dd>
        </div>
        <div>
          <dt className="text-texto-suave">Situação</dt>
          <dd>{r.situacao === "resolvido" ? `resolvido por ${r.resolvido_por} em ${quando(r.resolvido_em!)}` : "aberto"}</dd>
        </div>
      </dl>
      {r.respostas.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {r.respostas.map((a) => (
            <li key={a.id} className={cn("max-w-[85%] rounded-xl px-3 py-2", a.autor === eu.nome ? "self-end bg-verde text-creme" : "self-start bg-superficie ring-1 ring-linha")}>
              <p className="text-xs font-semibold opacity-80">
                {a.autor} · {quando(a.criado_em)}
              </p>
              <p className="whitespace-pre-wrap">{a.texto}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={resposta} onChange={(e) => setResposta(e.target.value)} placeholder="Responder…" maxLength={1000} onKeyDown={(e) => e.key === "Enter" && void responder()} />
        <div className="flex gap-2">
          <Button variant="contorno" onClick={() => void responder()} disabled={enviando || !resposta.trim()}>
            <MessageSquare className="size-4" /> Responder
          </Button>
          {r.situacao === "aberto" ? (
            <Button onClick={() => aoMarcar("resolver")}>
              <CheckCheck className="size-4" /> Resolvido
            </Button>
          ) : (
            <Button variant="contorno" onClick={() => aoMarcar("reabrir")}>
              <RotateCcw className="size-4" /> Reabrir
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function NovoRecado({ eu, admins, aoFechar }: { eu: Operador; admins: Operador[]; aoFechar: () => void }) {
  const outro = admins.find((a) => a.nome !== eu.nome)?.nome ?? "todos";
  const [f, setF] = useState({ assunto: "", texto: "", para: outro, categoria: "geral", prioridade: "normal", prazo: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    if (f.assunto.trim().length < 2) return setErro("Escreva o assunto.");
    setSalvando(true);
    setErro(null);
    try {
      await executar("salvar_recado", { ...f, autor: eu.nome, prazo: f.prazo || null });
      aoFechar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Dialogo aberto titulo="Novo aviso" aoFechar={aoFechar}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-texto-suave">
          De: <strong className="text-verde">{eu.nome}</strong>
        </p>
        <Campo rotulo="Assunto">{(id) => <Input id={id} value={f.assunto} maxLength={120} autoFocus onChange={(e) => setF({ ...f, assunto: e.target.value })} />}</Campo>
        <Campo rotulo="Mensagem">{(id) => <Textarea id={id} rows={4} value={f.texto} maxLength={2000} onChange={(e) => setF({ ...f, texto: e.target.value })} />}</Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Para">
            {(id) => (
              <Select id={id} value={f.para} onChange={(e) => setF({ ...f, para: e.target.value })}>
                <option value="todos">Os dois</option>
                {admins
                  .filter((a) => a.nome !== eu.nome)
                  .map((a) => (
                    <option key={a.id} value={a.nome}>
                      {a.nome}
                    </option>
                  ))}
              </Select>
            )}
          </Campo>
          <Campo rotulo="Prioridade">
            {(id) => (
              <Select id={id} value={f.prioridade} onChange={(e) => setF({ ...f, prioridade: e.target.value })}>
                <option value="normal">Normal</option>
                <option value="importante">Importante</option>
                <option value="urgente">Urgente</option>
              </Select>
            )}
          </Campo>
          <Campo rotulo="Categoria">
            {(id) => (
              <Select id={id} value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}>
                {CATEGORIAS.filter(([v]) => veBraseiro(null, eu) || v !== "braseiro").map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo rotulo="Prazo (opcional)">{(id) => <Input id={id} type="date" value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} />}</Campo>
        </div>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        <Button onClick={() => void salvar()} disabled={salvando}>
          <Megaphone className="size-4" /> {salvando ? "Enviando…" : "Enviar aviso"}
        </Button>
      </div>
    </Dialogo>
  );
}

// ------------------------------------------------------------------ quadro
function Quadro({ eu }: { eu: Operador }) {
  const { dados, erro: erroLista } = useConsulta<Informacao[]>("informacoes_adm");
  const [editando, setEditando] = useState<Partial<Informacao> | null>(null);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const lista = (dados ?? []).filter((i) => (veBraseiro(null, eu) || i.categoria !== "braseiro") && contemBusca(busca, i.assunto, i.informacao, ROT_CAT[i.categoria]));

  async function salvar() {
    if (!editando) return;
    setErro(null);
    try {
      await executar("salvar_informacao_adm", { ...editando, autor: eu.nome });
      setEditando(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  async function excluir(i: Informacao) {
    if (!window.confirm(`Tirar "${i.assunto}" do quadro?`)) return;
    try {
      await executar("excluir_informacao_adm", { id: i.id, autor: eu.nome });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-texto-suave">Informações que os dois precisam ter à mão: contatos, combinados, horários, regras.</p>
        <Button onClick={() => setEditando({ categoria: "geral", assunto: "", informacao: "" })}>
          <Plus className="size-4" /> Nova informação
        </Button>
      </div>
      <div className="mb-3">
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar no quadro" />
      </div>
      {(erro || erroLista) && !editando && <Aviso tom="erro">{erro || erroLista}</Aviso>}
      {!dados && !erroLista && <Carregando />}
      {dados && lista.length === 0 && (
        <Vazio icone={Megaphone} titulo="Quadro vazio">
          Ex.: "Contato do fornecedor de gelo: (93) 9..., entrega até 10h".
        </Vazio>
      )}
      {lista.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-linha bg-superficie">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-texto-suave uppercase">
              <tr>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2">Assunto</th>
                <th className="px-4 py-2">Informação</th>
                <th className="px-4 py-2">Atualizado</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linha">
              {lista.map((i) => (
                <tr key={i.id} className="align-top">
                  <td className="px-4 py-2">
                    <Badge tone="neutro">{ROT_CAT[i.categoria] ?? i.categoria}</Badge>
                  </td>
                  <td className="px-4 py-2 font-semibold text-verde">{i.assunto}</td>
                  <td className="px-4 py-2 whitespace-pre-wrap">{i.informacao}</td>
                  <td className="px-4 py-2 text-xs text-texto-suave">
                    {i.atualizado_por}
                    <br />
                    {quando(i.atualizado_em)}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1">
                      <button type="button" aria-label={`Editar ${i.assunto}`} onClick={() => setEditando(i)} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-texto">
                        <Pencil className="size-4" />
                      </button>
                      <button type="button" aria-label={`Tirar ${i.assunto}`} onClick={() => void excluir(i)} className="flex size-8 items-center justify-center rounded-lg text-texto-suave hover:text-perigo">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editando && (
        <Dialogo aberto titulo={editando.id ? "Editar informação" : "Nova informação"} aoFechar={() => setEditando(null)}>
          <div className="flex flex-col gap-3">
            <Campo rotulo="Categoria">
              {(id) => (
                <Select id={id} value={editando.categoria ?? "geral"} onChange={(e) => setEditando({ ...editando, categoria: e.target.value })}>
                  {CATEGORIAS.filter(([v]) => veBraseiro(null, eu) || v !== "braseiro").map(([v, r]) => (
                    <option key={v} value={v}>
                      {r}
                    </option>
                  ))}
                </Select>
              )}
            </Campo>
            <Campo rotulo="Assunto">{(id) => <Input id={id} value={editando.assunto ?? ""} maxLength={120} onChange={(e) => setEditando({ ...editando, assunto: e.target.value })} />}</Campo>
            <Campo rotulo="Informação">{(id) => <Textarea id={id} rows={4} value={editando.informacao ?? ""} maxLength={2000} onChange={(e) => setEditando({ ...editando, informacao: e.target.value })} />}</Campo>
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <Button onClick={() => void salvar()}>Salvar no quadro</Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}
