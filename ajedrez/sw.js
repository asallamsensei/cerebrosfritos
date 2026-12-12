const VERSION = "casilla-1.1.0";
const prefix =
  "casilla-offline:" + new URL(self.registration.scope).pathname + ":";
const name = prefix + VERSION;
const scope = new URL(self.registration.scope);
const at = (p) => new URL(p, scope).href;
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const r = await fetch(at("offline-files.json"), { cache: "reload" });
      if (!r.ok) throw Error("No se pudo abrir el catálogo");
      const { files } = await r.clone().json();
      const cache = await caches.open(name);
      await cache.addAll(
        [...files, "sw.js"].map((p) => new Request(at(p), { cache: "reload" })),
      );
      await cache.put(at("offline-files.json"), r);
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== name) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data === "offline-status")
    event.waitUntil(
      (async () => {
        const cache = await caches.open(name);
        const ok = await cache.match(at("offline-files.json"));
        event.ports[0]?.postMessage(ok ? "ready" : "pending");
      })(),
    );
});
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== scope.origin ||
    !url.pathname.startsWith(scope.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(name);
      if (
        req.mode === "navigate" &&
        (url.pathname === scope.pathname ||
          url.pathname === scope.pathname + "index.html")
      ) {
        const page = await cache.match(at("index.html"));
        if (page) return page;
      }
      return (await cache.match(req)) || fetch(req);
    })(),
  );
});
