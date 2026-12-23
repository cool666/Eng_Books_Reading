// Turns a file into { title, author, chapters: [{ t, b: [['h'|'p', text]] }] }.
// Inside text \u0001 and \u0002 open and close italics.
const Books = (() => {
  const BLOCK = new Set('p div h1 h2 h3 h4 h5 h6 li ul ol dl dt dd blockquote section article header footer aside figure figcaption table tr td th pre hr body main nav title subtitle epigraph cite poem stanza v text-author annotation empty-line'.split(' '));
  const SKIP = new Set('script style head img image svg math audio video object binary'.split(' '));
  const EM = new Set(['em', 'i', 'emphasis']);

  function blocks(root) {
    const out = []; let buf = '', type = 'p';
    const flush = () => {
      const s = buf.replace(/[ \t\r\n\u00a0]+/g, ' ').replace(/ ?\u000b ?/g, '\n').replace(/\u0001\s*\u0002/g, '').trim();
      if (/[^\s\u0001\u0002]/.test(s)) out.push([type, s]);
      buf = '';
    };
    const walk = n => {
      if (n.nodeType === 3 || n.nodeType === 4) { buf += n.data; return; }
      if (n.nodeType !== 1) return;
      const tag = n.localName.toLowerCase();
      if (SKIP.has(tag)) return;
      if (tag === 'br') { buf += '\u000b'; return; }
      const block = BLOCK.has(tag), was = type, em = EM.has(tag);
      if (block) { flush(); if (/^h[1-6]$|^title$|^subtitle$/.test(tag)) type = 'h'; }
      if (em) buf += '\u0001';
      n.childNodes.forEach(walk);
      if (em) buf += '\u0002';
      if (block) { flush(); type = was; }
    };
    walk(root); flush();
    return out;
  }

  const plain = s => s.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim();
  const MAX = 45000; // characters on one screen: longer chapters are cut so that scrolling stays smooth

  function finish(book) {
    const out = [];
    for (const c of book.chapters) {
      let b = [], n = 0, part = 1;
      const cut = () => { if (b.length) out.push({ t: c.t + (part > 1 ? ` (${part})` : ''), b }); b = []; n = 0; part++; };
      for (const x of c.b) { if (n > MAX) cut(); b.push(x); n += x[1].length; }
      cut();
    }
    book.chapters = out;
    if (!out.length) throw new Error('В файле не нашлось текста. Возможно, это книга из одних картинок.');
    return book;
  }

  function decode(buf) {
    const u = new Uint8Array(buf);
    if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
    if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
    const enc = new TextDecoder('latin1').decode(u.slice(0, 200)).match(/encoding=["']([\w-]+)/i);
    if (enc) try { return new TextDecoder(enc[1]).decode(u); } catch { /* unknown name: guess below */ }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { return new TextDecoder('windows-1252').decode(u); }
  }

  const HEAD = /^(chapter|part|book|act|scene|stave|letter|canto|prologue|epilogue|introduction|preface|foreword|afterword)\b.{0,80}$|^[IVXLC]+\.?$/i;
  function txt(s, name) {
    s = s.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const gaps = (s.match(/\n[ \t]*\n/g) || []).length, lines = s.split('\n').length;
    const paras = (gaps > lines / 40 ? s.split(/\n[ \t]*\n+/) : s.split('\n')).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const chapters = []; let cur = { t: 'Начало', b: [] };
    for (const p of paras) {
      if (p.length < 90 && HEAD.test(p)) { if (cur.b.length) chapters.push(cur); cur = { t: p, b: [['h', p]] }; }
      else cur.b.push(['p', p]);
    }
    chapters.push(cur);
    return finish({ title: name, author: '', chapters });
  }

  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const all = (n, tag) => [...n.getElementsByTagNameNS('*', tag)];

  function fb2(s, name) {
    const d = xml(s);
    if (all(d, 'parsererror').length) throw new Error('Файл FB2 повреждён: не читается разметка.');
    const info = all(d, 'title-info')[0] || d, kids = (n, t) => [...n.children].filter(c => c.localName === t);
    const a = all(info, 'author')[0], chapters = [];
    const visit = sec => {
      const sub = kids(sec, 'section'), title = kids(sec, 'title')[0], t = title ? plain(title.textContent) : '';
      const own = [...sec.childNodes].filter(c => c.localName !== 'section').flatMap(c => blocks(c));
      if (own.length) chapters.push({ t: t || 'Без названия', b: own });
      sub.forEach(visit);
    };
    all(d, 'body').filter(b => !b.getAttribute('name')).forEach(visit);
    return finish({
      title: plain(all(info, 'book-title')[0]?.textContent || name),
      author: a ? ['first-name', 'last-name'].map(t => all(a, t)[0]?.textContent.trim()).filter(Boolean).join(' ') : '',
      chapters,
    });
  }

  function page(s) {
    let d = new DOMParser().parseFromString(s, 'application/xhtml+xml');
    if (d.getElementsByTagName('parsererror').length)
      d = new DOMParser().parseFromString(s.replace(/<(title|script|style|a|p|div|span|i|b|em)\b([^>]*)\/>/gi, '<$1$2></$1>'), 'text/html');
    return d;
  }

  async function epub(zip, name) {
    const read = async p => { const f = zip.file(p) || zip.file(decodeURIComponent(p)); return f ? decode(await f.async('arraybuffer')) : null; };
    const enc = await read('META-INF/encryption.xml');
    if (enc && all(xml(enc), 'EncryptedData').some(e => !/obfuscation|embedding|RC$/i.test(all(e, 'EncryptionMethod')[0]?.getAttribute('Algorithm') || '')))
      throw new Error('Книга защищена DRM: магазин разрешает открывать её только в своём приложении.');
    const opfPath = all(xml(await read('META-INF/container.xml') || ''), 'rootfile')[0]?.getAttribute('full-path');
    const opfText = opfPath && await read(opfPath);
    if (!opfText) throw new Error('Файл EPUB повреждён: нет оглавления пакета.');
    const opf = xml(opfText), join = (base, href) => new URL(href.split('#')[0], 'http://x/' + base).pathname.slice(1);
    const items = new Map(all(opf, 'item').map(i => [i.getAttribute('id'), { path: join(opfPath, i.getAttribute('href')), type: i.getAttribute('media-type') || '', nav: /\bnav\b/.test(i.getAttribute('properties') || '') }]));
    const names = new Map(), put = (p, t) => { if (t && !names.has(p)) names.set(p, t); };
    for (const it of items.values()) {
      if (it.type === 'application/x-dtbncx+xml') for (const p of all(xml(await read(it.path) || ''), 'navPoint')) {
        const src = all(p, 'content')[0]?.getAttribute('src'); if (src) put(join(it.path, src), plain(all(p, 'text')[0]?.textContent || ''));
      }
      if (it.nav) for (const l of all(page(await read(it.path) || ''), 'a')) { const h = l.getAttribute('href'); if (h) put(join(it.path, h), plain(l.textContent)); }
    }
    const chapters = [];
    for (const r of all(opf, 'itemref')) {
      const it = items.get(r.getAttribute('idref'));
      if (!it || it.nav || !/html|xml/.test(it.type)) continue;
      const s = await read(it.path); if (!s) continue;
      const b = blocks(page(s).body || page(s).documentElement); if (!b.length) continue;
      const t = names.get(decodeURIComponent(it.path)) || names.get(it.path) || plain((b.find(x => x[0] === 'h') || [])[1] || '');
      const last = chapters.at(-1);
      // A file the contents skip is the continuation of the one before it.
      if (!t && last) last.b.push(...b); else chapters.push({ t: (t || 'Начало').slice(0, 120), b });
    }
    return finish({ title: plain(all(opf, 'title')[0]?.textContent || name), author: plain(all(opf, 'creator')[0]?.textContent || ''), chapters });
  }

  let zipLib;
  const loadZip = () => zipLib ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'lib/jszip.min.js';
    s.onload = () => ok(window.JSZip);
    s.onerror = () => { zipLib = null; no(new Error('Не загрузился распаковщик книг. Проверь интернет и повтори.')); };
    document.head.append(s);
  });

  async function parse(file, progress) {
    const name = file.name.replace(/(\.fb2)?\.\w+$/i, '').replace(/_/g, ' ') || 'Без названия';
    const buf = await file.arrayBuffer(), u = new Uint8Array(buf), sig = String.fromCharCode(...u.slice(0, 5));
    if (String.fromCharCode(...u.slice(0, 1024)).includes('%PDF-')) return finish(await Pdf.parse(u, name, s => HEAD.test(s), progress));
    if (String.fromCharCode(...u.slice(60, 68)) === 'BOOKMOBI') throw new Error('Формат Kindle (MOBI/AZW) не подходит. Нужен PDF, EPUB, FB2 или TXT.');
    if (sig.startsWith('PK')) {
      const zip = await (await loadZip()).loadAsync(buf);
      if (zip.file('META-INF/container.xml')) return epub(zip, name);
      const f = Object.values(zip.files).find(f => /\.(fb2|txt)$/i.test(f.name));
      if (!f) throw new Error('В архиве нет книги EPUB, FB2 или TXT.');
      const s = decode(await f.async('arraybuffer'));
      return /\.fb2$/i.test(f.name) ? fb2(s, name) : txt(s, name);
    }
    const s = decode(buf);
    if (/<FictionBook/i.test(s.slice(0, 2000))) return fb2(s, name);
    if (/^\s*(<!doctype html|<html|<\?xml)/i.test(s)) { const d = page(s); return finish({ title: plain(d.title || name), author: '', chapters: [{ t: 'Текст', b: blocks(d.body || d.documentElement) }] }); }
    if (/\u0000/.test(s.slice(0, 4000))) throw new Error('Формат не распознан. Нужен PDF, EPUB, FB2 или TXT.');
    return txt(s, name);
  }
  return { parse, txt, plain };
})();
