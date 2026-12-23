// PDF -> flowing text. A PDF stores only positioned scraps of text, so lines, paragraphs,
// headings and chapters are rebuilt from coordinates, and page headers and numbers dropped.
const Pdf = (() => {
  let lib;
  const load = () => lib ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'lib/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => { lib = null; no(new Error('Не загрузился модуль PDF. Проверь интернет и повтори.')); };
    document.head.append(s);
  });

  const clean = s => s.replace(/[\ufb00-\ufb06]/g, c => c.normalize('NFKC')).replace(/\u00ad/g, '').replace(/[\u0000-\u001f]/g, ' ');
  const mode = (list, weight = () => 1) => {
    const m = new Map(); let best, top = 0;
    for (const [v, x] of list) { const n = (m.get(v) || 0) + weight(x); m.set(v, n); if (n > top) { top = n; best = v; } }
    return best;
  };

  function linesOf(items, page, view) {
    const out = []; let l = null;
    for (const it of items) {
      if (!('str' in it)) continue;
      const [a, b, , , x, y] = it.transform, h = Math.hypot(a, b) || it.height;
      if (!it.str.trim()) { if (l && it.str && !l.s.endsWith(' ')) l.s += ' '; continue; }
      if (Math.abs(b) > Math.abs(a) * .2) continue; // rotated: a watermark or a side note
      const s = clean(it.str), back = l && x < l.x1 - 2 * l.h;
      if (!l || back || x > l.x1 + 6 * l.h || Math.abs(y - l.y) > .55 * Math.max(h, l.h)) out.push(l = { s: '', x0: x, x1: x, y, h, page, big: 0 });
      else if (x - l.x1 > .16 * h && !l.s.endsWith(' ')) l.s += ' ';
      if (s.length > l.big) { l.big = s.length; l.h = h; }
      l.s += s; l.x1 = x + it.width;
    }
    for (const x of out) { x.s = x.s.replace(/\s+/g, ' ').trim(); x.pos = (x.y - view[1]) / (view[3] - view[1]); }
    // A drop cap is a line of one huge letter: give it back to its word.
    return out.filter((x, i) => {
      const n = out[i + 1];
      if (/^["“‘']?[A-Z]$/.test(x.s) && n && x.h > n.h * 1.6) { n.s = x.s + n.s; n.x0 = x.x0; return false; }
      return x.s;
    });
  }

  function dropRunning(pages) {
    const key = l => l.s.toLowerCase().replace(/\d+|\b[ivxlc]+\b/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim();
    const edge = l => l.pos > .88 || l.pos < .12, seen = new Map();
    for (const p of pages) for (const k of new Set(p.filter(edge).map(key))) seen.set(k, (seen.get(k) || 0) + 1);
    const often = Math.max(3, pages.length * .04);
    return pages.map(p => p.filter(l => !edge(l) || !(/^\W*(\d+|[ivxlc]+)\W*$/i.test(l.s) || seen.get(key(l)) >= often)));
  }

  function join(a, b) {
    a = a.replace(/\u2010$/, '-');
    if (/[a-z]-$/i.test(a) && /^[a-z]/.test(b)) {
      const l = a.match(/([A-Za-z]+)-$/)[1].toLowerCase(), r = b.match(/^[a-z]+/)[0];
      const keep = typeof Dict !== 'undefined' && Dict.words.has(l + '-' + r) && !Dict.words.has(l + r);
      return (keep ? a : a.slice(0, -1)) + b;
    }
    return /[—–-]$/.test(a) ? a + b : a + ' ' + b;
  }

  function paragraphs(pages) {
    const all = pages.flat(); if (!all.length) return [];
    const body = mode(all.map(l => [Math.round(l.h * 2) / 2, l]), l => l.s.length);
    const main = all.filter(l => Math.abs(l.h - body) < 1);
    const widths = main.map(l => l.x1 - l.x0).sort((a, b) => a - b), full = widths[Math.floor(widths.length * .8)] || 1;
    const gaps = []; for (const p of pages) p.forEach((l, i) => { const d = i && p[i - 1].y - l.y; if (d > body * .8 && d < body * 3) gaps.push([Math.round(d * 2) / 2, l]); });
    const step = mode(gaps) || body * 1.3;
    const out = []; let cur = null, prev = null;
    for (const p of pages) {
      const n = new Map(); for (const l of p) { const k = Math.round(l.x0 / 2) * 2; n.set(k, (n.get(k) || 0) + 1); }
      const lefts = [];
      for (const [k] of [...n].filter(([, c]) => c >= Math.max(2, p.length * .1)).sort((a, b) => a[0] - b[0])) if (!lefts.length || k - lefts.at(-1) > full * .7) lefts.push(k);
      for (const l of p) {
        l.left = lefts.filter(k => k <= l.x0 + 2).at(-1) ?? l.x0;
        const head = l.h > body * 1.15 && l.s.length < 140 && /\p{L}/u.test(l.s);
        let fresh = !cur || head !== (cur.type === 'h');
        if (!fresh && head) fresh = Math.abs(l.h - prev.h) > 1 || prev.page !== l.page || prev.y - l.y > l.h * 2.2;
        if (!fresh && !head) {
          const ends = /[.!?:…]["'”’)\]]*$|["”’]$/.test(prev.s), same = prev.page === l.page && prev.y > l.y;
          const indent = l.x0 - l.left > body * .7, prevIndent = prev.x0 - prev.left > body * .7;
          if (same && prev.y - l.y > step * 1.35) fresh = true;
          else if (indent && !(prevIndent && Math.abs(prev.x0 - l.x0) < 2 && !ends)) fresh = true;
          else if (ends && prev.x1 - prev.left < full * .85) fresh = true;
          else if (Math.abs(l.h - prev.h) > 1.6) fresh = true;
        }
        if (fresh) out.push(cur = { type: head ? 'h' : 'p', s: l.s, page: l.page });
        else cur.s = join(cur.s, l.s);
        prev = l;
      }
    }
    return out;
  }

  async function marks(doc) {
    let top = await doc.getOutline().catch(() => null) || [];
    if (top.length < 3) top = top.flatMap(o => [o, ...(o.items || [])]);
    const out = [];
    for (const o of top) try {
      const d = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
      if (d) out.push({ t: clean(o.title).trim(), page: typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0]) });
    } catch { /* a dead link in the contents */ }
    return out;
  }

  const letters = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');
  function chapters(paras, outline, count, isHead) {
    let cuts = []; // [index of the first paragraph, title]
    if (outline.length > 1) {
      let from = 0;
      for (const m of outline) {
        const t = letters(m.t).slice(0, 24);
        let i = paras.findIndex((p, k) => k >= from && p.page === m.page && t && letters(p.s).startsWith(t));
        if (i < 0) i = paras.findIndex((p, k) => k >= from && p.page >= m.page);
        if (i >= 0 && (!cuts.length || i > cuts.at(-1)[0])) { cuts.push([i, m.t || 'Без названия']); from = i; }
      }
    }
    if (cuts.length < 2) cuts = paras.flatMap((p, i) => p.s.length < 90 && isHead(p.s) ? [[i, p.s]] : []);
    if (cuts.length < 2) cuts = paras.flatMap((p, i) => p.type === 'h' && paras[i - 1]?.type !== 'h' ? [[i, p.s]] : []);
    if (cuts.length < 2 || cuts.length > count * 1.5) {
      cuts = []; for (let a = 0; a < count; a += 20) { const i = paras.findIndex(p => p.page >= a); if (i >= 0 && cuts.at(-1)?.[0] !== i) cuts.push([i, `Страницы ${a + 1}–${Math.min(count, a + 20)}`]); }
    }
    if (cuts[0]?.[0] > 0) cuts.unshift([0, 'Начало']);
    return cuts.map(([i, t], k) => ({ t: t.slice(0, 120), b: paras.slice(i, cuts[k + 1]?.[0]).map((p, j) => [p.type === 'h' || (j === 0 && letters(p.s) === letters(t)) ? 'h' : 'p', p.s]) }));
  }

  async function parse(data, name, isHead, progress = () => {}) {
    const js = await load();
    const task = js.getDocument({ data, isEvalSupported: false, disableFontFace: true, verbosity: 0 });
    let doc;
    try { doc = await task.promise; } catch (e) {
      throw new Error(e?.name === 'PasswordException' ? 'PDF закрыт паролем. Сними пароль и добавь снова.' : 'PDF повреждён или не читается.');
    }
    try {
      const pages = []; let chars = 0;
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i), t = await p.getTextContent();
        const l = linesOf(t.items, i - 1, p.view); pages.push(l); chars += l.reduce((n, x) => n + x.s.length, 0); p.cleanup();
        if (i % 5 === 0 || i === doc.numPages) progress(i, doc.numPages);
      }
      if (chars < Math.min(400, doc.numPages * 40)) throw new Error('В этом PDF нет текста, только картинки (скан). Перевод по нажатию невозможен: нужна версия с распознанным текстом.');
      const paras = paragraphs(dropRunning(pages)), info = (await doc.getMetadata().catch(() => null))?.info || {};
      const title = clean(info.Title || '').trim(), junk = /^(untitled|microsoft word|document|title)|\.(docx?|indd|tex|qxd|pdf)$/i;
      return { title: title.length > 2 && !junk.test(title) ? title : name, author: clean(info.Author || '').trim(), chapters: chapters(paras, await marks(doc), doc.numPages, isHead) };
    } finally { task.destroy(); }
  }
  return { parse };
})();
