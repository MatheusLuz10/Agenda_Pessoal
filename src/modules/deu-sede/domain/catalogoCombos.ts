// Catálogo de combos de bebidas (passado pelo dono): 30 combinações.
// Cada combo = 1 bebida + energético + 3 gelos. Na importação, cada nome é
// procurado entre os produtos cadastrados (o que não achar, escolhe na mão).

export interface ItemCatalogo {
  /** texto procurado entre os produtos */
  busca: string;
  quantidade: number;
}

export interface ComboCatalogo {
  grupo: string;
  linha: string;
  nome: string;
  preco: number;
  itens: ItemCatalogo[];
}

const BALY = "Baly 2L";
const MONSTER = "Monster 473ml";
const REDBULL = "Red Bull 250ml";
const GELO = "Gelo";

function combo(grupo: string, linha: string, bebida: string, energetico: string, qtdEnergetico: number, preco: number): ComboCatalogo {
  const prefixo = grupo === "Viralizadas" ? "Combo" : `Combo ${grupo}`;
  return {
    grupo,
    linha,
    nome: `${prefixo} ${bebida} + ${qtdEnergetico > 1 ? `${qtdEnergetico} ` : ""}${energetico}`,
    preco,
    itens: [
      // o grupo ajuda a achar a bebida certa (ex.: Eternity gin × vodka)
      { busca: grupo === "Viralizadas" ? bebida : `${grupo} ${bebida}`, quantidade: 1 },
      { busca: energetico, quantidade: qtdEnergetico },
      { busca: GELO, quantidade: 3 },
    ],
  };
}

export const CATALOGO_COMBOS: ComboCatalogo[] = [
  // Whisky (15)
  combo("Whisky", "Clássica", "Natu Nobilis 1L", BALY, 1, 70),
  combo("Whisky", "Clássica", "Passport 1L", BALY, 1, 80),
  combo("Whisky", "Clássica", "Cavalo Branco 1L", BALY, 1, 110),
  combo("Whisky", "Especial", "Red Label 1L", BALY, 1, 130),
  combo("Whisky", "Especial", "Red Label 1L", MONSTER, 2, 135),
  combo("Whisky", "Especial", "Ballantine's 8 Anos 1L", BALY, 1, 135),
  combo("Whisky", "Especial", "Ballantine's 8 Anos 1L", MONSTER, 2, 140),
  combo("Whisky", "Premium", "Jack Daniel's Black 1L", MONSTER, 2, 200),
  combo("Whisky", "Premium", "Jack Daniel's Black 1L", REDBULL, 3, 210),
  combo("Whisky", "Premium", "Jack Daniel's Honey 1L", MONSTER, 2, 200),
  combo("Whisky", "Premium", "Jack Daniel's Honey 1L", REDBULL, 3, 210),
  combo("Whisky", "Premium", "Old Parr 1L", MONSTER, 2, 220),
  combo("Whisky", "Premium", "Old Parr 1L", REDBULL, 3, 230),
  combo("Whisky", "Premium", "Black Label 1L", MONSTER, 2, 250),
  combo("Whisky", "Premium", "Black Label 1L", REDBULL, 3, 260),
  // Gin (7)
  combo("Gin", "Clássica", "Eternity 900ml", BALY, 1, 60),
  combo("Gin", "Clássica", "Intencion 900ml", BALY, 1, 60),
  combo("Gin", "Especial", "Rocks Original 1L", BALY, 1, 70),
  combo("Gin", "Especial", "Rocks Strawberry 1L", BALY, 1, 70),
  combo("Gin", "Especial", "Rocks Strawberry 1L", MONSTER, 2, 75),
  combo("Gin", "Premium", "Tanqueray 750ml", MONSTER, 2, 150),
  combo("Gin", "Premium", "Tanqueray 750ml", REDBULL, 3, 160),
  // Vodka (7)
  combo("Vodka", "Clássica", "Rustoff 970ml", BALY, 1, 45),
  combo("Vodka", "Clássica", "Eternity 900ml", BALY, 1, 50),
  combo("Vodka", "Especial", "Smirnoff 998ml", BALY, 1, 75),
  combo("Vodka", "Especial", "Smirnoff 998ml", MONSTER, 2, 80),
  combo("Vodka", "Especial", "Smirnoff 998ml", REDBULL, 3, 85),
  combo("Vodka", "Premium", "Absolut 1L", MONSTER, 2, 130),
  combo("Vodka", "Premium", "Absolut 1L", REDBULL, 3, 135),
  // Viralizadas (1; as 2 versões de Busca Brisa ainda sem preço)
  combo("Viralizadas", "Combo", "Busca Brisa 1L", BALY, 1, 75),
];

export const GRUPOS_COMBO = ["Whisky", "Gin", "Vodka", "Viralizadas", "Outros"];
export const LINHAS_COMBO = ["Clássica", "Especial", "Premium", "Combo"];

const PALAVRAS_GRUPO = new Set(["whisky", "gin", "vodka"]);

/** minúsculas, sem acento, "1 l" → "1l", "473 ml" → "473ml", "1 litro" → "1l" */
export function palavras(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/(\d+(?:[.,]\d+)?)\s*(ml|l|litros?|lt)\b/g, (_, n: string, u: string) => `${n.replace(",", ".")}${u.startsWith("l") && u !== "l" ? "l" : u}`)
    .split(/[^a-z0-9.]+/)
    .filter((p) => p.length > 0);
}

/**
 * Acha o produto que melhor bate com o texto (todas as palavras do nome
 * precisam estar no produto; o tamanho e o grupo desempatam). Devolve null
 * se não achar ou se ficar empatado (aí a pessoa escolhe).
 */
export function acharProduto<T extends { id: string; nome: string }>(busca: string, produtos: T[]): T | null {
  const todas = palavras(busca);
  const grupo = todas.filter((p) => PALAVRAS_GRUPO.has(p));
  const tamanho = todas.filter((p) => /^\d/.test(p));
  const nome = todas.filter((p) => !PALAVRAS_GRUPO.has(p) && !/^\d/.test(p));
  if (nome.length === 0) return null;
  let melhor: T | null = null;
  let melhorNota = -1;
  let empate = false;
  for (const pr of produtos) {
    const tem = new Set(palavras(pr.nome));
    if (!nome.every((p) => tem.has(p) || [...tem].some((t) => t.startsWith(p) && p.length >= 4))) continue;
    const nota = tamanho.filter((p) => tem.has(p)).length * 2 + grupo.filter((p) => tem.has(p)).length - tem.size * 0.01;
    if (nota > melhorNota + 1e-9) {
      melhor = pr;
      melhorNota = nota;
      empate = false;
    } else if (Math.abs(nota - melhorNota) < 1e-9) empate = true;
  }
  return empate ? null : melhor;
}
