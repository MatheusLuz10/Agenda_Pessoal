// COLAR LISTA DE COMBOS: texto (feito à mão ou por uma IA) -> combos.
// Uma linha por combo, campos separados por "|":
//   Nome do combo | Tipo | Linha | Preço | % do lucro | 1x Produto + 2x Produto + 3x Produto
// Preço OU % do lucro (com %, o preço é automático pelos preços dos produtos).
// Linhas em branco e começando com # são ignoradas.

import { acharProduto, palavras } from "@/modules/deu-sede/domain/catalogoCombos";
import { lerDecimal } from "@/modules/deu-sede/domain/formatos";

export interface ItemColado {
  texto: string;
  quantidade: number;
  /** produto achado (id) ou null: a pessoa escolhe */
  produto_id: string | null;
}

export interface ComboColado {
  linha: number;
  nome: string;
  grupo: string;
  linhaCombo: string;
  preco: number | null;
  pct: number | null;
  itens: ItemColado[];
  erro: string | null;
}

const ITEM = /^\s*(\d+(?:[.,]\d+)?)\s*(?:x|×|un\.?|unid\.?)?\s+(.+?)\s*$/i;

function achar<T extends { id: string; nome: string }>(texto: string, produtos: T[]): T | null {
  const alvo = palavras(texto).join(" ");
  const igual = produtos.filter((p) => palavras(p.nome).join(" ") === alvo);
  if (igual.length === 1) return igual[0];
  return acharProduto(texto, produtos);
}

export function lerCombos<T extends { id: string; nome: string }>(texto: string, produtos: T[]): ComboColado[] {
  const r: ComboColado[] = [];
  texto.split(/\r?\n/).forEach((bruta, n) => {
    const l = bruta.trim().replace(/^[-*•]\s*/, "");
    if (!l || l.startsWith("#")) return;
    const campos = l.split("|").map((x) => x.trim());
    // cabeçalho que a IA às vezes repete
    if (/^nome( do combo)?$/i.test(campos[0] ?? "")) return;
    const c: ComboColado = { linha: n + 1, nome: campos[0] ?? "", grupo: campos[1] ?? "", linhaCombo: campos[2] ?? "", preco: null, pct: null, itens: [], erro: null };
    if (campos.length < 6) {
      c.erro = "Faltam campos (são 6, separados por |).";
      r.push(c);
      return;
    }
    const preco = campos[3] ? lerDecimal(campos[3].replace(/r\$\s*/i, "")) : null;
    const pct = campos[4] ? lerDecimal(campos[4].replace("%", "")) : null;
    c.preco = preco !== null && !Number.isNaN(preco) && preco > 0 ? preco : null;
    c.pct = pct !== null && !Number.isNaN(pct) && pct >= 0 && pct <= 100 ? pct : null;
    for (const parte of campos.slice(5).join("|").split(/\s*\+\s*|;/)) {
      if (!parte.trim()) continue;
      const m = ITEM.exec(parte);
      const quantidade = m ? Number(m[1].replace(",", ".")) : 1;
      const nome = (m ? m[2] : parte).trim();
      c.itens.push({ texto: nome, quantidade, produto_id: achar(nome, produtos)?.id ?? null });
    }
    if (c.nome.length < 2) c.erro = "Falta o nome do combo.";
    else if (c.preco === null && c.pct === null) c.erro = "Informe o preço ou o % do lucro.";
    else if (c.itens.length === 0) c.erro = "Faltam os produtos do combo.";
    r.push(c);
  });
  return r;
}

/** Instrução para colar numa IA (ChatGPT, Claude…) e receber a lista no formato certo. */
export function instrucaoParaIA(produtos: { nome: string; venda: number | null; custo: number | null }[]): string {
  const lista = produtos
    .map((p) => `- ${p.nome}${p.venda !== null ? ` | venda R$ ${p.venda.toFixed(2).replace(".", ",")}` : ""}${p.custo !== null ? ` | custo R$ ${p.custo.toFixed(2).replace(".", ",")}` : ""}`)
    .join("\n");
  return `Você vai montar uma lista de COMBOS de bebidas para eu colar no sistema da minha distribuidora.

REGRAS DO FORMATO (siga exatamente, senão o sistema não entende):
- Uma linha por combo, sem numeração, sem tabela, sem texto antes ou depois.
- 6 campos separados por " | " nesta ordem:
  Nome do combo | Tipo | Linha | Preço | % do lucro | Produtos
- Tipo: Whisky, Gin, Vodka, Viralizadas ou Outros.
- Linha: Clássica, Especial, Premium ou Combo.
- Preço: preço final do combo em reais (ex.: 135,00). Deixe vazio se usar o % do lucro.
- % do lucro: quanto do lucro o cliente ganha por levar em combo (ex.: 50). Deixe vazio se usar o preço.
  Com %, o sistema calcula o preço sozinho pelos preços de venda atuais dos produtos.
- Produtos: quantidade + "x" + nome, separados por " + " (ex.: 1x Whisky Red Label 1L + 2x Energético Monster 473ml + 3x Gelo).
- Use SOMENTE produtos da lista abaixo, com o nome EXATAMENTE como está escrito.
- Não repita o mesmo produto duas vezes no mesmo combo (aumente a quantidade).
- Nomes de combo não podem se repetir.

EXEMPLOS:
Combo Whisky Red Label + 2 Monster | Whisky | Especial | 135,00 |  | 1x Whisky Red Label 1L + 2x Energético Monster 473ml + 3x Gelo
Combo Vodka Smirnoff + Baly | Vodka | Especial |  | 50 | 1x Vodka Smirnoff 998ml + 1x Energético Baly 2L + 3x Gelo

PRODUTOS DISPONÍVEIS (nome | preço de venda | custo, por unidade):
${lista}

O QUE EU QUERO:
(escreva aqui os combos que você quer, ex.: "monte 10 combos de whisky, gin e vodka com Baly, Monster ou Red Bull e 3 gelos, margem de uns 20%")`;
}
