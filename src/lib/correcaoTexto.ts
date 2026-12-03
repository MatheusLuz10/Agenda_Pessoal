// CORREÇÃO AUTOMÁTICA DA ESCRITA (português do Brasil, regras do Acordo
// Ortográfico em vigor). Corrige só o que é certo, sem mudar o sentido:
//   * grafias antigas: idéia → ideia, vôo → voo, lingüiça → linguiça,
//     lêem → leem, pára → para…
//   * palavras do dia a dia escritas sem acento: agua → água,
//     nao → não, preco → preço, linguica → linguiça…
//   * espaços repetidos, espaço antes de vírgula/ponto, espaço nas pontas.
// Palavras que podem estar certas sem acento (esta/está, e/é, para/pará,
// pais/país, sabia/sábia…) NÃO são mexidas. Mantém maiúsculas e minúsculas.

/** palavra escrita errado (sem acento ou na grafia antiga) → certa (minúsculas) */
const CORRECOES: Record<string, string> = {
  // --- grafia antiga (antes do Acordo Ortográfico)
  "idéia": "ideia", "idéias": "ideias", "assembléia": "assembleia", "assembléias": "assembleias",
  "européia": "europeia", "européias": "europeias", "platéia": "plateia", "geléia": "geleia", "geléias": "geleias",
  "colméia": "colmeia", "estréia": "estreia", "jóia": "joia", "jóias": "joias", "bóia": "boia", "bóias": "boias",
  "heróico": "heroico", "heróica": "heroica", "paranóico": "paranoico", "apóio": "apoio", "jibóia": "jiboia",
  "vôo": "voo", "vôos": "voos", "enjôo": "enjoo", "abençôo": "abençoo", "perdôo": "perdoo",
  "lêem": "leem", "vêem": "veem", "crêem": "creem", "dêem": "deem", "relêem": "releem", "prevêem": "preveem",
  "pára": "para", "péla": "pela", "pêlo": "pelo", "pêlos": "pelos", "pólo": "polo", "pólos": "polos",
  "lingüiça": "linguiça", "lingüiças": "linguiças", "cinqüenta": "cinquenta", "freqüente": "frequente",
  "freqüentes": "frequentes", "freqüência": "frequência", "conseqüência": "consequência", "conseqüências": "consequências",
  "tranqüilo": "tranquilo", "tranqüila": "tranquila", "seqüência": "sequência", "agüentar": "aguentar",
  "agüenta": "aguenta", "pingüim": "pinguim", "bilíngüe": "bilíngue", "eloqüente": "eloquente", "delinqüente": "delinquente",
  "argüir": "arguir", "qüinqüênio": "quinquênio", "ungüento": "unguento", "sagüi": "sagui",

  // --- produtos, cardápio e estoque
  "agua": "água", "aguas": "águas", "cafe": "café", "cafes": "cafés", "acucar": "açúcar", "acúcar": "açúcar",
  "limao": "limão", "limoes": "limões", "feijao": "feijão", "pao": "pão", "paes": "pães", "coracao": "coração",
  "coracoes": "corações", "coracaozinho": "coraçãozinho", "guarana": "guaraná", "maracuja": "maracujá",
  "linguica": "linguiça", "linguicas": "linguiças", "file": "filé", "files": "filés", "contrafile": "contrafilé",
  "medalhao": "medalhão", "medalhoes": "medalhões", "mamao": "mamão", "melao": "melão", "acai": "açaí",
  "picole": "picolé", "picoles": "picolés", "oregano": "orégano", "oleo": "óleo", "alcool": "álcool",
  "sabao": "sabão", "higienico": "higiênico", "higienicos": "higiênicos", "lampada": "lâmpada", "lampadas": "lâmpadas",
  "plastico": "plástico", "plasticos": "plásticos", "descartavel": "descartável", "descartaveis": "descartáveis",
  "liquido": "líquido", "liquidos": "líquidos", "garrafao": "garrafão", "garrafoes": "garrafões", "gas": "gás",
  "porcao": "porção", "porcoes": "porções", "refeicao": "refeição", "refeicoes": "refeições", "frances": "francês",
  "sanduiche": "sanduíche", "sanduiches": "sanduíches",   "carvao": "carvão", "isotonico": "isotônico", "isotonicos": "isotônicos", "energetico": "energético",
  "energeticos": "energéticos", "cachaca": "cachaça", "cachacas": "cachaças",   "uisque": "uísque", "rotulo": "rótulo", "rotulos": "rótulos",   "unico": "único", "unica": "única", 
  // --- palavras do dia a dia
  "nao": "não", "entao": "então", "tambem": "também", "voce": "você", "voces": "vocês", "ja": "já",
  "numero": "número", "numeros": "números", "endereco": "endereço", "enderecos": "endereços", "preco": "preço",
  "precos": "preços", "codigo": "código", "codigos": "códigos", "observacao": "observação", "observacoes": "observações",
  "informacao": "informação", "informacoes": "informações", "rapido": "rápido", "rapida": "rápida",   "cartao": "cartão", "cartoes": "cartões", "credito": "crédito", "debito": "débito", "saida": "saída", "saidas": "saídas",
  "inicio": "início", "proximo": "próximo", "proxima": "próxima", "ultimo": "último", "ultima": "última",
  "horario": "horário", "horarios": "horários", "tres": "três", "mes": "mês", "sabado": "sábado", "sabados": "sábados",
  "terca": "terça", "terca-feira": "terça-feira", "util": "útil", "uteis": "úteis", "facil": "fácil", "dificil": "difícil",
  "possivel": "possível", "disponivel": "disponível", "disponiveis": "disponíveis", "responsavel": "responsável",
  "promocao": "promoção", "promocoes": "promoções", "opcao": "opção", "opcoes": "opções", "atencao": "atenção",
  "situacao": "situação", "servico": "serviço", "servicos": "serviços", "agencia": "agência", "municipio": "município",
  "uruara": "uruará", "pagina": "página", "paginas": "páginas", "funcionario": "funcionário",
  "funcionarios": "funcionários", "salario": "salário",   "manutencao": "manutenção", "combustivel": "combustível", "veiculo": "veículo",
  "veiculos": "veículos", "transferencia": "transferência", "emprestimo": "empréstimo", "emprestimos": "empréstimos",
  "prestacao": "prestação", "prestacoes": "prestações", "comissao": "comissão", "devolucao": "devolução",
  "devolucoes": "devoluções", "reposicao": "reposição", "condicao": "condição", "condicoes": "condições",
  "comercio": "comércio", "minimo": "mínimo", "maximo": "máximo", "medio": "médio",
  "periodo": "período",   "orcamento": "orçamento", "orcamentos": "orçamentos", "almoco": "almoço", "almocos": "almoços",   "familia": "família", "saude": "saúde", "farmacia": "farmácia", "remedio": "remédio", "remedios": "remédios",
  // --- mais palavras que sempre levam acento
  "acao": "ação", "acoes": "ações", "acougue": "açougue", "acougues": "açougues", "balcao": "balcão", "balcoes": "balcões", "ate": "até", "alem": "além",
  "porem": "porém", "alguem": "alguém", "ninguem": "ninguém", "atras": "atrás", "sao": "são", "mae": "mãe", "maes": "mães",
  "irmao": "irmão", "irmaos": "irmãos", "irma": "irmã", "irmas": "irmãs", "cha": "chá", "chas": "chás", "pacoca": "paçoca",
  "pessego": "pêssego", "pessegos": "pêssegos", "parabens": "parabéns",
  "historico": "histórico", "relatorio": "relatório", "relatorios": "relatórios", "deposito": "depósito", "depositos": "depósitos",
  "conteudo": "conteúdo", "garcom": "garçom", "garcons": "garçons",
  "lagrima": "lágrima", "musica": "música", "musicas": "músicas", "copao": "copão", "copoes": "copões",
 
  // --- nomes próprios que sempre levam acento
  "jose": "josé", "joao": "joão", "andre": "andré", "antonio": "antônio", "marcia": "márcia", "patricia": "patrícia",
  "lucia": "lúcia", "julia": "júlia", "fabio": "fábio", "flavio": "flávio", "otavio": "otávio", "claudio": "cláudio",
  "sergio": "sérgio", "rogerio": "rogério", "vinicius": "vinícius", "monica": "mônica", "debora": "débora",
  "barbara": "bárbara", "vitoria": "vitória", "sebastiao": "sebastião", "simao": "simão", "estevao": "estêvão",
  "conceicao": "conceição", "assuncao": "assunção", "araujo": "araújo", "brasilia": "brasília", "belem": "belém",
  "maranhao": "maranhão",
  };

