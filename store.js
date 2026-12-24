// Books, reading places and words. Kept in this browser (IndexedDB) and copied to the cloud (cloud.js) when there is one.
// Every item is {k, t, ...}: k is its kind, t the time it changed. The newer copy wins.
const Store = (() => {
  const items = new Map(), texts = new Map(), dirty = new Set(), uploaded = new Set();
  let idb = null, cloud = null, busy = false, onchange = () => {}, state = 'local';

  const open = new Promise(ok => {
    try {
      const r = indexedDB.open('chitalka', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
      setTimeout(() => ok(null), 4000);
    } catch { ok(null); }
  });
  const req = (mode, fn) => new Promise((ok, no) => {
    if (!idb) return ok(undefined);
    try { const q = fn(idb.transaction('kv', mode).objectStore('kv')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); } catch (e) { no(e); }
  });
  const save = (k, v) => req('readwrite', s => s.put(v, k)).catch(() => {});
  const wipe = k => req('readwrite', s => s.delete(k)).catch(() => {});

  async function load() {
    idb = await open;
    const range = IDBKeyRange.bound('i:', 'i:\uffff');
    const [keys, vals] = await Promise.all([req('readonly', s => s.getAllKeys(range)), req('readonly', s => s.getAll(range))]).catch(() => [[], []]);
    (keys || []).forEach((k, i) => items.set(k.slice(2), vals[i]));
  }

  async function flush() {
    if (busy || !cloud) return;
    busy = true; set('saving');
    for (let clash = 0; dirty.size;) {
      const ids = [...dirty]; dirty.clear();
      try {
        for (const id of ids) {
          const o = items.get(id);
          if (o.k === 'book' && o.n && !o.del && !uploaded.has(id)) { const s = await text(id); if (s) await cloud.pushText(id, s); uploaded.add(id); }
        }
        await cloud.push(ids, items);
        for (const id of ids) { const o = items.get(id); if (o.k === 'book' && o.del && o.n) { uploaded.delete(id); await cloud.dropText(id, o).catch(() => {}); } }
      } catch (e) {
        ids.forEach(id => dirty.add(id));
        // Another device saved in between: take its changes and send again.
        if (e?.code === 'conflict' && clash++ < 4) try { merge(await cloud.pull()); onchange('items'); continue; } catch (x) { e = x; }
        busy = false;
        set({ quota_exceeded: 'full', auth: 'auth', missing: 'auth', denied: 'auth' }[e?.code] || 'error');
        if (state === 'error') setTimeout(flush, 30000);
        return;
      }
    }
    busy = false; set('saved');
  }
  const set = s => { state = s; onchange('state'); };

  // The newer copy of each item wins; what only this device has is sent.
  function merge(theirs) {
    for (const [id, r] of theirs) {
      const l = items.get(id);
      if (r.k === 'book' && !r.del) uploaded.add(id);
      if (!l || r.t > l.t) { items.set(id, r); save('i:' + id, r); dirty.delete(id); } else if (l.t > r.t) dirty.add(id);
    }
    for (const id of items.keys()) if (!theirs.has(id)) dirty.add(id);
  }
  async function connect() {
    const c = await Cloud.open(); if (!c) return;
    let theirs; try { theirs = await c.pull(); } catch (e) { cloudName = c; set(/auth|missing|denied/.test(e?.code) ? 'auth' : 'error'); if (state === 'error') setTimeout(() => cloud || connect(), 30000); return; }
    cloud = cloudName = c; uploaded.clear(); merge(theirs); onchange('items'); await flush();
  }
  let cloudName = null;
  function disconnect() { cloud = cloudName = null; uploaded.clear(); clearTimeout(timer); set('local'); }

  // later: keep it here now, send it with the next batch
  let timer;
  function put(id, o, later) {
    o = { ...o, t: Date.now() };
    items.set(id, o); save('i:' + id, o); dirty.add(id);
    clearTimeout(timer); timer = setTimeout(flush, later ? cloud?.pause || 4000 : 50);
    return o;
  }
  const remove = id => put(id, { ...items.get(id), del: true });

  async function addBook(id, book) {
    const s = JSON.stringify(book.chapters);
    texts.set(id, s); await save('t:' + id, s);
    put(id, { k: 'book', title: book.title.slice(0, 200), author: book.author.slice(0, 120), n: Math.ceil(s.length / 60000), added: book.added || Date.now() });
  }
  async function text(id) {
    if (texts.has(id)) return texts.get(id);
    let s = await req('readonly', o => o.get('t:' + id)).catch(() => null);
    if (!s && cloud && items.get(id)?.n) { s = await cloud.getText(id, items.get(id)); if (s) save('t:' + id, s); }
    if (s) { texts.clear(); texts.set(id, s); }
    return s || null;
  }
  const forget = id => { texts.delete(id); wipe('t:' + id); };
  const of = k => [...items].filter(([, o]) => o.k === k && !o.del).map(([id, o]) => ({ id, ...o }));

  /* one file with everything, to move the shelf to another place */
  async function dump() {
    const out = { chitalka: 1, items: Object.fromEntries([...items].filter(([, o]) => !o.del)), texts: {} };
    for (const b of of('book')) if (b.n) { const s = await text(b.id); if (s) out.texts[b.id] = s; else delete out.items[b.id]; }
    return JSON.stringify(out);
  }
  async function restore(json) {
    let d; try { d = JSON.parse(json); } catch {}
    if (d?.chitalka !== 1 || typeof d.items !== 'object') throw new Error('Это не копия читалки, или файл повреждён.');
    let n = 0;
    for (const [id, o] of Object.entries(d.items)) {
      if (!o || !/^(book|word|pos|mark|look)$/.test(o.k) || !(o.t > 0)) continue;
      const l = items.get(id); if (l && !l.del && l.t >= o.t) continue;
      if (o.k === 'book' && o.n) { if (typeof d.texts?.[id] !== 'string') continue; JSON.parse(d.texts[id]); await save('t:' + id, d.texts[id]); uploaded.delete(id); }
      const v = l?.del ? { ...o, t: Date.now() } : o;
      items.set(id, v); await save('i:' + id, v); dirty.add(id); n++;
    }
    onchange('items'); flush(); return n;
  }

  return { load, connect, disconnect, dump, restore, put, remove, addBook, text, forget, of, flush, get: id => items.get(id), get state() { return state; }, get cloud() { return cloudName; }, get memory() { return !idb; }, set onchange(f) { onchange = f; } };
})();
