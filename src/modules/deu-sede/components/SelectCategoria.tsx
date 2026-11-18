import { useState, type KeyboardEvent } from "react";
import { Plus } from "lucide-react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Input, Select } from "@/modules/deu-sede/components/ui/input";
import { executar } from "@/modules/deu-sede/data/cliente";
import type { Categoria } from "@/modules/deu-sede/data/tipos";

const NOVA = "__nova__";

// Escolher a categoria de um produto, com "+ Categoria" para criar uma nova
// ali mesmo (sem sair do cadastro). A categoria criada já fica escolhida.
export function SelectCategoria({
  id,
  valor,
  aoMudar,
  categorias,
  compacto,
}: {
  id?: string;
  valor: string;
  aoMudar: (id: string) => void;
  /** categorias que aparecem (as ativas, mais a do produto se estiver inativa) */
  categorias: Pick<Categoria, "id" | "nome">[];
  /** linha apertada (ex.: Colar lista): botão só com o "+" */
  compacto?: boolean;
}) {
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // a criada aparece na hora, antes da lista recarregar
  const [criadas, setCriadas] = useState<Pick<Categoria, "id" | "nome">[]>([]);
  const lista = [...categorias, ...criadas.filter((c) => !categorias.some((x) => x.id === c.id))];

  function abrir() {
    setNome("");
    setErro(null);
    setCriando(true);
  }
  async function criar() {
    const n = nome.trim();
    if (!n) return setErro("Informe o nome da categoria.");
    const existente = lista.find((c) => c.nome.trim().toLowerCase() === n.toLowerCase());
    if (existente) {
      aoMudar(existente.id);
      setCriando(false);
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      const criada = await executar<Categoria>("salvar_categoria", { nome: n });
      setCriadas((cs) => [...cs, { id: criada.id, nome: criada.nome }]);
      aoMudar(criada.id);
      setCriando(false);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }
  function tecla(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault(); // não envia o formulário do produto
      void criar();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setCriando(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Select id={id} value={valor} onChange={(e) => (e.target.value === NOVA ? abrir() : aoMudar(e.target.value))}>
          <option value="">Escolha…</option>
          {lista.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value={NOVA}>+ Nova categoria…</option>
        </Select>
        <Button
          variant="contorno"
          size={compacto ? "icone" : undefined}
          className={compacto ? undefined : "shrink-0 px-3"}
          aria-label={compacto ? "Nova categoria" : undefined}
          title="Criar uma categoria nova"
          onClick={abrir}
        >
          <Plus className="size-4" />
          {!compacto && "Categoria"}
        </Button>
      </div>
      {criando && (
        <div className="flex flex-col gap-2 rounded-xl border border-amarelo bg-offwhite p-2 sm:flex-row sm:items-center">
          <Input
            autoFocus
            aria-label="Nome da nova categoria"
            placeholder="Nome da nova categoria (ex.: Gelo e carvão)"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={tecla}
          />
          <div className="flex shrink-0 gap-2">
            <Button onClick={() => void criar()} disabled={enviando}>
              {enviando ? "Criando…" : "Criar"}
            </Button>
            <Button variant="fantasma" onClick={() => setCriando(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </div>
  );
}