const LETRA = "A-Za-zÀ-ÖØ-öø-ÿ";
const PALAVRA = new RegExp(`[${LETRA}]+(?:-[${LETRA}]+)*`, "g");

function mesmaCaixa(original: string, certa: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return certa.toUpperCase();
  if (original[0] === original[0].toUpperCase()) return certa[0].toUpperCase() + certa.slice(1);
  return certa;
}

/**
 * Finais que SEMPRE levam acento no português do Brasil (palavras que não
 * estão na lista): vogal + "cao/coes" → "ção/ções" (educacao → educação),
 * "avel/aveis" → "ável/áveis", "ivel/iveis" → "ível/íveis", "encia/encias"
 * → "ência/ências". Só palavras com pelo menos 5 letras.
 */
function pelaRegra(p: string): string | undefined {
  if (p.length < 5) return undefined;
  if (/[aeiou]cao$/.test(p)) return p.replace(/cao$/, "ção");
  if (/[aeiou]coes$/.test(p)) return p.replace(/coes$/, "ções");
  if (/avel$/.test(p)) return p.replace(/avel$/, "ável");
  if (/aveis$/.test(p)) return p.replace(/aveis$/, "áveis");
  if (/[^a]ivel$/.test(p)) return p.replace(/ivel$/, "ível");
  if (/iveis$/.test(p)) return p.replace(/iveis$/, "íveis");
  if (/[^ê]encia$/.test(p)) return p.replace(/encia$/, "ência");
  if (/[^ê]encias$/.test(p)) return p.replace(/encias$/, "ências");
  return undefined;
}

