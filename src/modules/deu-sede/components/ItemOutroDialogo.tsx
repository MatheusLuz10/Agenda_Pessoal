import { useState } from "react";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { itemOutro, type ItemCarrinho } from "@/modules/deu-sede/domain/pdv";

// "Outro": vender algo que não está no estoque (o mesmo no PDV e na comanda).

export function ItemOutroDialogo({
  aoFechar,
  aoAdicionar,
  comCusto = true,
  textoBotao = "Adicionar ao carrinho",
  inicial,
}: {
  aoFechar: () => void;
  aoAdicionar: (i: ItemCarrinho) => void;
  /** alterar um "Outro" já lançado: vem preenchido */
  inicial?: ItemCarrinho;
  /** a comanda não guarda o custo */
  comCusto?: boolean;
  textoBotao?: string;
}) {
  const campo = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
  const [descricao, setDescricao] = useState(inicial?.produto.nome ?? "");
  const [preco, setPreco] = useState(campo(inicial?.produto.preco_venda));
  const [qtd, setQtd] = useState(inicial ? campo(inicial.quantidade) : "1");
  const [custo, setCusto] = useState(campo(inicial?.avulso?.custo));
  const [erro, setErro] = useState<string | null>(null);
  function confirmar() {
    const p = lerDecimal(preco);
    const q = lerDecimal(qtd);
    const c = custo.trim() ? lerDecimal(custo) : null;
    if (descricao.trim().length < 2) return setErro("Escreva o que está vendendo.");
    if (p === null || Number.isNaN(p) || p <= 0) return setErro("Informe o preço.");
    if (q === null || Number.isNaN(q) || q <= 0) return setErro("Quantidade inválida.");
    if (c !== null && (Number.isNaN(c) || c < 0)) return setErro("Custo inválido.");
    aoAdicionar(itemOutro(descricao.trim(), Math.round(p * 100) / 100, q, c));
  }
  return (
    <Dialogo
      aberto
      titulo={inicial ? "Alterar outro item" : "Vender outro item"}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>Cancelar</Button>
          <Button data-principal onClick={confirmar}>{textoBotao}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-texto-suave">Para vender algo que não está no estoque. Entra na venda e no caixa, mas não mexe no estoque.</p>
        <Campo rotulo="O que está vendendo">{(id) => <Input id={id} autoFocus value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Taxa de entrega, saco de gelo" />}</Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Preço (R$)">{(id) => <Input id={id} inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />}</Campo>
          <Campo rotulo="Quantidade">{(id) => <Input id={id} inputMode="decimal" value={qtd} onChange={(e) => setQtd(e.target.value)} />}</Campo>
        </div>
        {comCusto && (
          <Campo rotulo="Custo por unidade (opcional)" ajuda="Para o lucro sair certo nos relatórios.">
            {(id) => <Input id={id} inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />}
          </Campo>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
