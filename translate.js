// English -> Russian on the device itself: no server, no account limits.
// The files are fetched once and then kept in this browser.
const MT = (() => {
  const FILES = { 'engine.wasm': 5174294, 'model-1.txt': 21041188, 'model-2.txt': 21041196, 'vocab.txt': 1205940 };
  const TOTAL = Object.values(FILES).reduce((a, b) => a + b), KEY = 'bergamot-enru-1';
  let state = 'off', pct = 0, starting = null, worker = null, seq = 0, onchange = () => {};
  const jobs = new Map(), done = new Map();
  const set = s => { state = s; onchange(); };

  // A tiny module that uses SIMD, which the engine needs: iPhone has it since iOS 16.4.
  const able = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } };

  const idb = new Promise(ok => {
    try {
      const r = indexedDB.open('chitalka-mt', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('f');
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); setTimeout(() => ok(null), 4000);
    } catch { ok(null); }
  });
  const req = async (mode, fn) => { const d = await idb; if (!d) return; return new Promise((ok, no) => { const q = fn(d.transaction('f', mode).objectStore('f')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };

  async function files() {
    const kept = await req('readonly', s => s.get(KEY)).catch(() => null);
    if (kept) return kept;
    let got = 0; const raw = {};
    await Promise.all(Object.keys(FILES).map(async n => {
      const r = await fetch('mt/' + n); if (!r.ok) throw new Error('net');
      const parts = [], rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; const p = Math.min(99, Math.floor(got / TOTAL * 100)); if (p !== pct) { pct = p; onchange(); } }
      const b = new Uint8Array(await new Blob(parts).arrayBuffer());
      if (b.length !== FILES[n]) throw new Error('net'); // cut short
      raw[n] = n.endsWith('.txt') ? unbase64(b) : b;
    }));
    const a = raw['model-1.txt'], z = raw['model-2.txt'], model = new Uint8Array(a.length + z.length);
    model.set(a); model.set(z, a.length);
    const out = { engine: raw['engine.wasm'].buffer, model: model.buffer, vocab: raw['vocab.txt'].buffer };
    await req('readwrite', s => s.put(out, KEY)).catch(() => {});
    return out;
  }
  // The weights travel as base64 text. Decoded straight from bytes: a string of 20 million characters would hurt a phone.
  function unbase64(b) {
    const T = new Uint8Array(128); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => T[c.charCodeAt(0)] = i);
    let n = b.length; const pad = b[n - 1] === 61 ? b[n - 2] === 61 ? 2 : 1 : 0, out = new Uint8Array(n / 4 * 3 - pad);
    for (let i = 0, o = 0; i < n; i += 4) {
      const v = T[b[i]] << 18 | T[b[i + 1]] << 12 | T[b[i + 2] & 127] << 6 | T[b[i + 3] & 127];
      out[o++] = v >> 16; out[o++] = v >> 8; out[o++] = v; // writes past the end are ignored
    }
    return out;
  }

  function send(msg, transfer, ms) {
    return new Promise((ok, no) => {
      const id = ++seq, t = setTimeout(() => { jobs.delete(id); no(new Error('timeout')); }, ms);
      jobs.set(id, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } });
      worker.postMessage({ id, ...msg }, transfer);
    });
  }
  function stop(e) { worker?.terminate(); worker = null; starting = null; for (const j of jobs.values()) j.no(e); jobs.clear(); }

  function start() {
    return starting ||= (async () => {
      if (!able()) { set('old'); throw new Error('old'); }
      pct = 0; set('load');
      const f = await files();
      worker = new Worker('mt/worker.js');
      worker.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j?.no(new Error(data.error)) : j?.ok(data.result); };
      worker.onerror = e => { stop(new Error(e.message || 'worker')); set('fail'); };
      await send({ init: f }, Object.values(f), 60000);
      set('ready');
    })().catch(e => { stop(e); if (state !== 'old') set('fail'); throw e; });
  }

  async function translate(text) {
    const src = text.replace(/\s*--\s*/g, ' — ').replace(/[ \t]+/g, ' ').trim();
    if (done.has(src)) return done.get(src);
    await start();
    let s = (await send({ text: src }, [], 40000)).trim();
    // A fragment gets a sentence's dash, capital and full stop: take them off again.
    if (!/^[-–—]/.test(src)) s = s.replace(/^[-–—]\s*/, '');
    if (/^[a-z]/.test(src)) s = s.replace(/^[А-ЯЁ](?=[а-яё\s])/, c => c.toLowerCase());
    if (!/[.!?…]["'”’)]*$/.test(src)) s = s.replace(/\.$/, '');
    done.set(src, s); return s;
  }
  // One part of a sentence as it reads there: "bank" by a river is a shore. from, to: where the part stands.
  async function inside(sent, from, to) {
    const key = sent + from + ':' + to;
    if (done.has(key)) return done.get(key);
    await start();
    const safe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\s*--\s*/g, ' — ');
    const plain = s => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const out = await send({ text: safe(sent.slice(0, from)) + '<b>' + safe(sent.slice(from, to)) + '</b>' + safe(sent.slice(to)), html: true }, [], 40000);
    const part = plain([...out.matchAll(/<b>(.*?)<\/b>/gs)].map(m => m[1]).filter(s => /[^\s<>]/.test(s)).join(' ')).replace(/^[\s.,:;!?«»"“”„—–-]+|[\s.,:;«»"“”„—–-]+$/g, '');
    const r = { part, whole: plain(out).replace(/^[-–—]\s*/, '') };
    done.set(key, r); return r;
  }
  // Is it already on the device? Then starting costs no traffic.
  const kept = () => req('readonly', s => s.count(KEY)).then(n => n > 0).catch(() => false);

  return { start, translate, inside, kept, able, mb: Math.round(TOTAL / 1e6), get state() { return state; }, get pct() { return pct; }, set onchange(f) { onchange = f; } };
})();
