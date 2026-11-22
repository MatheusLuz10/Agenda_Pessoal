// Service worker do app: guarda os arquivos do app no aparelho para ele
// ABRIR SEM INTERNET. Gerado no build (vite.config.ts) a partir deste
// modelo, com a lista dos arquivos e a versão. Os dados (vendas, estoque…)
// ficam por conta do modo offline do DEU SEDE! (src/modules/deu-sede/data/offline.ts).
const VERSAO = "__VERSAO__";
const ARQUIVOS = __ARQUIVOS__;
const CACHE = "app-" + VERSAO;

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(["/", ...ARQUIVOS]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith("app-") && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const req = evento.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // só os arquivos do próprio app (o Supabase passa direto)
  if (url.origin !== self.location.origin) return;

  // páginas: tenta a internet; sem ela, abre o app guardado
  if (req.mode === "navigate") {
    evento.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) caches.open(CACHE).then((c) => c.put("/", r.clone()));
          return r;
        })
        .catch(() => caches.match("/", { cacheName: CACHE, ignoreVary: true }).then((r) => r || caches.match("/", { ignoreVary: true }))),
    );
    return;
  }

  // arquivos do app (com nome que muda a cada versão): do aparelho primeiro
  // ignoreVary: o servidor manda "Vary" (ex.: Origin), e um arquivo guardado
  // na instalação não bateria com o pedido de um módulo — sem internet a
  // tela ficava em branco. Os arquivos têm a versão no nome: pode ignorar.
  evento.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (guardado) =>
        guardado ||
        fetch(req).then((r) => {
          if (r.ok && url.pathname.startsWith("/assets/")) {
            const copia = r.clone();
            caches.open(CACHE).then((c) => c.put(req, copia));
          }
          return r;
        }),
    ),
  );
});
