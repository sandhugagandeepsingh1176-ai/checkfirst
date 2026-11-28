/// <reference lib="webworker" />
// Offline service worker (no Workbox): precache the app shell, rule packs are bundled in JS,
// official lists use stale-while-revalidate. Never caches Firebase/API traffic.
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };

const manifest = self.__WB_MANIFEST;
const VERSION = manifest.map((e) => e.revision ?? e.url).join('|').length.toString(36) + manifest.length;
const SHELL = `cf-shell-${VERSION}`;
const DATA = 'cf-data-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(manifest.map((m) => new URL(m.url, self.registration.scope).href))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Firebase, AI, reCAPTCHA: always network

  if (url.pathname.startsWith('/data/')) {
    e.respondWith(caches.open(DATA).then(async (c) => {
      const cached = await c.match(req);
      const fresh = fetch(req).then((r) => { if (r.ok) void c.put(req, r.clone()); return r; }).catch(() => cached ?? Response.error());
      return cached ?? fresh;
    }));
    return;
  }

  if (req.mode === 'navigate') {
    // Network first so updates land; offline falls back to the cached page.
    const page = url.pathname.startsWith('/dashboard') ? '/dashboard.html' : '/index.html';
    e.respondWith(fetch(req).catch(async () => (await caches.match(page)) ?? Response.error()));
    return;
  }

  e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
});
