// =====================================================================
// CÓPIA DE SEGURANÇA no aparelho (0109). O app baixa todas as tabelas da
// DEU SEDE! e guarda no navegador (IndexedDB), um registro por dia, para
// abrir sem internet. Refeita sozinha a cada 12 horas (ver cliente.ts).
// Ao "Sair", as cópias deste aparelho são apagadas, como o resto dos dados.
// =====================================================================
import { copiaValida, diasParaApagar, precisaDeCopia, resumir, type DadosCopia, type ResumoCopia } from "@/modules/deu-sede/domain/copiaSeguranca";
import { hojeISO } from "@/modules/deu-sede/domain/formatos";

let banco: Promise<IDBDatabase> | null = null;
function abrir(): Promise<IDBDatabase> {
  return (banco ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("deu-sede-copias", 1);
    req.onupgradeneeded = () => {
      // resumo separado dos dados: a lista abre rápido, sem ler a cópia inteira
      req.result.createObjectStore("resumos", { keyPath: ["usuario", "dia"] });
      req.result.createObjectStore("dados");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      banco = null;
      reject(req.error);
    };
  }));
}

/** Uma transação só para as duas partes: ou grava tudo, ou fica a cópia anterior. */
async function gravar(fazer: (tx: IDBTransaction) => void) {
  const db = await abrir();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["resumos", "dados"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("O aparelho não conseguiu guardar a cópia."));
    fazer(tx);
  });
}

async function ler<R>(loja: "resumos" | "dados", fazer: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const req = fazer(db.transaction(loja, "readonly").objectStore(loja));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Cópias deste login neste aparelho, a mais nova primeiro. */
export async function listarCopias(usuario: string): Promise<ResumoCopia[]> {
  const todas = await ler<ResumoCopia[]>("resumos", (s) => s.getAll());
  return todas.filter((c) => c.usuario === usuario).sort((a, b) => b.dia.localeCompare(a.dia));
}

export function abrirCopia(usuario: string, dia: string): Promise<DadosCopia | undefined> {
  return ler<DadosCopia | undefined>("dados", (s) => s.get([usuario, dia]));
}

export async function guardarCopia(usuario: string, dados: unknown, agora = new Date()): Promise<ResumoCopia> {
  if (!copiaValida(dados)) throw new Error("A cópia veio incompleta e não foi guardada. A anterior continua no aparelho.");
  const resumo = resumir(dados, hojeISO(agora), agora.getTime(), usuario);
  const outras = (await listarCopias(usuario)).map((c) => c.dia).filter((d) => d !== resumo.dia);
  await gravar((tx) => {
    tx.objectStore("dados").put(dados, [usuario, resumo.dia]);
    tx.objectStore("resumos").put(resumo);
    for (const dia of diasParaApagar([resumo.dia, ...outras])) {
      tx.objectStore("dados").delete([usuario, dia]);
      tx.objectStore("resumos").delete([usuario, dia]);
    }
  });
  // pede ao navegador para não apagar a cópia quando faltar espaço
  void navigator.storage?.persist?.().catch(() => undefined);
  avisar();
  return resumo;
}

export async function precisaCopiar(usuario: string): Promise<boolean> {
  return precisaDeCopia((await listarCopias(usuario))[0]?.em ?? null, Date.now());
}

export async function apagarCopias() {
  if (typeof indexedDB === "undefined") return;
  await gravar((tx) => {
    tx.objectStore("dados").clear();
    tx.objectStore("resumos").clear();
  });
  avisar();
}

// a tela aberta fica sabendo quando a cópia automática termina
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
export function aoMudarCopias(f: () => void) {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
}
