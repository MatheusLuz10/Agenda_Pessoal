import { describe, expect, it } from "vitest";
import type { EntradaNota } from "@/modules/deu-sede/data/tipos";
import { linhasDaEntrada, linhasDosItens, textoParaPdf } from "@/modules/deu-sede/domain/notaPdf";

const entrada = {
  id: "1",
  numero_formatado: "ENT-25",
  data_entrada: "2026-12-16",
  numero_nota: "68097",
  fornecedor_nome: "Armazém Mateus",
  observacoes: null,
  lista_colada: null,
  created_at: "2026-12-16T21:00:00Z",
  criado_por_nome: null,
  total: 132.39,
  itens: [
    { id: "a", produto_id: "p", produto_nome: "Cerveja Original lata 269ml", tipo_embalagem: "unidade", unidades_por_embalagem: 1, quantidade_embalagens: 15, preco_embalagem: 3.29, subtotal: 49.35 },
  ],
} as unknown as EntradaNota;

describe("PDF da nota", () => {
  it("tira caracteres que a fonte do PDF não tem", () => {
    expect(textoParaPdf("“Nota” — R$ 10…\r\n\n\n\nfim ✓")).toBe('"Nota" - R$ 10...\n\nfim');
    expect(textoParaPdf("Guaraná Açaí")).toBe("Guaraná Açaí");
  });
  it("resume a entrada em texto", () => {
    const l = linhasDaEntrada(entrada).join("\n");
    expect(l).toContain("ENT-25");
    expect(l).toContain("Armazém Mateus");
    expect(l).toContain("68097");
    expect(linhasDosItens(entrada)[0][0]).toBe("Cerveja Original lata 269ml");
  });
});
