// CALCULADORA DO PDV: contas rápidas sem sair da venda.
// A conta fica guardada como texto (ex.: "12.5+3×2") com ponto como decimal;
// na tela aparece com vírgula. Faz × e ÷ antes de + e −, como no papel.
// "%" vale como calculadora de balcão: 100+20% = 120, 100−10% = 90, 50×10% = 5.

export type Operador = "+" | "−" | "×" | "÷";
export const OPERADORES: Operador[] = ["+", "−", "×", "÷"];

const ehOperador = (c: string): c is Operador => (OPERADORES as string[]).includes(c);

/** Último número digitado (o que vem depois do último operador). */
function ultimoNumero(expr: string): string {
  let i = expr.length - 1;
  while (i >= 0 && !ehOperador(expr[i])) i--;
  return expr.slice(i + 1);
}

/** Aperta uma tecla: dígito, ",", operador, "%" ou "⌫". Devolve a conta nova. */
export function teclar(expr: string, tecla: string): string {
  if (tecla === "⌫") return expr.slice(0, -1);
  const ultimo = expr.slice(-1);
  if (/^\d$/.test(tecla)) {
    if (ultimo === "%") return expr + "×" + tecla;
    // "0" sozinho vira o dígito novo (não fica "07")
    if (ultimoNumero(expr) === "0") return expr.slice(0, -1) + tecla;
    return expr + tecla;
  }
  if (tecla === ",") {
    const n = ultimoNumero(expr);
    if (n.includes(".") || n.endsWith("%")) return expr;
    return expr + (n === "" ? "0." : ".");
  }
  if (tecla === "%") {
    const n = ultimoNumero(expr);
    if (n === "" || n.endsWith("%") || n.endsWith(".")) return expr;
    return expr + "%";
  }
  if (ehOperador(tecla)) {
    if (expr === "") return tecla === "−" ? "−" : expr;
    if (expr === "−") return expr;
    // trocar de ideia: "5+" e aperta "×" vira "5×"
    if (ehOperador(ultimo)) return expr.slice(0, -1) + tecla;
    if (ultimo === ".") return expr.slice(0, -1) + tecla;
    return expr + tecla;
  }
  return expr;
}

type Parcela = { valor: number; pct: boolean };

/** Resultado da conta, ou null se ainda não dá para calcular (vazia) ou deu erro (÷ 0). */
export function calcular(expr: string): number | null {
  // operador ou vírgula pendurados no fim são ignorados ("5+" = 5)
  let e = expr;
  while (e && (ehOperador(e.slice(-1)) || e.endsWith("."))) e = e.slice(0, -1);
  if (!e) return null;

  // separa em números e operadores; "−" no começo é sinal do primeiro número
  const numeros: Parcela[] = [];
  const ops: Operador[] = [];
  let atual = "";
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (ehOperador(c) && !(i === 0 && c === "−")) {
      numeros.push(parcela(atual));
      ops.push(c);
      atual = "";
    } else {
      atual += c === "−" ? "-" : c;
    }
  }
  numeros.push(parcela(atual));
  if (numeros.some((n) => !Number.isFinite(n.valor))) return null;

  // primeiro × e ÷ (cada "termo" é um bloco de multiplicação/divisão)
  type Termo = { valor: number; pctSozinho: boolean; sinal: 1 | -1 };
  const termos: Termo[] = [];
  let termo = { valor: fator(numeros[0]), pctSozinho: numeros[0].pct, sinal: 1 as 1 | -1 };
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    const n = numeros[k + 1];
    if (op === "×" || op === "÷") {
      const f = fator(n);
      if (op === "÷" && f === 0) return null;
      termo = { ...termo, valor: op === "×" ? termo.valor * f : termo.valor / f, pctSozinho: false };
    } else {
      termos.push(termo);
      termo = { valor: fator(n), pctSozinho: n.pct, sinal: op === "+" ? 1 : -1 };
    }
  }
  termos.push(termo);

  // depois + e −; "x% somado" é x% do que já tinha (100+20% = 120)
  let total = 0;
  termos.forEach((t, idx) => {
    const v = t.pctSozinho && idx > 0 ? total * t.valor : t.valor;
    total += t.sinal * v;
  });
  // tira o "lixo" de vírgula flutuante (0,1+0,2 = 0,3)
  const arredondado = Math.round(total * 1e10) / 1e10;
  return Number.isFinite(arredondado) ? arredondado : null;
}

function parcela(texto: string): Parcela {
  const pct = texto.endsWith("%");
  const t = pct ? texto.slice(0, -1) : texto;
  return { valor: t === "" || t === "-" ? NaN : Number(t), pct };
}

function fator(p: Parcela): number {
  return p.pct ? p.valor / 100 : p.valor;
}

/** Conta como aparece na tela: vírgula no decimal e milhar com ponto. */
export function mostrarConta(expr: string): string {
  return expr.replace(/\d+(\.\d*)?/g, (n) => {
    const [int, dec] = n.split(".");
    const comMilhar = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return dec === undefined ? comMilhar : `${comMilhar},${dec}`;
  });
}

/** Resultado no formato brasileiro (até 8 casas, sem zeros sobrando). */
export function mostrarResultado(v: number): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 }).format(v);
}

/** Resultado de volta como conta, para continuar dela ("= 120" e aperta "+"). */
export function resultadoComoConta(v: number): string {
  const t = String(v);
  if (/e/i.test(t)) return v.toFixed(8).replace(/\.?0+$/, "").replace("-", "−");
  return t.replace("-", "−");
}

/** Estado da tela: a conta, a conta já fechada com "=" (fica em cima) e se deu erro. */
export type TelaCalculadora = { conta: string; anterior: string | null; erro: boolean };
export const TELA_VAZIA: TelaCalculadora = { conta: "", anterior: null, erro: false };

/** Uma tecla na tela inteira: além de teclar, trata "C" (limpa) e "=" (fecha a conta). */
export function apertar(tela: TelaCalculadora, tecla: string): TelaCalculadora {
  const { conta, anterior } = tela;
  if (tecla === "C") return TELA_VAZIA;
  if (tecla === "=") {
    if (!conta) return { ...tela, erro: false };
    const r = calcular(conta);
    if (r === null) return { ...tela, erro: true };
    return { conta: resultadoComoConta(r), anterior: conta, erro: false };
  }
  // logo depois do "=": número novo começa outra conta; operador continua do resultado
  if (anterior !== null) {
    const continua = ehOperador(tecla) || tecla === "%" || tecla === "⌫";
    return { conta: teclar(continua ? conta : "", tecla), anterior: null, erro: false };
  }
  return { conta: teclar(conta, tecla), anterior: null, erro: false };
}
