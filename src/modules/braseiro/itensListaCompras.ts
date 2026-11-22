// LISTA DE COMPRAS DO BRASEIRO (lista de produtos para pedido).
// Os itens ficam aqui no código; o que foi marcado fica guardado no aparelho
// (não usa o banco de dados).

export interface ItemCompra {
  id: string;
  nome: string;
  quantidade: string;
}

export interface GrupoCompra {
  id: string;
  titulo: string;
  itens: ItemCompra[];
}

const item = (grupo: string, n: number, nome: string, quantidade: string): ItemCompra => ({ id: `${grupo}-${n}`, nome, quantidade });

export const LISTA_COMPRAS: GrupoCompra[] = [
  {
    id: "carnes",
    titulo: "1. Carnes e proteínas",
    itens: [
      item("carnes", 1, "Acém ou miolo da panela", "5 kg"),
      item("carnes", 2, "Gordura da ponta do peito", "1 kg"),
      item("carnes", 3, "Carne bovina moída (kafta)", "2 kg"),
      item("carnes", 4, "Linguiça calabresa", "1 kg"),
      item("carnes", 5, "Linguiça toscana", "20 unidades"),
      item("carnes", 6, "Coração de frango", "3 kg"),
      item("carnes", 7, "Pernil suíno", "3 kg"),
      item("carnes", 8, "Peito de frango", "2 kg"),
      item("carnes", 9, "Meio da asa", "5 kg"),
      item("carnes", 10, "Coxa/sobrecoxa", "20 peças ou conjuntos"),
      item("carnes", 11, "Bacon fatiado (medalhões)", "1,5 kg"),
      item("carnes", 12, "Muçarela (kafta)", "500 g"),
    ],
  },
  {
    id: "secos",
    titulo: "2. Temperos secos — mixes e marinadas",
    itens: [
      item("secos", 1, "Sal refinado", "1 kg"),
      item("secos", 2, "Alho granulado", "100 g"),
      item("secos", 3, "Alho em pó", "100 g"),
      item("secos", 4, "Cebola em pó", "100 g"),
      item("secos", 5, "Creme de cebola", "1 pacote"),
      item("secos", 6, "Colorau", "100 g"),
      item("secos", 7, "Chimichurri seco", "100 g"),
      item("secos", 8, "Pimenta-do-reino", "100 g"),
      item("secos", 9, "Lemon pepper", "200 g"),
      item("secos", 10, "Alecrim seco", "1 pacote"),
      item("secos", 11, "Páprica doce", "200 g"),
      item("secos", 12, "Páprica defumada", "100 g"),
      item("secos", 13, "Cominho em pó", "1 pacote"),
      item("secos", 14, "Pimenta síria", "1 pacote"),
    ],
  },
  {
    id: "frescos",
    titulo: "3. Temperos frescos e marinadas",
    itens: [
      item("frescos", 1, "Alho fresco", "1 kg"),
      item("frescos", 2, "Cebola", "2 kg"),
      item("frescos", 3, "Mostarda", "1 kg"),
      item("frescos", 4, "Shoyu", "500 ml"),
      item("frescos", 5, "Óleo de cozinha", "2 litros"),
      item("frescos", 6, "Vinagre comum", "500 ml"),
      item("frescos", 7, "Vinagre de maçã", "500 ml"),
      item("frescos", 8, "Limão", "1 kg"),
      item("frescos", 9, "Cheiro-verde (salsinha e cebolinha)", "3 maços"),
    ],
  },
  {
    id: "baiao",
    titulo: "4. Baião e mandioca",
    itens: [
      item("baiao", 1, "Arroz branco", "2 kg"),
      item("baiao", 2, "Feijão-vermelho seco", "1 kg"),
      item("baiao", 3, "Mandioca com casca", "5 kg"),
    ],
  },
  {
    id: "farofa",
    titulo: "5. Farofa e coberturas",
    itens: [
      item("farofa", 1, "Farinha de mandioca", "3 kg"),
      item("farofa", 2, "Farinha de mandioca fina", "1 kg"),
      item("farofa", 3, "Manteiga", "500 g"),
      item("farofa", 4, "Batata palha", "1 kg"),
    ],
  },
  {
    id: "vinagrete",
    titulo: "6. Vinagrete",
    itens: [item("vinagrete", 1, "Tomate", "2 kg")],
  },
  {
    id: "molhos",
    titulo: "7. Molhos — alho, verde e barbecue",
    itens: [
      item("molhos", 1, "Maionese industrializada", "2 kg"),
      item("molhos", 2, "Creme de leite para molhos", "3 caixas de 200 g"),
      item("molhos", 3, "Ketchup", "500 g"),
      item("molhos", 4, "Açúcar mascavo", "500 g"),
      item("molhos", 5, "Molho inglês", "1 frasco"),
    ],
  },
  {
    id: "pao",
    titulo: "8. Pão de alho artesanal",
    itens: [
      item("pao", 1, "Baguete pequena", "30 unidades"),
      item("pao", 2, "Requeijão cremoso", "3 potes de 200 g"),
      item("pao", 3, "Creme de leite para pão de alho", "2 caixas de 200 g"),
    ],
  },
];

/** Texto da lista (para copiar ou mandar no WhatsApp), com [x] no que já foi marcado. */
export function textoDaLista(marcados: Set<string>, soFaltando: boolean): string {
  const linhas: string[] = ["LISTA DE COMPRAS — BRASEIRO", ""];
  for (const g of LISTA_COMPRAS) {
    const itens = g.itens.filter((i) => !soFaltando || !marcados.has(i.id));
    if (!itens.length) continue;
    linhas.push(g.titulo);
    for (const i of itens) linhas.push(`${soFaltando ? "[ ]" : marcados.has(i.id) ? "[x]" : "[ ]"} ${i.nome} — ${i.quantidade}`);
    linhas.push("");
  }
  return linhas.join("\n").trim();
}
