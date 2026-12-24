import { useState } from "react";
import { CalendarClock, Save } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor, Select } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// AGENDAR PEDIDO COM PIX PAGO ANTES (0112): o ADM liga o agendamento no
// site e cadastra a chave Pix de quem recebe (vai dentro do QR Code).

type TipoChave = "cpf" | "cnpj" | "email" | "telefone" | "aleatoria";

interface ConfigPix {
  agendar: boolean;
  chave_tipo: TipoChave;
  chave: string;
  nome: string;
  cidade: string;
  dias: number;
  antecedencia_min: number;
  atualizado_em: string | null;
  atualizado_por: string | null;
}

const ROTULO_TIPO: Record<TipoChave, string> = { telefone: "Celular", cpf: "CPF", cnpj: "CNPJ", email: "E-mail", aleatoria: "Chave aleatória" };

export function AgendamentoPixSite() {
  const { dados, erro } = useConsulta<ConfigPix>("site_pix_config", {});
  return (
    <Card className="grid gap-3 p-4">
      <p className="flex items-center gap-2 font-semibold text-verde">
        <CalendarClock className="size-5" /> Agendar pedido com Pix pago antes
      </p>
      {erro ? <Aviso tom="erro">{erro}</Aviso> : !dados ? <Carregando /> : <Editor inicial={dados} />}
    </Card>
  );
}

function Editor({ inicial }: { inicial: ConfigPix }) {
  const { operador } = useSenha();
  const [f, setF] = useState<ConfigPix>(inicial);
  const [salvo, setSalvo] = useState<ConfigPix>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const mudou = JSON.stringify(f) !== JSON.stringify(salvo);
  const mudar = (x: Partial<ConfigPix>) => setF((v) => ({ ...v, ...x }));

  async function salvar() {
    setErro(null);
    setAviso(null);
    setSalvando(true);
    try {
      const r = await executar<ConfigPix>("site_pix_salvar", { ...f, quem: operador?.nome });
      setF(r);
      setSalvo(r);
      setAviso(r.agendar ? "Agendamento ligado: o cliente já pode agendar no site." : "Salvo. Agendamento desligado no site.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="grid gap-3">
      <Interruptor ligado={f.agendar} aoMudar={(v) => mudar({ agendar: v })} rotulo={f.agendar ? "Cliente pode agendar pedido (paga antes no Pix)" : "Agendamento desligado"} />
      <p className="text-xs text-texto-suave">
        O cliente escolhe o dia e o horário (das 18h às 22h30), o site mostra o QR Code do Pix com o valor do pedido, ele paga e manda o comprovante. O pedido aparece no PDV,
        aba “Site”, e só o administrador aceita ou recusa. Se recusar, a devolução do Pix é feita por você, no banco.
      </p>

      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Campo rotulo="Tipo da chave Pix">
          {(id) => (
            <Select id={id} value={f.chave_tipo} onChange={(e) => mudar({ chave_tipo: e.target.value as TipoChave })}>
              {(Object.keys(ROTULO_TIPO) as TipoChave[]).map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO[t]}
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <Campo rotulo="Chave Pix" ajuda="Confira no app do banco: o dinheiro do cliente vai para esta chave.">
          {(id) => <Input id={id} value={f.chave} maxLength={80} onChange={(e) => mudar({ chave: e.target.value })} />}
        </Campo>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Nome de quem recebe" ajuda="Como aparece no banco (até 25 letras no QR Code).">
          {(id) => <Input id={id} value={f.nome} maxLength={60} onChange={(e) => mudar({ nome: e.target.value })} />}
        </Campo>
        <Campo rotulo="Cidade">
          {(id) => <Input id={id} value={f.cidade} maxLength={40} placeholder="Uruará" onChange={(e) => mudar({ cidade: e.target.value })} />}
        </Campo>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Agendar até quantos dias à frente">
          {(id) => <Input id={id} type="number" min={0} max={30} value={f.dias} onChange={(e) => mudar({ dias: Number(e.target.value) })} />}
        </Campo>
        <Campo rotulo="Antecedência mínima (minutos)">
          {(id) => <Input id={id} type="number" min={0} max={1440} step={15} value={f.antecedencia_min} onChange={(e) => mudar({ antecedencia_min: Number(e.target.value) })} />}
        </Campo>
      </div>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-texto-suave">{salvo.atualizado_em ? `Salvo ${dataHoraBR(salvo.atualizado_em)}${salvo.atualizado_por ? ` por ${salvo.atualizado_por}` : ""}` : ""}</p>
        <Button onClick={() => void salvar()} disabled={salvando || !mudou}>
          <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </div>
  );
}
