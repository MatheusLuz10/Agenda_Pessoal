import { Clock, MapPin, MessageCircle } from "lucide-react";
import { DesenhoProduto, IconeChama } from "@/modules/braseiro/ilustracoes";
import { numeroWhatsapp } from "@/modules/deu-sede/domain/whatsapp";
import {
  COLUNAS_ESPETO,
  agruparBebidas,
  composicaoCombo,
  moedaBR,
  precoBebida,
  precoCurto,
  precoEspeto,
  type CardapioPublico,
  type InfoCardapio,
} from "@/modules/braseiro/cardapioClienteDados";

// CARDÁPIO DO CLIENTE (migração 0045): o que o cliente vê pelo QR code e a
// folha A4 para imprimir. Só leitura; nada de custo ou estoque.

const Esgotado = () => <span className="rounded-full bg-[var(--brs-vermelho)] px-2 py-0.5 text-[10px] font-black tracking-wide text-white uppercase">Esgotado hoje</span>;

function Titulo({ children }: { children: string }) {
  return (
    <h2 className="mt-8 mb-3 flex items-center gap-2 text-lg font-black tracking-[0.18em] text-[var(--brs-chama)] uppercase">
      <IconeChama className="h-6 w-5" /> {children}
    </h2>
  );
}

/** Topo com a marca e as informações do Braseiro. */
export function TopoBraseiro({ info }: { info: InfoCardapio }) {
  const wa = numeroWhatsapp(info.whatsapp);
  return (
    <header className="relative overflow-hidden border-b border-[var(--brs-linha)] bg-gradient-to-b from-[#2a0c07] to-[var(--brs-preto)] px-4 pt-8 pb-6 text-center">
      <div className="mx-auto flex max-w-xl flex-col items-center">
        <IconeChama className="h-14 w-12" />
        <p className="mt-2 text-4xl font-black tracking-[0.25em] text-[var(--brs-vermelho)]">BRASEIRO</p>
        {info.slogan && <p className="mt-1 text-sm tracking-[0.2em] text-[var(--brs-suave)] uppercase">{info.slogan}</p>}
        <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs text-[var(--brs-texto)]">
          {info.horario && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brs-linha)] bg-black/40 px-3 py-1.5">
              <Clock className="size-3.5 text-[var(--brs-chama)]" /> {info.horario}
            </span>
          )}
          {info.endereco && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brs-linha)] bg-black/40 px-3 py-1.5">
              <MapPin className="size-3.5 text-[var(--brs-chama)]" /> {info.endereco}
            </span>
          )}
          {wa && (
            <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-[#1f8f4e] px-3 py-1.5 font-semibold text-white">
              <MessageCircle className="size-3.5" /> {info.whatsapp}
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

/** O cardápio como o cliente vê no celular. */
export function MenuCliente({ dados }: { dados: CardapioPublico }) {
  const espetos = dados.itens.filter((i) => i.categoria === "espetinhos");
  const combos = dados.itens.filter((i) => i.categoria === "combos");
  const acomp = dados.itens.filter((i) => i.categoria === "acompanhamentos");
  const comFormato = espetos.some((i) => i.formatos);

  return (
    <div className="braseiro min-h-dvh pb-12">
      <TopoBraseiro info={dados.info} />
      <main className="mx-auto max-w-xl px-4">
        {espetos.length > 0 && (
          <>
            <Titulo>Espetinhos</Titulo>
            {comFormato && (
              <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
                {COLUNAS_ESPETO.slice(1).map((c) => (
                  <div key={c.formato} className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] px-3 py-2">
                    <p className="font-bold text-white">{c.rotulo}</p>
                    <p className="text-[var(--brs-suave)]">{c.descricao}</p>
                  </div>
                ))}
              </div>
            )}
            <ul className="flex flex-col gap-3">
              {espetos.map((i) => (
                <li key={i.id} className={`rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3 ${i.esgotado ? "opacity-55" : ""}`}>
                  <div className="flex gap-3">
                    <DesenhoProduto desenho={i.desenho} className="w-24 shrink-0 self-start" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-white">{i.nome}</p>
                        {i.esgotado && <Esgotado />}
                      </div>
                      {i.descricao && <p className="mt-0.5 text-xs text-[var(--brs-suave)]">{i.descricao}</p>}
                      {!i.formatos && <p className="mt-2 text-lg font-black text-[var(--brs-chama)] tabular-nums">{moedaBR(i.preco)}</p>}
                    </div>
                  </div>
                  {i.formatos && (
                    <dl className="mt-3 grid grid-cols-4 gap-1.5">
                      {COLUNAS_ESPETO.map((c) => {
                        const v = precoEspeto(i, c.formato);
                        return (
                          <div key={c.formato} className="rounded-lg bg-black/35 px-1 py-1.5 text-center">
                            <dt className="text-[10px] leading-tight text-[var(--brs-suave)] uppercase">{c.rotulo}</dt>
                            <dd className="mt-0.5 text-sm font-black text-[var(--brs-chama)] tabular-nums">{v === null ? "—" : moedaBR(v)}</dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {combos.length > 0 && (
          <>
            <Titulo>Combos</Titulo>
            <ul className="flex flex-col gap-3">
              {combos.map((i) => (
                <li key={i.id} className={`flex items-center gap-3 rounded-2xl border border-[var(--brs-vermelho)]/50 bg-gradient-to-r from-[#2a0c07] to-[var(--brs-carvao)] p-3 ${i.esgotado ? "opacity-55" : ""}`}>
                  <DesenhoProduto desenho={i.desenho} className="w-20 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-white">{i.nome}</p>
                      {i.esgotado && <Esgotado />}
                    </div>
                    <p className="text-xs text-[var(--brs-suave)]">{i.descricao || composicaoCombo(i, dados.itens)}</p>
                  </div>
                  <p className="shrink-0 text-lg font-black text-[var(--brs-chama)] tabular-nums">{moedaBR(i.preco)}</p>
                </li>
              ))}
            </ul>
          </>
        )}

        {acomp.length > 0 && (
          <>
            <Titulo>Acompanhamentos</Titulo>
            <ul className="divide-y divide-[var(--brs-linha)] rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
              {acomp.map((i) => (
                <li key={i.id} className={`flex items-center gap-3 px-3 py-2.5 ${i.esgotado ? "opacity-55" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">
                      {i.nome} {i.esgotado && <Esgotado />}
                    </p>
                    {i.descricao && <p className="text-xs text-[var(--brs-suave)]">{i.descricao}</p>}
                  </div>
                  <p className="font-bold text-[var(--brs-chama)] tabular-nums">{moedaBR(i.preco)}</p>
                </li>
              ))}
            </ul>
          </>
        )}

        {dados.bebidas.length > 0 && (
          <>
            <Titulo>Bebidas</Titulo>
            <div className="flex flex-col gap-4">
              {agruparBebidas(dados.bebidas).map(([grupo, lista]) => (
                <section key={grupo}>
                  <h3 className="mb-1.5 text-xs font-bold tracking-widest text-[var(--brs-suave)] uppercase">{grupo}</h3>
                  <ul className="divide-y divide-[var(--brs-linha)] rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
                    {lista.map((b) => {
                      const p = precoBebida(b);
                      return (
                        <li key={b.id} className={`flex items-center gap-3 px-3 py-2 ${b.esgotado ? "opacity-55" : ""}`}>
                          <p className="min-w-0 flex-1 text-sm text-white">
                            {b.nome} {p.detalhe && <span className="text-xs text-[var(--brs-suave)]">({p.detalhe})</span>} {b.esgotado && <Esgotado />}
                          </p>
                          <p className="font-bold text-[var(--brs-chama)] tabular-nums">{moedaBR(p.valor)}</p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}

        {dados.info.recado && <p className="mt-8 rounded-2xl border border-[var(--brs-brasa)]/40 bg-[var(--brs-brasa)]/10 px-4 py-3 text-center text-sm text-[var(--brs-texto)]">{dados.info.recado}</p>}
        <p className="mt-6 text-center text-[11px] text-[var(--brs-suave)]">Preços em reais. Itens e preços podem mudar sem aviso.</p>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------
// Impressão (folha A4)
// ---------------------------------------------------------------------

/** Cardápio em uma folha A4, com o QR code no rodapé. */
export function FolhaCardapio({ dados, qr }: { dados: CardapioPublico; qr: string }) {
  const espetos = dados.itens.filter((i) => i.categoria === "espetinhos");
  const combos = dados.itens.filter((i) => i.categoria === "combos");
  const acomp = dados.itens.filter((i) => i.categoria === "acompanhamentos");
  const comFormato = espetos.some((i) => i.formatos);
  const grupos = agruparBebidas(dados.bebidas);
  // muitas bebidas: letra menor para caber na folha
  const nBeb = dados.bebidas.length + grupos.length;
  const tamBeb = nBeb > 60 ? "6.2pt" : nBeb > 40 ? "7pt" : "8pt";
  const info = dados.info;
  return (
    <div className="brs-folha">
      <div className="brs-folha-topo">
        <IconeChama className="brs-folha-chama" />
        <div>
          <p className="brs-folha-marca">BRASEIRO</p>
          {info.slogan && <p className="brs-folha-slogan">{info.slogan}</p>}
        </div>
        <IconeChama className="brs-folha-chama" />
      </div>
      {(info.horario || info.endereco || info.whatsapp) && (
        <p className="brs-folha-info">{[info.horario, info.endereco, info.whatsapp && `WhatsApp ${info.whatsapp}`].filter(Boolean).join("   •   ")}</p>
      )}

      {espetos.length > 0 && (
        <section>
          <h2 className="brs-folha-titulo">Espetinhos</h2>
          <table className="brs-folha-tabela">
            <thead>
              <tr>
                <th />
                {comFormato ? COLUNAS_ESPETO.map((c) => <th key={c.formato}>{c.rotulo}</th>) : <th>Preço</th>}
              </tr>
            </thead>
            <tbody>
              {espetos.map((i) => (
                <tr key={i.id} className={i.esgotado ? "brs-folha-esgotado" : undefined}>
                  <td className="brs-folha-nome">
                    {i.nome}
                    {i.descricao && <span> — {i.descricao}</span>}
                  </td>
                  {comFormato ? (
                    COLUNAS_ESPETO.map((c) => <td key={c.formato}>{i.formatos ? precoCurto(precoEspeto(i, c.formato)) : c.formato === "adicional" ? precoCurto(i.preco) : "—"}</td>)
                  ) : (
                    <td>{precoCurto(i.preco)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {comFormato && (
            <p className="brs-folha-legenda">
              {COLUNAS_ESPETO.slice(1)
                .map((c) => `${c.rotulo}: ${c.descricao}`)
                .join("  ·  ")}
            </p>
          )}
        </section>
      )}

      <div className="brs-folha-duas">
        {combos.length > 0 && (
          <section>
            <h2 className="brs-folha-titulo">Combos</h2>
            <ul className="brs-folha-lista">
              {combos.map((i) => (
                <li key={i.id} className={i.esgotado ? "brs-folha-esgotado" : undefined}>
                  <span className="brs-folha-nome">
                    {i.nome}
                    <small>{i.descricao || composicaoCombo(i, dados.itens)}</small>
                  </span>
                  <b>{precoCurto(i.preco)}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
        {acomp.length > 0 && (
          <section>
            <h2 className="brs-folha-titulo">Acompanhamentos</h2>
            <ul className="brs-folha-lista">
              {acomp.map((i) => (
                <li key={i.id} className={i.esgotado ? "brs-folha-esgotado" : undefined}>
                  <span className="brs-folha-nome">
                    {i.nome}
                    {i.descricao && <small>{i.descricao}</small>}
                  </span>
                  <b>{precoCurto(i.preco)}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {grupos.length > 0 && (
        <section>
          <h2 className="brs-folha-titulo">Bebidas</h2>
          <div className="brs-folha-bebidas" style={{ fontSize: tamBeb }}>
            {grupos.map(([g, lista]) => (
              <div key={g} className="brs-folha-grupo">
                <p className="brs-folha-grupo-nome">{g}</p>
                {lista.map((b) => {
                  const p = precoBebida(b);
                  return (
                    <p key={b.id} className={`brs-folha-bebida ${b.esgotado ? "brs-folha-esgotado" : ""}`}>
                      <span>
                        {b.nome}
                        {p.detalhe && ` (${p.detalhe})`}
                      </span>
                      <b>{precoCurto(p.valor)}</b>
                    </p>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="brs-folha-rodape">
        <div>
          <p className="brs-folha-rodape-titulo">Veja o cardápio no celular</p>
          <p>Aponte a câmera para o código ao lado. Preços em reais (R$).</p>
          {info.recado && <p className="brs-folha-recado">{info.recado}</p>}
        </div>
        {qr && <img src={qr} alt="QR code do cardápio" className="brs-folha-qr" />}
      </div>
    </div>
  );
}

/** 4 plaquinhas de QR code por folha A4 (recortar e colocar nas mesas). */
export function FolhaPlaquinhas({ qr, info }: { qr: string; info: InfoCardapio }) {
  return (
    <div className="brs-folha brs-folha-plaquinhas">
      {[0, 1, 2, 3].map((n) => (
        <div key={n} className="brs-plaquinha">
          <IconeChama className="brs-plaquinha-chama" />
          <p className="brs-folha-marca">BRASEIRO</p>
          {info.slogan && <p className="brs-folha-slogan">{info.slogan}</p>}
          {qr && <img src={qr} alt="QR code do cardápio" className="brs-plaquinha-qr" />}
          <p className="brs-plaquinha-chamada">Aponte a câmera e veja o cardápio</p>
          {info.horario && <p className="brs-plaquinha-info">{info.horario}</p>}
        </div>
      ))}
    </div>
  );
}
