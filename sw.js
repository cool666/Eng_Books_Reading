// Keeps the reader working without a network. The translator's big files are kept by the page itself.
const V = 'chitalka-c80ea6e777', FONTS = 'chitalka-fonts', FILES = ["./", "alice.txt", "app.js", "books.js", "cloud.js", "deepl.js", "icon-180.png", "icon-192.png", "icon-512.png", "lookup.js", "manifest.webmanifest", "offline.js", "pdf-import.js", "store.js", "translate.js", "dict/capital-2.json", "dict/capital.json", "dict/dict-1.json", "dict/dict-2.json", "dict/dict-3.json", "dict/forms.json", "dict/idioms.json", "dict/phrasal.json", "lib/jszip.min.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "mt/bergamot.js", "mt/worker.js"];
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(V);
  for (const f of FILES) { const r = await fetch(f, { cache: 'reload' }); if (!r.ok) throw new Error(f); await c.put(f, r); }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('chitalka-') && k !== V && k !== FONTS) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith((async () => {
    const c = await caches.open(V);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request);
  })());
  else if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith((async () => {
    const c = await caches.open(FONTS), hit = await c.match(e.request); if (hit) return hit;
    const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r;
  })());
});
