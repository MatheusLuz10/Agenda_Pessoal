import { describe, expect, it } from "vitest";
import { corrigirAoDigitar, corrigirTexto } from "./correcaoTexto";

describe("correção automática da escrita", () => {
  it("grafia antiga vira a atual (Acordo Ortográfico)", () => {
    expect(corrigirTexto("Tive uma idéia para o vôo")).toBe("Tive uma ideia para o voo");
    expect(corrigirTexto("Lingüiça toscana")).toBe("Linguiça toscana");
    expect(corrigirTexto("cinqüenta e cinco")).toBe("cinquenta e cinco");
    expect(corrigirTexto("Eles lêem e vêem")).toBe("Eles leem e veem");
  });
  it("põe o acento que faltou, mantendo maiúsculas", () => {
    expect(corrigirTexto("Agua mineral sem gas")).toBe("Água mineral sem gás");
    expect(corrigirTexto("AGUA MINERAL")).toBe("ÁGUA MINERAL");
    expect(corrigirTexto("pao de alho e coracao")).toBe("pão de alho e coração");
    expect(corrigirTexto("nao tem preco")).toBe("não tem preço");
  });
  it("não mexe em palavra que pode estar certa sem acento", () => {
    expect(corrigirTexto("esta caixa e para o pais")).toBe("esta caixa e para o pais");
  });
  it("arruma os espaços", () => {
    expect(corrigirTexto("  água ,  gelo   e carvão . ")).toBe("água, gelo e carvão.");
    expect(corrigirTexto("agua\t12\t 3,50\npao  2", true)).toBe("água\t12\t 3,50\npão  2");
  });
  it("não estraga códigos, números e nomes", () => {
    expect(corrigirTexto("CX-0012 Brahma 350ml")).toBe("CX-0012 Brahma 350ml");
    expect(corrigirTexto("Müller")).toBe("Müller");
    expect(corrigirTexto("agua-01 agua_2 pao3 www.agua.com")).toBe("agua-01 agua_2 pao3 www.agua.com");
    expect(corrigirTexto("agua 500ml, pao.")).toBe("água 500ml, pão.");
  });
  it("corrige a palavra ao terminar de digitar", () => {
    expect(corrigirAoDigitar("agua ", 5)).toEqual({ texto: "água ", cursor: 5 });
    expect(corrigirAoDigitar("pao, mais", 4)).toEqual({ texto: "pão, mais", cursor: 4 });
    expect(corrigirAoDigitar("agu", 3)).toBeNull();
    expect(corrigirAoDigitar("gelo ", 5)).toBeNull();
  });
  it("finais que sempre levam acento (regra), sem estragar o que já está certo", () => {
    expect(corrigirTexto("educacao alimentacao informacoes")).toBe("educação alimentação informações");
    expect(corrigirTexto("agradavel nivel responsaveis possiveis")).toBe("agradável nível responsáveis possíveis");
    expect(corrigirTexto("experiencia frequencias")).toBe("experiência frequências");
    expect(corrigirTexto("balcao Acougue Sao Paulo jose")).toBe("balcão Açougue São Paulo josé");
    expect(corrigirTexto("pastel coca cola cerveja gelada")).toBe("pastel coca cola cerveja gelada");
    expect(corrigirTexto("ACAO")).toBe("AÇÃO");
  });
});
