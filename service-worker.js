const CACHE = "credito-v7";
const FILES = ["./", "./index.html", "./engine.js", "./manifest.json", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", e => {
  // Si falta un archivo secundario, la instalación continúa.
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(new Request(f, { cache: "reload" })).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  // Solo borra copias viejas de esta app: otras apps comparten el mismo dominio.
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("credito-") && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Archivos propios: primero la red (para ver actualizaciones); sin internet, la copia guardada.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.open(CACHE).then(c => c.match(e.request).then(r => r || c.match("./index.html"))))
  );
});
