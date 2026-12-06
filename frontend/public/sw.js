const CACHE_NAME = "nucleo-futsal-shell-v4";
const APP_ROOT = self.registration.scope;

async function cacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const response = await fetch(APP_ROOT, { cache: "reload" });
  if (!response.ok) throw new Error("Não foi possível obter a aplicação para cache.");
  await cache.put(APP_ROOT, response.clone());

  const html = await response.text();
  const references = [...html.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)]
    .map((match) => match[1])
    .filter((value) => !/^(?:https?:|data:|mailto:|javascript:)/i.test(value));

  const assetUrls = [...new Set(references.map((value) => new URL(value, APP_ROOT).href))]
    .filter((url) => {
      const parsed = new URL(url);
      return parsed.origin === self.location.origin &&
        parsed.href.startsWith(APP_ROOT) &&
        parsed.href !== APP_ROOT;
    });

  await Promise.all(assetUrls.map(async (url) => {
    try {
      const asset = await fetch(url, { cache: "reload" });
      if (asset.ok) await cache.put(url, asset);
    } catch {
      // A indisponibilidade pontual de um ícone opcional não deve impedir a instalação.
    }
  }));
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheAppShell());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("nucleo-futsal-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    ))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(APP_ROOT)) return;
  if (/\/(rest\/v1|auth\/v1|functions\/v1|storage\/v1)\//.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(APP_ROOT, copy));
      }
      return response;
    }).catch(async () => (await caches.match(APP_ROOT)) || Response.error()));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    });
  }));
});

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || "" }; }
  event.waitUntil(self.registration.showNotification(payload.title || "Núcleo Sporting CP CB", {
    body: payload.body || "Tens uma nova notificação da plataforma.",
    icon: new URL("icons/icon-192.png", self.registration.scope).href,
    badge: new URL("icons/icon-192.png", self.registration.scope).href,
    data: { url: payload.url || self.registration.scope },
    tag: payload.tag || undefined,
    renotify: false
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requestedUrl = event.notification.data?.url;
  const target = !requestedUrl || requestedUrl === "/" ? self.registration.scope : new URL(requestedUrl, self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if ("focus" in client) { void client.navigate(target); return client.focus(); }
    }
    return self.clients.openWindow(target);
  }));
});
