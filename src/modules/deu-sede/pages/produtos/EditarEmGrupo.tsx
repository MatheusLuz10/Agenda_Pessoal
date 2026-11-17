import { useState, type ReactNode } from "react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Campo, Input, Select, Textarea } from "@/modules/deu-sede/components/ui/input";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { chamar, invalidar } from "@/modules/deu-sede/data/cliente";
import { registrarAtividade } from "@/modules/deu-sede/data/atividades";
import type { Categoria, Embalagem, Fornecedor, FornecedorProduto, Produto } from "@/modules/deu-sede/data/tipos";
import { arredondar, EMBALAGENS } from "@/modules/deu-sede/domain/formatos";

/** Produto marcado na lista, com o custo por unidade que a lista mostra. */
export interface ProdutoDoGrupo {
  p: Produto;
  menorCusto: number | null;
}

// Editar vários produtos de uma vez: só o que tiver "Mudar" marcado é
// gravado; o resto de cada produto continua como está.
export function EditarEmGrupo({
  produtos,
  categorias,
  fornecedores,
  vinculosPorProduto,
  aoFechar,
  aoConcluir,
}: {
  produtos: ProdutoDoGrupo[];
  categorias: Categoria[];
  fornecedores: Fornecedor[];
  vinculosPorProduto: Map<string, FornecedorProduto[]>;
  aoFechar: () => void;
  aoConcluir: (r: { tom: "sucesso" | "atencao"; texto: string }) => void;
}) {
  const [mudarFornecedor, setMudarFornecedor] = useState(false);
  const [fornecedorId, setFornecedorId] = useState("");
  const [tirarOutros, setTirarOutros] = useState(true);
  const [mudarCategoria, setMudarCategoria] = useState(false);
  const [categoriaId, setCategoriaId] = useState("");
  const [mudarTipo, setMudarTipo] = useState(false);
  const [tipo, setTipo] = useState<Embalagem>("caixa");
  const [mudarMarca, setMudarMarca] = useState(false);
  const [marca, setMarca] = useState("");
  const [mudarObs, setMudarObs] = useState(false);
  const [obs, setObs] = useState("");
  const [modoObs, setModoObs] = useState<"substituir" | "acrescentar">("substituir");
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [erro, setErro] = useState<string | null>(null);

  const n = produtos.length;
  const algoMarcado = mudarFornecedor || mudarCategoria || mudarTipo || mudarMarca || mudarObs;

  async function aplicar() {
    if (!algoMarcado) return setErro("Marque o que quer mudar.");
    if (mudarFornecedor && !fornecedorId) return setErro("Escolha o fornecedor.");
    if (mudarCategoria && !categoriaId) return setErro("Escolha a categoria.");
    if (mudarObs && modoObs === "acrescentar" && !obs.trim()) return setErro("Escreva o que acrescentar na observação.");
    setErro(null);
    setSalvando(true);
    setProgresso(0);
    const falhas: string[] = [];
    try {
      // alguns de cada vez, para não demorar com muitos produtos
      for (let i = 0; i < produtos.length; i += 6) {
        await Promise.all(
          produtos.slice(i, i + 6).map(async (l) => {
            try {
              await aplicarEm(l);
            } catch (e) {
              falhas.push(`${l.p.nome} (${(e as Error).message})`);
            } finally {
              setProgresso((x) => x + 1);
            }
          }),
        );
      }
    } finally {
      invalidar();
      setSalvando(false);
    }
    const mudou = [
      mudarFornecedor && `fornecedor ${fornecedores.find((f) => f.id === fornecedorId)?.nome ?? ""}${tirarOutros ? " (trocado)" : ""}`,
      mudarCategoria && `categoria ${categorias.find((c) => c.id === categoriaId)?.nome ?? ""}`,
      mudarTipo && `embalagem ${EMBALAGENS.find((e) => e.valor === tipo)?.rotulo ?? tipo}`,
      mudarMarca && (marca.trim() ? `marca ${marca.trim()}` : "sem marca"),
      mudarObs && (modoObs === "acrescentar" ? "observação acrescentada" : obs.trim() ? "observação nova" : "observação apagada"),
    ].filter(Boolean);
    const certos = n - falhas.length;
    registrarAtividade("produtos", "editou_em_grupo", `Editou ${certos} ${certos === 1 ? "produto" : "produtos"} juntos: ${mudou.join(", ")}`, {
      produtos: produtos.slice(0, 300).map((l) => l.p.nome),
      mudou,
      falhas,
    });
    aoConcluir({
      tom: falhas.length ? "atencao" : "sucesso",
      texto:
        `${certos} ${certos === 1 ? "produto atualizado" : "produtos atualizados"}: ${mudou.join(", ")}.` +
        (falhas.length ? ` Não deu certo em ${falhas.length}: ${falhas.slice(0, 5).join("; ")}${falhas.length > 5 ? "…" : ""}.` : ""),
    });
  }

  // um produto: cadastro (só os campos marcados) e depois o fornecedor
  async function aplicarEm({ p, menorCusto }: ProdutoDoGrupo) {
    const tipoFinal = mudarTipo ? tipo : p.tipo_embalagem;
    if (mudarCategoria || mudarTipo || mudarMarca || mudarObs) {
      const obsFinal = !mudarObs
        ? undefined
        : modoObs === "acrescentar"
          ? [p.observacoes?.trim(), obs.trim()].filter(Boolean).join(" ")
          : obs.trim() || null;
      // campo que não vai no pedido continua como está (salvar_produto, 0018)
      await chamar("salvar_produto", {
        id: p.id,
        nome: p.nome,
        categoria_id: mudarCategoria ? categoriaId : p.categoria_id,
        ...(mudarTipo ? { tipo_embalagem: tipo } : {}),
        ...(mudarMarca ? { marca: marca.trim() || null } : {}),
        ...(mudarObs ? { observacoes: obsFinal } : {}),
      });
    }
    if (!mudarFornecedor) return;
    const vinculos = vinculosPorProduto.get(p.id) ?? [];
    const doFornecedor = vinculos.filter((v) => v.fornecedor_id === fornecedorId);
    const atual =
      doFornecedor.find((v) => v.tipo_embalagem === tipoFinal && v.unidades_por_embalagem === p.unidades_por_embalagem) ?? doFornecedor[0] ?? null;
    if (atual) {
      if (!atual.ativo) {
        await chamar("salvar_fornecedor_produto", { id: atual.id, codigo_no_fornecedor: atual.codigo_no_fornecedor, preco_atual: atual.preco_atual, ativo: true });
      }
    } else {
      // preço de partida: o custo que a lista mostra (por unidade) × unidades
      await chamar("salvar_fornecedor_produto", {
        fornecedor_id: fornecedorId,
        produto_id: p.id,
        tipo_embalagem: tipoFinal,
        unidades_por_embalagem: p.unidades_por_embalagem,
        preco_atual: menorCusto === null ? null : arredondar(menorCusto * p.unidades_por_embalagem),
        ativo: true,
      });
    }
    if (tirarOutros) {
      for (const v of vinculos.filter((x) => x.ativo && x.fornecedor_id !== fornecedorId)) {
        await chamar("salvar_fornecedor_produto", { id: v.id, codigo_no_fornecedor: v.codigo_no_fornecedor, preco_atual: v.preco_atual, ativo: false });
      }
    }
  }

  return (
    <Dialogo
      aberto
      titulo={`Editar ${n} produtos juntos`}
      aoFechar={() => !salvando && aoFechar()}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button data-principal onClick={aplicar} disabled={salvando || !algoMarcado}>
            {salvando ? `Salvando… ${progresso}/${n}` : `Aplicar em ${n} produtos`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-texto-suave">Marque só o que quer mudar. O resto de cada produto continua como está.</p>

        <Parte titulo="Fornecedor" marcado={mudarFornecedor} aoMarcar={setMudarFornecedor}>
          <Campo rotulo="Fornecedor dos produtos">
            {(id) => (
              <Select id={id} value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)}>
                <option value="">Escolha…</option>
                {fornecedores.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <label className="flex items-start gap-2 text-sm text-texto">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-verde" checked={tirarOutros} onChange={(e) => setTirarOutros(e.target.checked)} />
            <span>
              Trocar: tirar os outros fornecedores destes produtos
              <span className="block text-xs text-texto-suave">Eles ficam como “não vende mais”; o histórico de preços continua.</span>
            </span>
          </label>
          <p className="text-xs text-texto-suave">Produto que ainda não tem preço com ele fica com o custo que aparece na lista.</p>
        </Parte>

        <Parte titulo="Categoria" marcado={mudarCategoria} aoMarcar={setMudarCategoria}>
          <Campo rotulo="Nova categoria">
            {(id) => (
              <Select id={id} value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
                <option value="">Escolha…</option>
                {categorias
                  .filter((c) => c.ativo)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
              </Select>
            )}
          </Campo>
        </Parte>

        <Parte titulo="Tipo de embalagem" marcado={mudarTipo} aoMarcar={setMudarTipo}>
          <Campo rotulo="Novo tipo de embalagem" ajuda="As unidades por embalagem de cada produto continuam as mesmas.">
            {(id) => (
              <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value as Embalagem)}>
                {EMBALAGENS.map((e) => (
                  <option key={e.valor} value={e.valor}>
                    {e.rotulo}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
        </Parte>

        <Parte titulo="Marca" marcado={mudarMarca} aoMarcar={setMudarMarca}>
          <Campo rotulo="Nova marca" ajuda="Em branco: os produtos ficam sem marca.">
            {(id) => <Input id={id} value={marca} onChange={(e) => setMarca(e.target.value)} />}
          </Campo>
        </Parte>

        <Parte titulo="Observação" marcado={mudarObs} aoMarcar={setMudarObs}>
          <Campo rotulo="O que fazer">
            {(id) => (
              <Select id={id} value={modoObs} onChange={(e) => setModoObs(e.target.value as "substituir" | "acrescentar")}>
                <option value="substituir">Substituir a observação</option>
                <option value="acrescentar">Acrescentar no fim da observação</option>
              </Select>
            )}
          </Campo>
          <Campo rotulo="Observação" ajuda={modoObs === "substituir" ? "Em branco: apaga a observação dos produtos." : undefined}>
            {(id) => <Textarea id={id} rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />}
          </Campo>
        </Parte>

        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}

/** Um bloco do formulário: a caixa "Mudar …" abre os campos. */
function Parte({ titulo, marcado, aoMarcar, children }: { titulo: string; marcado: boolean; aoMarcar: (v: boolean) => void; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-linha p-3">
      <label className="flex items-center gap-2 font-semibold text-verde">
        <input type="checkbox" className="size-5 accent-verde" checked={marcado} onChange={(e) => aoMarcar(e.target.checked)} />
        Mudar {titulo.toLowerCase()}
      </label>
      {marcado && <div className="mt-3 flex flex-col gap-3">{children}</div>}
    </div>
  );
}