/** Corrige uma palavra (ou devolve igual). */
export function corrigirPalavra(palavra: string): string {
  const minuscula = palavra.toLowerCase();
  let certa: string | undefined = CORRECOES[minuscula];
  // trema foi abolido: güe/güi/qüe/qüi → gue/gui/que/qui
  if (!certa && /[gq]ü[eiéí]/i.test(minuscula)) certa = minuscula.replace(/([gq])ü/gi, "$1u");
  if (!certa) certa = pelaRegra(minuscula);
  if (!certa || certa === minuscula) return palavra;
  return mesmaCaixa(palavra, certa);
}

/** Corrige as palavras do texto (sem mexer nos espaços). */
export function corrigirPalavras(texto: string): string {
  return texto.replace(PALAVRA, (palavra: string, pos: number) => (pareceCodigo(texto, pos, palavra.length) ? palavra : corrigirPalavra(palavra)));
}

/** Palavra grudada em número ou símbolo (ex.: "agua-01", "CX12", "agua_2", "site.com") é código: não mexe. */
function pareceCodigo(texto: string, pos: number, tamanho: number): boolean {
  const antes = texto.slice(Math.max(0, pos - 2), pos);
  const depois = texto.slice(pos + tamanho, pos + tamanho + 2);
  return /[0-9_@#/\\.]$|[0-9]-$/.test(antes) || /^[0-9_@#/\\]|^-[0-9]|^\.[A-Za-z0-9]/.test(depois);
}

/** Correção completa (ao sair do campo): palavras e espaços. */
export function corrigirTexto(texto: string, multilinha = false): string {
  let t = corrigirPalavras(texto);
  // texto de várias linhas: só as palavras (os espaços podem separar colunas)
  if (multilinha) return t;
  t = t.replace(/[ \t]+([,.;:!?])(?=\s|$)/g, "$1"); // "água , gelo" → "água, gelo"
  t = t.replace(/[ \t]{2,}/g, " ");
  return t.trim();
}

/**
 * Enquanto digita: ao terminar uma palavra (espaço ou pontuação), corrige a
 * palavra que acabou de ser escrita. Devolve o texto novo e onde fica o
 * cursor, ou null se não há o que corrigir.
 */
export function corrigirAoDigitar(texto: string, cursor: number): { texto: string; cursor: number } | null {
  const antes = texto.slice(0, cursor);
  const m = new RegExp(`([${LETRA}]+(?:-[${LETRA}]+)*)([\\s,.;:!?)]+)$`).exec(antes);
  if (!m) return null;
  const inicio = antes.length - m[0].length;
  const nova = pareceCodigo(antes, inicio, m[1].length) ? m[1] : corrigirPalavra(m[1]);
  if (nova === m[1]) return null;
  const novoAntes = antes.slice(0, inicio) + nova + m[2];
  return { texto: novoAntes + texto.slice(cursor), cursor: novoAntes.length };
}
