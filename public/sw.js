/* Service worker بسيط: يخزّن الواجهة فقط، ولا يخزّن أي بيانات API */
const CACHE = "golden-v4";
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(["/", "/css/app.css", "/logo.webp"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => { const u = new URL(e.request.url); if (e.request.method !== "GET" || u.pathname.startsWith("/api/") || u.origin !== location.origin) return; e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); });
