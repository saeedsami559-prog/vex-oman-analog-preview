// Offline support for Oman Analog Explorer.
// - The page itself (navigations): network first, so a new deploy shows up at once; the cached copy only offline.
// - Hashed build files (assets/*): cache first; their names change on every build, so they never go stale.
// - Data, atlases and images (data/, grid/, layers/, photos/, brand/, pitch/): stale-while-revalidate, so the
//   site works on weak Wi-Fi and still picks up new data in the background.
// - Never cached: the API (api/), other sites (map tiles, fonts), anything that is not a GET.
const VERSION = 'v2';
const PAGES = `vex-pages-${VERSION}`;
const ASSETS = `vex-assets-${VERSION}`;
const DATA = `vex-data-${VERSION}`;

// Field check mode (#/field) must open with no network: at install, cache every file listed in
// field-precache.json (written at build time by vite.config.ts). The page checks the cache itself before it
// says "ready offline".
async function precacheField() {
  const res = await fetch('./field-precache.json', { cache: 'no-cache' });
  if (!res.ok) return;
  const list = await res.clone().json();
  await (await caches.open(DATA)).put('./field-precache.json', res);
  const pick = (f) => (f === 'index.html' ? PAGES : f.startsWith('assets/') ? ASSETS : DATA);
  for (const f of list.files || []) {
    const c = await caches.open(pick(f));
    if (!(await c.match('./' + f))) await c.add('./' + f);
  }
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    await caches.open(PAGES).then((c) => c.addAll(['./', './index.html'])).catch(() => undefined);
    await precacheField().catch(() => undefined);
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = [PAGES, ASSETS, DATA];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => {
      const copy = r.clone();
      caches.open(PAGES).then((c) => c.put('./index.html', copy)).catch(() => undefined);
      return r;
    }).catch(() => caches.match('./index.html').then((r) => r || Response.error())));
    return;
  }
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(ASSETS).then((c) => c.put(req, copy)); }
      return r;
    })));
    return;
  }
  if (/\/(data|grid|layers|photos|brand|pitch)\//.test(url.pathname) || url.pathname.endsWith('sw.js') === false && /\.(png|jpg|json|bin|webp|svg)$/.test(url.pathname)) {
    e.respondWith(caches.open(DATA).then(async (c) => {
      const hit = await c.match(req);
      const fresh = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || fresh;
    }));
  }
});
