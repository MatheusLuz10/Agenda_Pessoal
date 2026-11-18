import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { Copy, ExternalLink, Printer, QrCode, Save } from "lucide-react";
import { Cartao, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { botao, botaoContorno, campo } from "@/modules/braseiro/gerenciarComum";
import { FolhaCardapio, FolhaPlaquinhas, MenuCliente } from "@/modules/braseiro/cardapioCliente";
import { moedaBR, precoBebida, useCardapioPublico, type InfoCardapio } from "@/modules/braseiro/cardapioClienteDados";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";

// Aba "Cardápio" do Braseiro (só o Matheus Luz): link e QR code do cardápio
// do cliente, impressão A4, informações do topo, "esgotado hoje" e quais
// bebidas aparecem (migração 0045).

interface Config extends InfoCardapio {
  /** só as bebidas desta lista aparecem no cardápio do cliente */
  bebidas_no_cardapio: string[];
}

const linkCardapio = () => `${window.location.origin}/cardapio`;

export function BraseiroCardapio({ itens }: { itens: ItemCardapio[] }) {
  const publico = useCardapioPublico();
  const { dados: config, erro: erroConfig } = useConsulta<Config>("braseiro_cardapio_config");
  const { dados: produtos } = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const [qr, setQr] = useState("");
  const [imprimir, setImprimir] = useState<"cardapio" | "plaquinhas" | null>(null);
  const [form, setForm] = useState<InfoCardapio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [previa, setPrevia] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(linkCardapio(), { width: 600, margin: 1, color: { dark: "#0b0b0c", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(""));
  }, []);

  // imprime depois que a folha entrou na página (e as imagens carregaram)
  useEffect(() => {
    if (!imprimir) return;
    const fim = () => setImprimir(null);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", fim);
    };
  }, [imprimir]);

  const info: InfoCardapio = form ?? config ?? { slogan: "", horario: "", endereco: "", whatsapp: "", recado: "" };
  const mudar = (k: keyof InfoCardapio, v: string) => setForm({ ...info, [k]: v });

  async function acao(fn: () => Promise<unknown>, sucesso: string) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      await publico.recarregar();
      setAviso(sucesso);
      setTimeout(() => setAviso(null), 3000);
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  }
  const salvarInfo = () =>
    acao(async () => {
      await executar("braseiro_salvar_cardapio_info", { slogan: info.slogan, horario: info.horario, endereco: info.endereco, whatsapp: info.whatsapp, recado: info.recado });
      setForm(null);
    }, "Informações do cardápio salvas.");
  const esgotar = (i: ItemCardapio) =>
    acao(() => executar("braseiro_definir_esgotado", { id: i.id, esgotado: !i.esgotado }), i.esgotado ? `${i.nome} voltou ao cardápio.` : `${i.nome}: esgotado hoje.`);
  const noCardapio = new Set(config?.bebidas_no_cardapio ?? []);
  const alternarBebida = (id: string) => {
    const nova = new Set(noCardapio);
    if (nova.has(id)) nova.delete(id);
    else nova.add(id);
    return acao(() => executar("braseiro_salvar_cardapio_info", { bebidas_no_cardapio: [...nova] }), nova.has(id) ? "Bebida no cardápio." : "Bebida tirada do cardápio.");
  };
  const bebidas = (produtos ?? []).filter((p) => p.preco_venda !== null || p.preco_venda_embalagem !== null);
  const itensBr = itens.filter((i) => i.categoria !== "bebidas");

  return (
    <div className="flex flex-col gap-4">
      <Mensagens erro={erro || erroConfig || publico.erro} aviso={aviso} />

      {/* link, QR e impressão */}
      <Cartao titulo="Cardápio do cliente" subtitulo="O cliente aponta a câmera para o QR code e vê o cardápio no celular, sem senha e sem login. Ele só vê: não faz pedido.">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {qr ? <img src={qr} alt="QR code do cardápio" className="size-40 shrink-0 self-center rounded-xl bg-white p-2" /> : <div className="size-40 shrink-0 rounded-xl bg-[var(--brs-carvao-2)]" />}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-xs text-[var(--brs-suave)]">Link do cardápio</p>
            <p className="rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 py-2 text-sm break-all text-white">{linkCardapio()}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botaoContorno} onClick={() => void navigator.clipboard?.writeText(linkCardapio()).then(() => setAviso("Link copiado.")).catch(() => undefined)}>
                <Copy className="size-4" /> Copiar link
              </button>
              <a className={botaoContorno} href="/cardapio" target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" /> Abrir como o cliente vê
              </a>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botao} disabled={!publico.dados || !qr} onClick={() => setImprimir("cardapio")}>
                <Printer className="size-4" /> Imprimir cardápio (A4)
              </button>
              <button type="button" className={botaoContorno} disabled={!qr} onClick={() => setImprimir("plaquinhas")}>
                <QrCode className="size-4" /> Imprimir plaquinhas do QR (4 por folha)
              </button>
            </div>
            <p className="text-xs text-[var(--brs-suave)]">Na janela de impressão, deixe ligado "Gráficos de fundo" (ou "Imprimir cores de fundo") para sair com o fundo escuro.</p>
          </div>
        </div>
      </Cartao>

      {/* informações do topo */}
      <Cartao titulo="Informações no topo do cardápio" subtitulo="Aparecem no celular do cliente e na folha impressa.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-[var(--brs-suave)]">
            Frase abaixo do nome
            <input className={campo} maxLength={60} value={info.slogan} onChange={(e) => mudar("slogan", e.target.value)} placeholder="Espetinhos na brasa" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[var(--brs-suave)]">
            Horário de funcionamento
            <input className={campo} maxLength={120} value={info.horario} onChange={(e) => mudar("horario", e.target.value)} placeholder="Qui a dom, das 18h às 23h" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[var(--brs-suave)]">
            Endereço
            <input className={campo} maxLength={160} value={info.endereco} onChange={(e) => mudar("endereco", e.target.value)} placeholder="Rua, número - bairro, Uruará" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[var(--brs-suave)]">
            WhatsApp
            <input className={campo} maxLength={30} inputMode="tel" value={info.whatsapp} onChange={(e) => mudar("whatsapp", e.target.value)} placeholder="(93) 9 9999-9999" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[var(--brs-suave)] sm:col-span-2">
            Recado no rodapé
            <input className={campo} maxLength={200} value={info.recado} onChange={(e) => mudar("recado", e.target.value)} placeholder="Aceitamos Pix, cartão e dinheiro" />
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" className={botao} disabled={ocupado || !form} onClick={() => void salvarInfo()}>
            <Save className="size-4" /> Salvar informações
          </button>
        </div>
      </Cartao>

      {/* esgotado hoje */}
      <Cartao titulo="Esgotado hoje" subtitulo="Toque para marcar o que acabou. No cardápio do cliente aparece “Esgotado hoje” (e o PDV não deixa vender).">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {itensBr.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                disabled={ocupado}
                aria-pressed={i.esgotado}
                onClick={() => void esgotar(i)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm ${
                  i.esgotado ? "border-[var(--brs-vermelho)] bg-[var(--brs-vermelho)]/15 text-white" : "border-[var(--brs-linha)] text-white hover:border-[var(--brs-brasa)]"
                }`}
              >
                <span className="min-w-0 truncate font-semibold">{i.nome}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${i.esgotado ? "bg-[var(--brs-vermelho)] text-white" : "bg-[#1f8f4e]/25 text-[#7be0a6]"}`}>
                  {i.esgotado ? "Esgotado" : "Disponível"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Cartao>

      {/* bebidas */}
      <Cartao titulo="Bebidas no cardápio" subtitulo="O cliente só vê as bebidas marcadas. Vêm do estoque da DEU SEDE! (as que têm preço de venda); sem estoque, aparecem como “Esgotado hoje” sozinhas. Produto novo da DEU SEDE! só entra no cardápio quando você marcar.">
        {bebidas.length === 0 ? (
          <p className="text-sm text-[var(--brs-suave)]">Nenhum produto da DEU SEDE! com preço de venda.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {bebidas.map((b) => {
              const p = precoBebida({ id: b.produto_id, nome: b.nome, categoria: b.categoria_nome, preco: b.preco_venda, preco_embalagem: b.preco_venda_embalagem, tipo_embalagem: b.tipo_embalagem, unidades_por_embalagem: b.unidades_por_embalagem, esgotado: false });
              return (
                <li key={b.produto_id} className="min-w-0">
                  <label className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-[var(--brs-linha)] px-3 py-2 text-sm text-white">
                    <input type="checkbox" className="size-4 shrink-0 accent-[var(--brs-vermelho)]" checked={noCardapio.has(b.produto_id)} disabled={ocupado} onChange={() => void alternarBebida(b.produto_id)} />
                    <span className="min-w-0 flex-1 truncate">{b.nome}</span>
                    {Number(b.saldo_unidades) <= 0 && <span className="shrink-0 text-[11px] font-bold text-[var(--brs-vermelho)]">sem estoque</span>}
                    <span className="shrink-0 font-semibold text-[var(--brs-chama)] tabular-nums">{moedaBR(p.valor)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>

      {/* prévia */}
      <Cartao
        titulo="Como o cliente vê"
        acao={
          <button type="button" className={botaoContorno} onClick={() => setPrevia((v) => !v)}>
            {previa ? "Esconder prévia" : "Mostrar prévia"}
          </button>
        }
      >
        {previa && publico.dados ? (
          <div className="mx-auto max-w-sm overflow-hidden rounded-3xl border-4 border-[var(--brs-carvao-2)]">
            <MenuCliente dados={publico.dados} />
          </div>
        ) : (
          <p className="text-sm text-[var(--brs-suave)]">Toque em “Mostrar prévia” para ver o cardápio como aparece no celular do cliente.</p>
        )}
      </Cartao>

      {imprimir &&
        publico.dados &&
        createPortal(
          <div className="brs-impressao">{imprimir === "cardapio" ? <FolhaCardapio dados={publico.dados} qr={qr} /> : <FolhaPlaquinhas qr={qr} info={publico.dados.info} />}</div>,
          document.body,
        )}
    </div>
  );
}
