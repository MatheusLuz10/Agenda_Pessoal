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
      .then((c) => c.addAll(["/", "/entregador", ...ARQUIVOS]))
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
  // (a tela do motoboy tem a própria página guardada, com o manifesto dela)
  if (req.mode === "navigate") {
    const chave = url.pathname === "/entregador" ? "/entregador" : "/";
    evento.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) caches.open(CACHE).then((c) => c.put(chave, r.clone()));
          return r;
        })
        .catch(() =>
          caches
            .match(chave, { cacheName: CACHE, ignoreVary: true })
            .then((r) => r || caches.match("/", { cacheName: CACHE, ignoreVary: true }))
            .then((r) => r || caches.match("/", { ignoreVary: true })),
        ),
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

// AVISO NA BARRA DE NOTIFICAÇÃO (0092): entrega nova para o motoboy.
self.addEventListener("push", (evento) => {
  let d = {};
  try {
    d = evento.data ? evento.data.json() : {};
  } catch {
    d = { body: evento.data ? evento.data.text() : "" };
  }
  evento.waitUntil(
    self.registration.showNotification(d.title || "DEU SEDE!", {
      body: d.body || "Tem entrega nova.",
      icon: "/icone-app-192.png",
      badge: "/icone-app-192.png",
      tag: d.tag || "entrega",
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 150, 300, 150, 300],
      data: { url: d.url || "/entregador" },
    }),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const alvo = (evento.notification.data && evento.notification.data.url) || "/entregador";
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((abertas) => {
      for (const c of abertas) {
        if (new URL(c.url).pathname === alvo && "focus" in c) return c.focus();
      }
      return self.clients.openWindow(alvo);
    }),
  );
});
