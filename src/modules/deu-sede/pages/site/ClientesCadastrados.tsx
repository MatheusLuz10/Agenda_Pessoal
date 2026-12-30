import { useState } from "react";
import { KeyRound, MessageCircle, Users } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { foneBonito, linkPremioWhatsapp } from "@/modules/deu-sede/domain/fidelidade";

// CLIENTES CADASTRADOS (0123): quem preencheu "Ainda não sou cliente".

interface Dados {
  total: number;
  clientes: { id: string; nome: string; telefone: string; bairro: string; idade: number; criado_em: string; tem_senha?: boolean }[];
}

export function ClientesCadastrados() {
  const { dados, erro } = useConsulta<Dados>("site_clientes_listar", {});
  const [todos, setTodos] = useState(false);
  const { confirmarComSenha } = useSenha();
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  // esqueceu a senha: tira a atual; ele faz o cadastro de novo com o mesmo WhatsApp
  async function novaSenha(id: string, nome: string) {
    setAviso(null);
    if (!(await confirmarComSenha(`Liberar senha nova para ${nome}`))) return;
    try {
      await executar("site_cliente_nova_senha", { id });
      setAviso({ tom: "sucesso", texto: `Senha de ${nome} liberada. Peça para se cadastrar de novo com o mesmo WhatsApp e criar outra senha.` });
    } catch (e) {
      setAviso({ tom: "erro", texto: (e as Error).message });
    }
  }
  const lista = dados ? (todos ? dados.clientes : dados.clientes.slice(0, 10)) : [];
  return (
    <Card className="grid gap-3 p-4">
      <p className="flex items-center gap-2 font-semibold text-verde">
        <Users className="size-5" /> Clientes cadastrados{dados ? ` (${dados.total})` : ""}
      </p>
      {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
      {erro ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : !dados ? (
        <Carregando />
      ) : dados.clientes.length === 0 ? (
        <p className="text-sm text-texto-suave">Ninguém se cadastrou ainda.</p>
      ) : (
        <ul className="grid gap-1.5">
          {lista.map((c) => {
            const zap = linkPremioWhatsapp(c.telefone, `Oi, ${c.nome.split(" ")[0]}! Aqui é da Deu Sede.`);
            return (
              <li key={c.id} className="flex items-center gap-3 rounded-xl border border-linha px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words text-verde">{c.nome}</span>
                  <span className="block text-xs text-texto-suave">
                    {foneBonito(c.telefone)} · {c.bairro} · {c.idade} anos · {dataHoraBR(c.criado_em)}
                    {c.tem_senha === false && " · sem senha"}
                  </span>
                </span>
                {c.tem_senha && (
                  <button type="button" onClick={() => void novaSenha(c.id, c.nome)} aria-label={`Liberar senha nova para ${c.nome}`} title="Esqueceu a senha" className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-linha text-verde">
                    <KeyRound className="size-5" />
                  </button>
                )}
                {zap && (
                  <a href={zap} target="_blank" rel="noopener noreferrer" aria-label={`Abrir o WhatsApp de ${c.nome}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-linha text-verde">
                    <MessageCircle className="size-5" />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {dados && dados.clientes.length > 10 && (
        <Button variant="contorno" className="justify-self-start" onClick={() => setTodos((v) => !v)}>
          {todos ? "Mostrar menos" : "Ver todos"}
        </Button>
      )}
    </Card>
  );
}
