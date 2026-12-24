{
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const k in props) k in n && k !== 'style' ? n[k] = props[k] : n.setAttribute(k, props[k]);
  n.append(...kids.filter(x => x != null && x !== false)); return n;
};
const memo = { get(k, d) { try { return localStorage.getItem('ch-' + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('ch-' + k, v); } catch { /* private mode */ } } };
const plural = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c}`;

/* toast */
let toastT;
function toast(msg, act, fn, ms = 6000) {
  const [s, b] = $('toast').children;
  s.textContent = msg; b.hidden = !act; b.textContent = act || ''; b.onclick = () => { $('toast').hidden = true; fn?.(); };
  $('toast').hidden = false; clearTimeout(toastT); if (ms) toastT = setTimeout(() => $('toast').hidden = true, ms);
}

/* dictionary */
let dictState = 'load', dictPct = 0, dictWait;
async function loadDict() {
  dictState = 'load';
  const sizes = { 'dict-1': 1999929, 'dict-2': 1999983, 'dict-3': 1952357 }, total = 5952269; let got = 0;
  const grab = async (name, count) => {
    const r = await fetch(`dict/${name}.json`); if (!r.ok) throw new Error(r.status);
    if (!count || !r.body) { const j = await r.json(); got += sizes[name] || 0; return j; }
    const rd = r.body.getReader(), dec = new TextDecoder(); let s = '';
    for (;;) { const { done, value } = await rd.read(); if (done) break; s += dec.decode(value, { stream: true }); got += value.length; dictPct = Math.min(99, Math.round(got / total * 100)); }
    return JSON.parse(s + dec.decode());
  };
  try {
    const [f, ph, id, ...d] = await Promise.all([grab('forms'), grab('phrasal'), grab('idioms'), ...Object.keys(sizes).map(n => grab(n, true))]);
    Dict.add(Dict.forms, f); Dict.add(Dict.phrasal, ph); Dict.addIdioms(id); d.forEach(x => Dict.add(Dict.words, x));
    dictState = 'ok';
    for (const n of ['capital', 'capital-2']) grab(n).then(x => Dict.add(Dict.names, x)).catch(() => {});
  } catch { dictState = 'fail'; }
}
const startDict = () => dictWait = loadDict();

/* shelf */
const ALICE = { id: 'alice', title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', added: 0 };
const COLORS = ['#e8551a', '#1c5fa8', '#c4224e', '#14756f', '#7a3f98', '#a8640a'];
const color = s => COLORS[s === 'alice' ? 1 : [...s].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) % COLORS.length];
const books = () => {
  const b = Store.of('book').filter(x => x.id !== 'alice');
  if (!Store.get('alice')?.del) b.push(ALICE);
  const at = x => Math.max(Store.get('p-' + x.id)?.t || 0, x.added);
  return b.sort((x, y) => at(y) - at(x));
};
const pct = id => Store.get('p-' + id)?.pct || 0;
let editing = false;

const cover = b => el('button', { className: 'cover', style: `--c:${color(b.id)}`, onclick: () => openBook(b), 'aria-label': `Читать: ${b.title}` },
  el('span'), el('span', { className: 'mid' }, el('b', { textContent: b.title }), b.author && el('small', { textContent: b.author })),
  el('span', { className: 'pc', textContent: pct(b.id) ? pct(b.id) + '%' : '' }));

function shelf() {
  const all = books(), [first, ...rest] = all;
  $('now').replaceChildren(...first ? [cover(first), el('div', {},
    el('h1', { textContent: first.title }), el('p', { textContent: first.author || '' }),
    pct(first.id) > 0 && el('div', { className: 'bar', title: pct(first.id) + '%' }, el('i', { style: `width:${pct(first.id)}%` })),
    el('button', { className: 'btn', style: 'background:var(--onband);color:var(--band)', textContent: Store.get('p-' + first.id) ? 'Продолжить' : 'Читать', onclick: () => openBook(first) }))]
    : [el('div', { style: 'grid-column:1/-1' }, el('h1', { textContent: 'Полка пуста' }), el('p', { textContent: 'Добавь книгу с телефона, из iCloud или вставь текст.' }))]);
  $('grid').replaceChildren(...(editing ? all : rest).map(b => el('div', {}, cover(b), editing && el('button', { className: 'del line', textContent: 'Удалить', onclick: () => drop(b) }))));
  $('edit').textContent = editing ? 'Готово' : 'Изменить'; $('edit').hidden = !all.length;
  sync(); offer();
}
function sync() {
  $('sync').textContent = { local: Store.memory ? 'Браузер не даёт сохранять: книги пропадут после закрытия.' : 'Книги и слова хранятся на этом устройстве.', saving: `Сохраняю копию: ${Store.cloud?.name}…`, saved: `Книги и слова сохранены ${Store.cloud?.where}.`, error: `Копия (${Store.cloud?.name}) не сохранилась. Повторю позже, на устройстве всё цело.`, full: 'Место в аккаунте закончилось: удали прочитанные книги.', auth: 'GitHub больше не принимает ключ. Подключи его заново, на устройстве всё цело.' }[Store.state];
  $('gh').hidden = Cloud.inClaude; $('gh').textContent = !Cloud.linked() ? 'Копия в GitHub' : Store.state === 'auth' ? 'Обновить ключ GitHub' : 'Отключить GitHub';
}
function drop(b) {
  const old = Store.get(b.id);
  Store.put(b.id, b.id === 'alice' ? { k: 'book', del: true } : { ...old, del: true });
  shelf();
  const t = setTimeout(() => { Store.forget(b.id); marksOf(b.id).forEach(m => Store.remove(m.id)); }, 7000);
  toast(`«${b.title}» удалена`, 'Вернуть', async () => {
    clearTimeout(t);
    if (b.id === 'alice') Store.put('alice', { k: 'book' });
    else { const s = await Store.text(b.id); if (s) await Store.addBook(b.id, { title: b.title, author: b.author, chapters: JSON.parse(s) }); }
    shelf();
  });
}
const newId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

$('file').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; const bad = [];
  for (const f of files) {
    if (/\.json$/i.test(f.name)) {
      try { const n = await Store.restore(await f.text()); toast(n ? 'Полка восстановлена' : 'В копии нет ничего нового'); } catch (x) { bad.push(`${f.name}: ${x.message}`); }
      if (files.length === 1 && !bad.length) { shelf(); return; }
      continue;
    }
    toast(`Открываю «${f.name}»…`, '', null, 0);
    try { await Store.addBook(newId(), await Books.parse(f, (i, n) => toast(`Разбираю PDF: страница ${i} из ${n}`, '', null, 0))); } catch (x) { bad.push(`${f.name}: ${x.message}`); }
    shelf();
  }
  if (bad.length) toast(bad.join(' '), 'Понятно', null, 0);
  else if (files.length) toast(files.length > 1 ? `Добавлено: ${plural(files.length, 'книга', 'книги', 'книг')}` : 'Книга на полке');
};
/* a copy of the shelf as a file, and the copy in GitHub */
let downloads = null;
if (Cloud.inClaude) window.claude.use('downloads').then(d => { downloads = d; $('bk').hidden = !d; }).catch(() => {}); else $('bk').hidden = false;
$('bk').onclick = async () => {
  const filename = `chitalka-${new Date().toISOString().slice(0, 10)}.json`, blob = new Blob([await Store.dump()], { type: 'application/json' });
  try {
    if (downloads) await downloads.save({ filename, data: blob });
    else {
      const f = new File([blob], filename, { type: 'application/json' });
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
      else { const a = el('a', { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    }
  } catch (e) { if (e?.name !== 'AbortError' && !/declin|cancel/.test(e?.code || '')) toast('Файл не сохранился. Повтори ещё раз.', 'Понятно', null, 0); }
};
$('gh').onclick = () => {
  if (!Cloud.linked() || Store.state === 'auth') { $('gerr').hidden = true; $('git').showModal(); return; }
  Cloud.unlink(); Store.disconnect(); sync(); toast('GitHub отключён. Книги остались и здесь, и там.');
};
$('gok').onclick = async () => {
  const repo = $('grepo').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/?$/, ''), token = $('gtoken').value.trim();
  const say = s => { $('gerr').textContent = s; $('gerr').hidden = !s; };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return say('Имя хранилища пишется так: твоё-имя/chitalka-data');
  if (!token) return say('Вставь ключ.');
  $('gok').disabled = true; $('gok').textContent = 'Проверяю…'; say('');
  try { await Cloud.link(repo, token); Store.disconnect(); $('gtoken').value = ''; $('git').close(); Store.connect(); toast('GitHub подключён. Копирую полку…'); }
  catch (e) { say(Cloud.why(e)); }
  $('gok').disabled = false; $('gok').textContent = 'Подключить';
};
$('paste').onclick = () => $('new').showModal();
$('nadd').onclick = async () => {
  const s = $('ntext').value.trim(); if (!s) { $('ntext').focus(); return; }
  await Store.addBook(newId(), Books.txt(s, $('ntitle').value.trim() || Books.plain(s).slice(0, 48)));
  $('ntext').value = $('ntitle').value = ''; $('new').close(); shelf(); toast('Текст на полке');
};
$('edit').onclick = () => { editing = !editing; shelf(); };

/* words */
const wordId = w => 'w-' + [...w.toLowerCase()].map(c => /[a-z0-9-]/.test(c) ? c : '_' + c.codePointAt(0).toString(16)).join('').replace(/^(.{160}).{21,}$/, (s, a) => a + '-' + [...s].reduce((h, c) => h * 31 + c.charCodeAt(0) >>> 0, 7).toString(36));
function wordsView() {
  const all = Store.of('word').sort((a, b) => b.at - a.at);
  $('wtitle').textContent = all.length ? plural(all.length, 'слово', 'слова', 'слов') : 'Пока ни одного слова';
  $('wacts').hidden = !all.length;
  $('list').className = $('quiz').checked ? 'hide' : '';
  $('list').replaceChildren(...all.length ? all.map(w => el('div', { className: 'row' },
    el('b', { textContent: w.w, lang: 'en' }), el('p', { className: 'tr', textContent: w.tr, onclick: e => e.target.classList.toggle('open') }),
    el('p', { className: 'ctx', lang: 'en', textContent: w.ctx }),
    el('button', { className: 'bare', textContent: 'Удалить', onclick: () => { const o = Store.get(w.id); Store.remove(w.id); wordsView(); toast(`${w.w} удалено`, 'Вернуть', () => { Store.put(w.id, o); wordsView(); }); } })))
    : [el('p', { textContent: 'Нажми на слово в книге или выдели фразу, затем «Запомнить». Она появится здесь вместе с предложением.' })]);
}
$('quiz').onchange = wordsView;
$('copy').onclick = async () => {
  const s = Store.of('word').sort((a, b) => b.at - a.at).map(w => [w.w, w.tr, w.ctx].map(x => x.replace(/\s+/g, ' ')).join('\t')).join('\n');
  try { await navigator.clipboard.writeText(s); toast('Скопировано. Список подходит для импорта в Anki.'); } catch { toast('Браузер не дал скопировать.'); }
};

/* views */
let view = 'shelf';
function go(v) {
  if (view === 'reader' && v !== 'reader') { place(true); hidePop(); }
  view = v; for (const id of ['shelf', 'words', 'reader']) $(id).hidden = id !== v;
  paintLook();
  if (v === 'shelf') shelf(); if (v === 'words') wordsView();
}
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d => d.onclick = e => { if (e.target === d) d.close(); });

/* reader */
let cur = null; // { id, title, ch: chapters, sum: characters before each chapter, all }
let chap = 0, restoring = false, spot = null; // spot: the place now at the top of the screen
const article = $('text'), page = $('page');

async function openBook(b) {
  let ch;
  try {
    if (b.id === 'alice') {
      const r = await fetch('alice.txt'); if (!r.ok) throw 0;
      ch = Books.txt((await r.text()).replace(/^\[.*?\]\s*/, ''), b.title).chapters;
    } else ch = JSON.parse(await Store.text(b.id));
    if (!ch) throw 0;
  } catch { toast('Текст книги не загрузился. Проверь интернет или добавь файл ещё раз.', 'Понятно', null, 0); return; }
  const sum = [0]; ch.forEach((c, i) => sum.push(sum[i] + c.b.reduce((n, x) => n + x[1].length, 0)));
  cur = { id: b.id, title: b.title, ch, sum, all: sum.at(-1) };
  $('toast').hidden = true; go('reader');
  MT.kept().then(k => k && MT.start()).catch(() => {}); // already on the device: warm it up
  const p = Store.get('p-' + b.id);
  show(Math.min(p?.c || 0, ch.length - 1), p?.b || 0, p?.o || 0);
}
/* A place is chapter c, paragraph b and the character o that starts the line at the top of the screen. */
function chars(n) { // [text node, characters before it]
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), out = []; let t, sum = 0;
  while (t = w.nextNode()) { out.push([t, sum]); sum += t.length; }
  return { out, sum };
}
function lineRect({ out, sum }, o) {
  for (let i = o; i < Math.min(sum, o + 4); i++) { // a space at the end of a line has no box
    const [t, a] = out.findLast(x => x[1] <= i), r = document.createRange(); r.setStart(t, i - a); r.setEnd(t, i - a + 1);
    const c = r.getClientRects()[0]; if (c?.height) return c;
  }
  return null;
}
function offsetAt(n, y) {
  const t = chars(n); let lo = 0, hi = Math.max(0, t.sum - 1);
  while (lo < hi) { const m = lo + hi >> 1, r = lineRect(t, m); if (!r || r.bottom > y) hi = m; else lo = m + 1; }
  return lo;
}
const topOf = (n, o) => (o && lineRect(chars(n), o) || n.getBoundingClientRect()).top;
function seekTo(b, o) { const n = article.children[b]; if (n) page.scrollTop += topOf(n, o) - page.getBoundingClientRect().top - 12; }

function show(c, block = 0, off = 0) {
  chap = c; hidePop(); restoring = true;
  article.replaceChildren(...cur.ch[c].b.map(([type, s], i) => {
    const n = el(type === 'h' ? 'h2' : 'p'); n.dataset.i = i;
    s.split(/(\u0001[^\u0002]*\u0002?)/).forEach(x => { if (x) n.append(x[0] === '\u0001' ? el('em', {}, x.replace(/[\u0001\u0002]/g, '')) : x.replace(/\u0002/g, '')); });
    return n;
  }));
  $('prev').disabled = c === 0; $('next').disabled = c === cur.ch.length - 1;
  $('next').textContent = c === cur.ch.length - 1 ? 'Конец книги' : 'Дальше';
  page.scrollTop = 0;
  const seek = () => { if (block || off) seekTo(block, off); drawMarks(); };
  seek();
  // The book font may arrive late and shift the lines.
  (document.fonts?.ready || Promise.resolve()).then(() => requestAnimationFrame(() => { if (page.scrollTop === 0 || block || off) seek(); restoring = false; place(); }));
}
function place(now) {
  if (!cur || restoring || !article.children.length) return;
  const top = page.scrollTop + 14, kids = article.children;
  let lo = 0, hi = kids.length - 1;
  while (lo < hi) { const m = lo + hi >> 1; if (kids[m].offsetTop + kids[m].offsetHeight > top) hi = m; else lo = m + 1; }
  const y = page.getBoundingClientRect().top + 14, off = kids[lo].getBoundingClientRect().top < y ? offsetAt(kids[lo], y) : 0;
  const b = cur.ch[chap].b, before = b.slice(0, lo).reduce((n, x) => n + x[1].length, off);
  const end = chap === cur.ch.length - 1 && page.scrollTop + page.clientHeight >= page.scrollHeight - 80;
  const pc = end ? 100 : Math.min(99, Math.floor((cur.sum[chap] + before) / cur.all * 100));
  $('where').textContent = `${cur.ch[chap].t} · ${pc}%`;
  spot = { c: chap, b: lo, o: off, pct: pc };
  const old = Store.get('p-' + cur.id);
  if (!old || old.c !== chap || old.b !== lo || (old.o || 0) !== off || old.pct !== pc) Store.put('p-' + cur.id, { k: 'pos', ...spot }, true);
  lit();
  if (now) Store.flush();
}
let scrollT; page.addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(place, 300); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && view === 'reader') place(true); });
$('back').onclick = () => go('shelf');
$('prev').onclick = () => show(chap - 1); $('next').onclick = () => show(chap + 1);
$('tocb').onclick = () => {
  hidePop();
  $('chaps').replaceChildren(...cur.ch.map((c, i) => el('button', { textContent: c.t, onclick: () => { $('toc').close(); jump(i); }, ...(i === chap && { 'aria-current': 'true' }) })));
  $('toc').showModal(); $('chaps').children[chap]?.scrollIntoView({ block: 'center' });
};
/* bookmarks: every book has its own */
const marksOf = id => Store.of('mark').filter(m => m.book === id).sort((a, b) => a.c - b.c || a.b - b.b || a.o - b.o);
function drawMarks() {
  article.querySelectorAll('.bmk').forEach(x => x.remove());
  if (!cur) return;
  const zero = article.getBoundingClientRect().top;
  for (const m of marksOf(cur.id)) {
    const n = m.c === chap && article.children[m.b]; if (!n) continue;
    n.append(el('i', { className: 'bmk', style: `top:${topOf(n, m.o) - zero + 4}px` }));
  }
  lit();
}
// The button is filled while a bookmark is on the screen.
function lit() {
  const p = page.getBoundingClientRect();
  $('bmb').classList.toggle('on', [...article.querySelectorAll('.bmk')].some(x => { const r = x.getBoundingClientRect(); return r.bottom > p.top && r.top < p.bottom; }));
}
function snippet({ c, b, o }) {
  const t = article.children[b].textContent.slice(o), next = t.length < 40 && cur.ch[c].b[b + 1]?.[1];
  return (t + (next ? ' ' + next : '')).replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
}
function jump(c, b = 0, o = 0) {
  const from = spot, id = cur.id; show(c, b, o);
  toast('Перешли на другое место', 'Вернуться', () => { if (view === 'reader' && cur.id === id) show(from.c, from.b, from.o); });
}
function marksView() {
  const all = marksOf(cur.id), here = all.some(m => m.c === spot.c && m.b === spot.b && m.o === spot.o);
  $('bmadd').disabled = here; $('bmadd').textContent = here ? 'Здесь закладка уже стоит' : 'Поставить закладку здесь';
  $('bmnone').hidden = !!all.length;
  $('bmlist').replaceChildren(...all.map(m => el('div', { className: 'bmr' },
    el('button', { className: 'to', onclick: () => { $('marks').close(); jump(m.c, m.b, m.o); } }, el('span', { textContent: m.s, lang: 'en' }),
      el('small', { textContent: `${cur.ch[m.c]?.t || ''} · ${m.pct}% · ${new Date(m.at).toLocaleDateString('ru', { day: 'numeric', month: 'long' })}` })),
    el('button', { className: 'bare', textContent: 'Удалить', 'aria-label': 'Удалить закладку', onclick: () => { Store.remove(m.id); drawMarks(); marksView(); } }))));
}
$('bmb').onclick = () => { hidePop(); place(); if (spot) { marksView(); $('marks').showModal(); } };
$('bmadd').onclick = () => {
  Store.put('m-' + cur.id + '-' + Date.now().toString(36), { k: 'mark', book: cur.id, ...spot, s: snippet(spot), at: Date.now() });
  drawMarks(); $('marks').close(); toast('Закладка поставлена');
};
addEventListener('resize', () => { if (view === 'reader') drawMarks(); });

/* how the text looks: font, size and colours; ink and bg are null while they follow the system */
const FONTS = [['Literata', 'Literata,Georgia,serif'], ['New York', 'ui-serif'], ['Georgia'], ['Charter'], ['Palatino'], ['Iowan Old Style'], ['Times New Roman'], ['Commissioner', 'Commissioner,system-ui,sans-serif'],
  ['Системный', '-apple-system,system-ui,sans-serif'], ['Avenir Next'], ['Helvetica Neue'], ['Verdana'], ['American Typewriter']].map(([name, css]) => ({ name, css: css || `"${name}",Georgia,serif`, own: css }));
const READY = [['Как в системе', null, null], ['Белая', '#161412', '#ffffff'], ['Сепия', '#4a3a28', '#f4ecd8'], ['Зелёная', '#1d3323', '#dfeedd'], ['Серая', '#ececee', '#4a4a4d'], ['Ночь', '#e9e4de', '#141312'], ['Чёрная', '#b9b4ae', '#000000']];
const INKS = { 'Чёрный': '#000000', 'Почти чёрный': '#161412', 'Тёмно-серый': '#4b4844', 'Коричневый': '#4a3a28', 'Синий': '#1c3557', 'Зелёный': '#1d3323', 'Бордовый': '#5b1f2e', 'Серый': '#8a8680', 'Светло-серый': '#b9b4ae', 'Песочный': '#f0d9a8', 'Почти белый': '#e9e4de', 'Белый': '#ffffff' };
const PAPERS = { 'Белый': '#ffffff', 'Молочный': '#faf7f0', 'Сепия': '#f4ecd8', 'Песочный': '#e9dcc0', 'Розовый': '#fbe6e4', 'Зелёный': '#dfeedd', 'Голубой': '#dce9f5', 'Светло-серый': '#d4d4d7', 'Серый': '#4a4a4d', 'Тёмно-синий': '#1e2430', 'Почти чёрный': '#141312', 'Чёрный': '#000000' };
const HEX = /^#[0-9a-f]{6}$/i, sizeOk = n => Math.max(15, Math.min(30, Math.round(+n) || 19));
// Anything read back, from this device or from a copy, passes through here.
const tidy = o => ({ font: FONTS.some(f => f.name === o?.font) ? o.font : 'Literata', size: sizeOk(o?.size), ...HEX.test(o?.ink) && HEX.test(o?.bg) ? { ink: o.ink.toLowerCase(), bg: o.bg.toLowerCase() } : { ink: null, bg: null } });
let L = (() => { let o; try { o = JSON.parse(memo.get('look', 'null')); } catch {} return { ...tidy(o || { size: memo.get('fs', 19) }), from: o?.from || null }; })(), gone = null;

const light = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const same = (a, b) => ['font', 'size', 'ink', 'bg'].every(k => a[k] === b[k]);
const face = name => FONTS.find(f => f.name === name).css;

function paintLook() {
  const s = document.documentElement.style, on = view === 'reader' && L.bg, meta = document.querySelector('meta[name=theme-color]');
  s.setProperty('--fs', L.size + 'px'); s.setProperty('--face', face(L.font));
  // Buttons stay readable even if the chosen colours are too close to each other.
  const ui = on && (contrast(L.ink, L.bg) >= 4.5 ? L.ink : light(L.bg) > .18 ? '#000000' : '#ffffff'), mix = (c, n) => `color-mix(in srgb,${c} ${n}%,${L.bg})`;
  const v = on ? { '--bg': L.bg, '--ink': ui, '--text': L.ink, '--soft': mix(ui, 74), '--line': mix(ui, 20), '--mark': mix('#ff6b1f', 34), 'color-scheme': light(L.bg) > .18 ? 'light' : 'dark' } : {};
  for (const k of ['--bg', '--ink', '--text', '--soft', '--line', '--mark', 'color-scheme']) k in v ? s.setProperty(k, v[k]) : s.removeProperty(k);
  if (on) meta ? meta.content = L.bg : document.head.append(el('meta', { name: 'theme-color', content: L.bg })); else meta?.remove();
}
function setLook(change) {
  const keep = spot, book = cur?.id, moved = 'font' in change || 'size' in change;
  L = { ...L, ...change }; memo.set('look', JSON.stringify(L)); hidePop(); paintLook();
  if (moved && view === 'reader' && keep && article.children.length) {
    const c = chap, back = () => { if (cur?.id === book && chap === c) { seekTo(keep.b, keep.o); drawMarks(); } };
    back(); document.fonts?.ready.then(back);
  }
  if ($('look').open) lookView();
}
// Only fonts this device has are offered.
const have = (() => {
  let list; const g = document.createElement('canvas').getContext('2d'), w = f => { g.font = '40px ' + f; return g.measureText('mmMWQgil0987 the quick').width; };
  return () => list ||= FONTS.filter(f => f.own && f.own !== 'ui-serif' || ['monospace', 'sans-serif'].some(b => w((f.own || `"${f.name}"`) + ',' + b) !== w(b)));
})();
function pickColor(k, v) { // a colour needs its pair: take the one now on the screen
  const dark = matchMedia('(prefers-color-scheme:dark)').matches;
  setLook({ ink: L.ink || (dark ? '#e9e4de' : '#161412'), bg: L.bg || (dark ? '#141312' : '#ffffff'), [k]: v });
}
function swatches(box, k, set) {
  const own = L[k] && !Object.values(set).includes(L[k]), old = box.querySelector('label');
  // The colour input stays in place while its picker is open.
  const lab = old || el('label', { title: 'Свой цвет' }, el('input', { type: 'color', 'aria-label': k === 'ink' ? 'Свой цвет текста' : 'Свой цвет фона', oninput: e => pickColor(k, e.target.value) }));
  lab.classList.toggle('on', !!own); lab.style.setProperty('--c', own ? L[k] : ''); if (L[k]) lab.firstChild.value = L[k];
  box.querySelectorAll('button').forEach(b => b.remove());
  if (!old) box.append(lab);
  lab.before(...Object.entries(set).map(([name, c]) => el('button', { type: 'button', style: `background:${c}`, 'aria-label': name, title: name, 'aria-pressed': L[k] === c, onclick: () => pickColor(k, c) })));
}
const mine = () => Store.of('look').sort((a, b) => a.at - b.at).map(o => ({ id: o.id, name: String(o.name), at: o.at, ...tidy(o) }));
function lookView() {
  const all = mine(), from = all.find(p => p.id === L.from), is = from && same(from, L);
  const paint = p => p.bg ? `background:${p.bg};color:${p.ink}` : 'background:var(--bg);color:var(--ink)';
  $('lmine').replaceChildren(...all.map(p => el('button', { style: `${paint(p)};font-family:${face(p.font).replace(/"/g, "'")}`, textContent: p.name, 'aria-pressed': !!is && p === from, onclick: () => { gone = null; setLook({ ...tidy(p), from: p.id }); } })));
  $('lupd').hidden = !from || is; $('lupd').textContent = from ? `Обновить «${from.name}»` : '';
  $('ldel').hidden = !gone && !is; $('ldel').textContent = gone ? `Вернуть «${gone.name}»` : from ? `Удалить «${from.name}»` : '';
  $('fs').textContent = L.size; $('less').disabled = L.size <= 15; $('more').disabled = L.size >= 30;
  $('lready').replaceChildren(...READY.map(([name, ink, bg]) => el('button', { style: paint({ ink, bg }), textContent: name, 'aria-pressed': L.ink === ink && L.bg === bg, onclick: () => setLook({ ink, bg }) })));
  swatches($('link'), 'ink', INKS); swatches($('lbg'), 'bg', PAPERS);
  $('lwarn').hidden = !L.bg || contrast(L.ink, L.bg) >= 4.5;
  $('lfont').replaceChildren(...have().map(f => el('button', { style: `font-family:${f.css.replace(/"/g, "'")}`, textContent: f.name, 'aria-pressed': L.font === f.name, onclick: () => setLook({ font: f.name }) })));
}
const savePreset = (id, name, at) => { gone = null; const { from, ...o } = L; Store.put(id, { k: 'look', name, at, ...o }); setLook({ from: id }); };
$('lsave').onclick = () => {
  const names = new Set(mine().map(p => p.name)); let n = 1; while (names.has('Мой ' + n)) n++;
  $('lform').hidden = false; $('lacts').hidden = true; $('lname').value = 'Мой ' + n; $('lname').focus(); $('lname').select();
};
$('lform').onsubmit = e => {
  e.preventDefault(); const name = $('lname').value.trim(); if (!name) return $('lname').focus();
  const old = mine().find(p => p.name.toLowerCase() === name.toLowerCase());
  $('lform').hidden = true; $('lacts').hidden = false; $('lname').blur();
  savePreset(old?.id || 'l-' + newId(), name, old?.at || Date.now());
};
$('lupd').onclick = () => { const p = mine().find(p => p.id === L.from); savePreset(p.id, p.name, p.at); };
$('ldel').onclick = () => {
  if (gone) { const { id, ...o } = gone; gone = null; Store.put(id, { k: 'look', ...o }); return setLook({ from: id }); }
  gone = mine().find(p => p.id === L.from); Store.remove(gone.id); setLook({ from: null });
};
$('aa').onclick = () => { hidePop(); place(); gone = null; $('lform').hidden = true; $('lacts').hidden = false; $('look').showModal(); lookView(); };
$('less').onclick = () => setLook({ size: sizeOk(L.size - 1) }); $('more').onclick = () => setLook({ size: sizeOk(L.size + 1) });

/* the hint */
const WORD = /[A-Za-z\u00c0-\u024f]+(?:['’][A-Za-z]+)*/g;
let pop = null;

function wordAt(x, y) {
  let n, o;
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); n = p?.offsetNode; o = p?.offset; }
  else { const r = document.caretRangeFromPoint?.(x, y); n = r?.startContainer; o = r?.startOffset; }
  if (n?.nodeType !== 3 || !article.contains(n)) return null;
  for (const m of n.data.matchAll(WORD)) {
    const end = m.index + m[0].length;
    if (m.index > o) break; if (end < o) continue;
    const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, end);
    const hit = [...r.getClientRects()].find(c => x >= c.left - 5 && x <= c.right + 5 && y >= c.top - 6 && y <= c.bottom + 6);
    if (hit) return { raw: m[0], range: r, rect: hit };
  }
  return null;
}
const ABBR = /\b(Mr|Mrs|Ms|Dr|St|Prof|Capt|Col|Gen|Sr|Jr|vs|etc|No|[A-Z])\.$/;
function sentence(text, at) {
  let a = 0, b = text.length;
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*\s+(?=["'“‘(\[]*[A-Z])/g)) {
    if (ABBR.test(text.slice(0, m.index + 1))) continue;
    const e = m.index + m[0].length;
    if (e <= at) a = e; else { b = e; break; }
  }
  const s = text.slice(a, b);
  return { s: s.trim(), a: a + s.length - s.trimStart().length, first: !/[A-Za-z]/.test(text.slice(a, at)) };
}
const POS = { noun: 'сущ.', verb: 'гл.', adjective: 'прил.', adverb: 'нареч.', pronoun: 'мест.', preposition: 'предл.', conjunction: 'союз', interjection: 'межд.', determiner: 'опред.', numeral: 'числ.', 'proper noun': 'имя', phrase: 'фраза', particle: 'част.', article: 'артикль', proverb: 'пословица', contraction: 'сокр.', prefix: 'прист.', suffix: 'суфф.' };

const SMALL = new Set(['article', 'preposition', 'pronoun', 'conjunction', 'determiner', 'particle']);
const deepOn = () => memo.get('deepl') === '1';
// Do a dictionary translation and the translator's words share a stem: "отклонить, отказать" and "отклонил"?
function agree(ru, part) {
  const cut = t => t.toLowerCase().replace(/ё/g, 'е').match(/[а-я]{3,}/g) || [], have = cut(part);
  return cut(ru).some(a => have.some(b => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n >= 3 && n >= .6 * Math.max(a.length, b.length); }));
}

function hidePop() { pop?.box.remove(); pop?.hits.forEach(h => h.remove()); pop = null; }

const block = (e, n) => el('div', { className: 'e' },
  el('div', { className: 'hd' }, el('b', { textContent: e.word, lang: 'en' }), e.idiom ? el('i', { textContent: 'выражение' }) : e.phrasal ? el('i', { textContent: 'фразовый глагол' }) : e.from ? el('i', { textContent: `форма: ${e.from}` }) : e.root ? el('i', { textContent: 'самого слова нет, это корень' }) : ''),
  ...e.senses.slice(0, e.phrasal || e.idiom ? 4 : n).map(([pos, ru, gloss], k) => el('p', { className: 's' }, ru, e.here && !k && el('em', { textContent: 'вероятно' }), el('span', { className: 'g', textContent: [POS[pos] || '', gloss?.length < 90 ? gloss : ''].filter(Boolean).join(' ') }))));

function fill() {
  if (pop.phrase) return fillPhrase();
  const p = pop, body = p.box.firstChild, ft = p.box.lastChild; let main = null;
  if (dictState !== 'ok') {
    body.replaceChildren(el('p', { className: 's', textContent: dictState === 'load' ? `Загружаю словарь: ${dictPct}%` : 'Словарь не загрузился.' }));
    ft.replaceChildren(...dictState === 'fail' ? [el('button', { textContent: 'Повторить', onclick: () => { startDict(); fill(); } })] : []);
    if (dictState === 'load') { setTimeout(() => { if (pop === p) fill(); }, 200); }
    fit(); return;
  }
  const r = Dict.word(p.raw, p.first), ph = Dict.phrases(p.tokens, p.i), loose = ph.length ? null : Dict.loose(p.tokens, p.i);
  main = ph[0] || r.entries[0];
  mark(p, ph[0]?.at || loose?.at);
  const draw = () => body.replaceChildren(...[...ph.map(e => block(e, 2)), ...r.entries.map(e => block(e, r.entries.length > 1 || ph.length ? 3 : 5)),
    r.note && el('p', { className: 'g', textContent: `${p.raw} = ${r.note}` }),
    !ph.length && !r.entries.length && el('div', { className: 'hd' }, el('b', { textContent: p.raw, lang: 'en' }), el('i', { textContent: 'нет в словаре' }))].filter(Boolean));
  draw();
  // Neither the word nor the verb with its particle is in the dictionary: translate it here.
  const unknown = loose?.text || (!main && p.raw), at = ph[0]?.at || loose?.at || [p.i], z = at.at(-1);
  const from = p.spots[at[0]] - p.base, to = p.spots[z] + p.tokens[z].length - p.base;
  const q = { text: p.sent.slice(from, to), ctx: p.sent, from, to }, fine = to <= p.sent.length;
  if (unknown) machine(p, fine ? q : { text: unknown }, loose && 'фразовый глагол');
  else if (fine && (ph.length || !SMALL.has(main.senses[0][0]))) meaning();
  // What the word means in this very sentence.
  async function meaning() {
    if (deepOn()) {
      const out = el('p', { className: 'ru dim', textContent: '…' }), wrap = el('div', { className: 'mt' }, el('span', { className: 'g', textContent: 'В этом месте, DeepL' }), out);
      body.prepend(wrap);
      try { const ru = await Deep.translate(q.text, q.ctx); if (pop === p) { out.className = 'ru'; out.textContent = p.answer = ru; fit(); } return; }
      catch { wrap.remove(); if (pop === p) fit(); }
    }
    // The small translator errs, so it only points at a meaning that the dictionary has too.
    if (ph[0]?.idiom || MT.state !== 'ready' && !await MT.kept()) return;
    const got = await MT.inside(q.ctx, q.from, q.to).catch(() => null); if (!got || pop !== p) return;
    for (const list of ph.length ? [ph] : [r.entries]) for (const [k, e] of list.entries()) {
      const s = e.senses.find(x => agree(x[1], got.part)); if (!s) continue;
      list.splice(k, 1); list.unshift({ ...e, here: true, senses: [s, ...e.senses.filter(x => x !== s)] }); main = list[0];
      if (body.querySelector('.mt')) return; // the reader has asked for the sentence: leave the hint as it is
      draw(); fit(); return;
    }
  }
  const key = loose?.text || main?.word || p.raw, id = wordId(key);
  const keep = el('button', { onclick: () => {
    if (saved()) Store.remove(id);
    else Store.put(id, { k: 'word', w: key, tr: !unknown ? [deepOn() && p.answer, ...main.senses.slice(0, 2).map(s => s[1])].filter(Boolean).join('; ') : p.answer || main?.senses[0][1] || 'нет в словаре', ctx: p.sent.slice(0, 700), book: cur.title, at: Date.now() });
    label();
  } });
  const saved = () => Store.get(id) && !Store.get(id).del, label = () => keep.textContent = saved() ? 'Убрать из слов' : 'Запомнить'; label();
  const say = sayButton(p.raw);
  const ask = (MT.able() || deepOn()) && p.sent.length > p.raw.length && el('button', { textContent: 'Предложение', onclick: () => { ask.remove(); machine(p, { text: p.sent }, 'Всё предложение'); } });
  ft.replaceChildren(...[keep, say, ask].filter(Boolean));
  fit();
}
const sayButton = text => 'speechSynthesis' in window && el('button', { textContent: 'Слушать', onclick: () => {
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = .9;
  u.voice = speechSynthesis.getVoices().find(v => /^en[-_]US/.test(v.lang) && v.localService) || null; speechSynthesis.speak(u);
} });

/* translation: DeepL when it is connected, else the translator on the device */
// q: { text, ctx, from, to }: what to translate, its sentence and its place there.
// Puts a line at the top of the hint and fills it when the translator answers.
function machine(p, q, title) {
  const body = p.box.firstChild, out = el('p', { className: 'ru dim' }), wrap = el('div', { className: 'mt' }, title && el('span', { className: 'g', textContent: title }), out);
  body.prepend(wrap); body.scrollTop = 0;
  into(p, out, q, s => { if (title !== 'Всё предложение') p.answer = s; });
}
// Shows in node: progress, the translation, or what is needed for it. then(translation, translation of the sentence if known)
async function into(p, node, q, then) {
  const say = (s, ...more) => { if (pop !== p) return; node.className = 'ru dim'; node.replaceChildren(s, ...more); fit(); };
  const show = (s, whole, by) => { if (pop !== p) return; node.className = 'ru'; node.replaceChildren(s, el('span', { className: 'g', textContent: by })); then?.(s, whole); fit(); };
  const again = f => el('button', { className: 'get', textContent: 'Повторить', onclick: f });
  if (deepOn()) {
    say('DeepL переводит…'); let why;
    try { return show(await Deep.translate(q.text, q.ctx), '', 'DeepL'); } catch (e) { why = Deep.why(e); }
    if (pop !== p) return;
    if (!MT.able() || MT.state !== 'ready' && !await MT.kept()) return say(why + ' ', again(() => into(p, node, q, then)));
  }
  if (!MT.able()) return say('Перевод фраз на устройстве работает с iOS 16.4. Обнови iPhone или подключи DeepL на полке.');
  if (MT.state === 'off' && !await MT.kept()) return say(`Нужен переводчик: ${MT.mb} МБ, загрузится один раз. `, el('button', { className: 'get', textContent: 'Загрузить', onclick: go }));
  go();
  async function go() {
    const tick = () => { if (MT.state !== 'ready') say(MT.pct && MT.pct < 99 ? `Загружаю переводчик: ${MT.pct}%` : 'Запускаю переводчик…'); };
    tick(); const t = setInterval(() => pop === p ? tick() : clearInterval(t), 250);
    try {
      const got = q.ctx && q.ctx.length > q.text.length ? await MT.inside(q.ctx, q.from, q.to) : null;
      const s = got?.part || await MT.translate(q.text); clearInterval(t); show(s, got?.whole, 'переводчик на устройстве');
    } catch { clearInterval(t); say('Переводчик не запустился. ', again(go)); }
  }
}

/* a selected phrase: dictionary or translator, its sentence, then word by word */
function fillPhrase() {
  const p = pop, body = p.box.firstChild, ft = p.box.lastChild;
  if (dictState === 'load') {
    body.replaceChildren(el('p', { className: 'ru dim', textContent: `Загружаю словарь: ${dictPct}%` }));
    setTimeout(() => { if (pop === p) fillPhrase(); }, 200); fit(); return;
  }
  const known = dictState === 'ok' && !/[.!?;:]\s/.test(p.raw) ? Dict.phrase(p.tokens) : null;
  const id = wordId(known?.word || p.raw), saved = () => Store.get(id) && !Store.get(id).del;
  const tr = () => known ? known.senses.slice(0, 2).map(s => s[1]).join('; ') : p.answer;
  const keep = el('button', { onclick: () => {
    if (saved()) Store.remove(id); else Store.put(id, { k: 'word', w: known?.word || p.raw, tr: tr(), ctx: p.sent, book: cur.title, at: Date.now() });
    label();
  } });
  const label = () => { keep.textContent = saved() ? 'Убрать из слов' : 'Запомнить'; keep.disabled = !tr() && !saved(); };
  const whole = p.sent.length > p.raw.length + 8 && p.sent.length < 1200; // the selection is only a part of its sentence
  const list = dictState === 'ok' && !known && p.tokens.length <= 40 ? Dict.gloss(p.tokens, p.starts).filter(g => g.ru && !/^(a|an|the)$/i.test(g.text)) : [];
  const ru = el('p', { className: 'ru dim' }), sent = el('p', { className: 'sn' }), box = el('div', { hidden: true }, el('span', { className: 'g', textContent: 'Всё предложение' }), sent);
  body.replaceChildren(...[!known && el('p', { className: 'src', lang: 'en', textContent: p.raw }), known ? block(known, 4) : ru, box,
    list.length > 0 && el('dl', {}, ...list.flatMap(g => [el('dt', { lang: 'en', textContent: g.text }), el('dd', { textContent: g.ru })]))].filter(Boolean));
  const context = ready => {
    if (!whole) return;
    const put = s => { if (pop === p) { sent.textContent = s; box.hidden = false; fit(); } }, local = () => MT.state === 'ready' || deepOn() ? MT.translate(p.sent).then(put).catch(() => {}) : 0;
    if (ready) put(ready); else if (deepOn()) Deep.translate(p.sent).then(put).catch(async () => { if (await MT.kept()) local(); }); else MT.kept().then(k => k && MT.start().then(local)).catch(() => {});
  };
  label(); ft.replaceChildren(keep, ...[sayButton(p.raw)].filter(Boolean));
  if (known) { fit(); context(); }
  else { into(p, ru, { text: p.raw, ctx: p.to <= p.sent.length ? p.sent : '', from: p.from, to: p.to }, (s, all) => { p.answer = s; label(); context(all); }); fit(); }
}

// Under the word; above it when there is no room below. It scrolls with the page.
function fit() {
  if (!pop) return;
  const { box, x, top, bottom } = pop, body = box.firstChild, W = page.clientWidth, w = box.offsetWidth;
  const left = Math.max(10, Math.min(W - w - 10, x - w / 2));
  box.style.left = left + 'px'; box.style.setProperty('--ax', Math.max(16, Math.min(w - 16, x - left)) + 'px');
  body.style.maxHeight = 'none';
  const below = page.scrollTop + page.clientHeight - bottom - 20, above = top - page.scrollTop - 20, need = box.offsetHeight;
  const up = pop.up ??= need > below && above > below && !(pop.phrase && below > 220);
  const free = up ? above : below, room = Math.max(170, free), extra = need - body.offsetHeight;
  body.style.maxHeight = Math.max(90, Math.min(room - extra, 300)) + 'px';
  box.classList.toggle('up', up);
  // A selection taller than the screen leaves no room on either side: hold the hint at the bottom edge.
  const pin = free < 170; box.classList.toggle('bare-arrow', pin);
  box.style.top = (pin ? page.scrollTop + page.clientHeight - box.offsetHeight - 10 : up ? top - 10 - box.offsetHeight : bottom + 10) + 'px';
}
function tap(x, y) {
  const w = wordAt(x, y), same = pop && w && pop.raw === w.raw && pop.node === w.range.startContainer && pop.off === w.range.startOffset;
  hidePop(); if (w && !same) wordHint(w);
}
function wordHint(w) {
  const para = w.range.startContainer.parentElement.closest('[data-i]'), text = para.textContent;
  const pre = document.createRange(); pre.setStart(para, 0); pre.setEnd(w.range.startContainer, w.range.startOffset);
  const at = pre.toString().length, { s, a: base, first } = sentence(text, at), P = page.getBoundingClientRect();
  // Only words of the same clause can form a phrase with it.
  const tokens = [], spots = []; let i = 0;
  for (const m of text.matchAll(WORD)) {
    if (tokens.length && /[.,;:!?()“”"—]|--/.test(text.slice(tokens.end, m.index))) { if (m.index > at) break; tokens.length = spots.length = 0; }
    if (m.index <= at) i = tokens.length; tokens.push(m[0]); spots.push(m.index); tokens.end = m.index + m[0].length;
  }
  pop = { ...frame([...w.range.getClientRects()]), raw: w.raw, first, sent: s.slice(0, 1200), tokens, i, para, spots, base, node: w.range.startContainer, off: w.range.startOffset,
    x: w.rect.left + w.rect.width / 2 - P.left, top: w.rect.top - P.top + page.scrollTop, bottom: w.rect.bottom - P.top + page.scrollTop };
  fill();
}
function paint(rects) {
  const A = article.getBoundingClientRect();
  const hits = rects.map(r => el('div', { className: 'hit', style: `left:${r.left - A.left - 2}px;top:${r.top - A.top}px;width:${r.width + 4}px;height:${r.height}px` }));
  article.append(...hits); return hits;
}
// Lights up the other words of the phrase too: "took" and "off" in "took her hat off".
function mark(p, at) {
  if (!at || p.marked) return; p.marked = true;
  for (const k of at) if (k !== p.i) {
    const from = p.spots[k], to = from + p.tokens[k].length, it = document.createTreeWalker(p.para, 4); let n, pos = 0;
    while (n = it.nextNode()) {
      const a = Math.max(from - pos, 0), b = Math.min(to - pos, n.length); pos += n.length;
      if (a < b) { const r = document.createRange(); r.setStart(n, a); r.setEnd(n, b); p.hits.push(...paint([...r.getClientRects()])); }
    }
  }
}
function frame(rects) {
  const hits = paint(rects);
  const box = el('div', { id: 'pop', role: 'dialog', 'aria-label': 'Перевод' }, el('div', { className: 'body' }), el('div', { className: 'ft' }));
  page.append(box);
  return { box, hits };
}

/* selection: long press, then drag the handles */
const LETTER = /[A-Za-z\u00c0-\u024f0-9'’-]/, LIMIT = 1500;
function selected() {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null;
  const r = s.getRangeAt(0).cloneRange(), paras = [...article.children].filter(n => n.dataset.i && r.intersectsNode(n));
  if (!paras.length) return null;
  if (!article.contains(r.startContainer)) r.setStart(paras[0], 0);
  if (!article.contains(r.endContainer)) r.setEnd(paras.at(-1), paras.at(-1).childNodes.length);
  // Half a word counts as the whole word.
  let n = r.startContainer, o = r.startOffset;
  if (n.nodeType === 3 && LETTER.test(n.data[o] || '')) { while (o > 0 && LETTER.test(n.data[o - 1])) o--; r.setStart(n, o); }
  n = r.endContainer; o = r.endOffset;
  if (n.nodeType === 3 && o > 0 && LETTER.test(n.data[o - 1])) { while (o < n.length && LETTER.test(n.data[o])) o++; r.setEnd(n, o); }
  const parts = [], rects = [];
  for (const para of paras) {
    const q = document.createRange(); q.selectNodeContents(para);
    if (para.contains(r.startContainer)) q.setStart(r.startContainer, r.startOffset);
    if (para.contains(r.endContainer)) q.setEnd(r.endContainer, r.endOffset);
    const t = q.toString(); if (!t.trim()) continue;
    const pre = document.createRange(); pre.setStart(para, 0); pre.setEnd(q.startContainer, q.startOffset);
    parts.push({ para, t, at: pre.toString().length + t.search(/\S/) }); rects.push(...[...q.getClientRects()].filter(c => c.width > 1));
  }
  const text = parts.map(p => p.t.trim()).join('\n');
  return /[A-Za-z]/.test(text) && rects.length ? { text, parts, rects, range: r } : null;
}
function phraseHint(s) {
  const words = [...s.text.matchAll(WORD)], P = page.getBoundingClientRect();
  if (words.length === 1) { // one word selected: the same hint as for a tap
    const it = document.createTreeWalker(article, 4); let n;
    while (n = it.nextNode()) if (s.range.intersectsNode(n)) for (const m of n.data.matchAll(WORD)) {
      const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      if (m[0] === words[0][0] && s.range.compareBoundaryPoints(Range.START_TO_START, r) <= 0 && s.range.compareBoundaryPoints(Range.END_TO_END, r) >= 0) return wordHint({ raw: m[0], range: r, rect: r.getClientRects()[0] });
    }
  }
  const a = s.parts[0], z = s.parts.at(-1), full = a.para.textContent, end = z.at + z.t.trim().length;
  const from = sentence(full, a.at), to = sentence(z.para.textContent, Math.max(0, end - 1));
  const sent = a === z ? full.slice(from.a, to.a + to.s.length) : s.text;
  const rows = s.rects, last = rows.at(-1), top = Math.min(...rows.map(r => r.top)), bottom = Math.max(...rows.map(r => r.bottom));
  pop = { ...frame(rows), phrase: true, raw: s.text, sent: sent.slice(0, 1500), from: a === z ? a.at - from.a : 0, to: a === z ? end - from.a : s.text.length,
    tokens: words.map(m => m[0]), starts: words.map((m, i) => i ? /[.!?]["'”’)]*\s+["'“‘(]*$/.test(s.text.slice(0, m.index)) : from.first),
    x: last.left + last.width / 2 - P.left, top: top - P.top + page.scrollTop - 4, bottom: bottom - P.top + page.scrollTop + 14 }; // 14: room for the iPhone's selection handle
  fill();
}
let selT, selWas = '', inPop = false;
document.addEventListener('pointerdown', e => inPop = !!e.target.closest?.('#pop'), true);
document.addEventListener('selectionchange', () => {
  clearTimeout(selT);
  if (view !== 'reader') return;
  const now = String(getSelection());
  // Cleared by a tap on the text: close. Pressing the hint's own buttons clears it too, and keeps the hint.
  if (!now.trim()) { selWas = ''; if (pop?.phrase && !inPop) hidePop(); return; }
  if (now !== selWas && pop) hidePop();
  selWas = now;
  selT = setTimeout(() => { // the handles have stopped
    const s = selected(); if (!s) return;
    hidePop();
    if (s.text.length > LIMIT) { toast(`Выделено слишком много: ${s.text.length} знаков. Предел ${LIMIT}.`); return; }
    phraseHint(s);
  }, 650);
});

article.addEventListener('click', e => { if (String(getSelection())) return; tap(e.clientX, e.clientY); });
$('turn').addEventListener('click', e => { if (e.target === $('turn')) hidePop(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePop(); });
let lastW = innerWidth; addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; hidePop(); } });

/* the translator on the shelf */
async function offer() {
  const b = $('mt'), has = MT.state === 'ready' || await MT.kept();
  b.hidden = has || !MT.able(); b.disabled = MT.state === 'load';
  b.textContent = MT.state === 'load' ? `Загружаю: ${MT.pct}%` : `Загрузить переводчик фраз (${MT.mb} МБ)`;
}
const deepButton = () => { $('dlnote').hidden = !Cloud.inClaude; $('dl').hidden = !Deep.here; $('dl').textContent = deepOn() ? 'Отключить DeepL' : 'Подключить DeepL'; };
Deep.ready.then(deepButton);
$('dl').onclick = async () => {
  if (deepOn()) { memo.set('deepl', '0'); deepButton(); toast('DeepL отключён. Фразы переводит устройство.'); return; }
  $('dl').disabled = true; $('dl').textContent = 'Подключаю DeepL…';
  try { await Deep.connect(); memo.set('deepl', '1'); toast('DeepL подключён. Фразы и слова в тексте теперь переводит он.'); }
  catch (e) { toast(Deep.why(e), 'Понятно', null, 0); }
  $('dl').disabled = false; deepButton();
};
MT.onchange = () => { if (view === 'shelf') offer(); };
$('mt').onclick = () => MT.start().then(() => toast('Переводчик фраз готов')).catch(() => toast('Переводчик не загрузился. Проверь интернет и повтори.', 'Понятно', null, 0));

/* start */
Store.onchange = what => { if (what === 'state') sync(); else if (view === 'shelf') shelf(); else if (view === 'words') wordsView(); else { if (!restoring) drawMarks(); if ($('look').open) lookView(); } };
async function start(back) {
  paintLook(); startDict();
  await Store.load().catch(() => {});
  shelf();
  if (back?.title) $('ntitle').value = back.title;
  if (back?.text) { $('ntext').value = back.text; $('new').showModal(); }
  if (back?.view === 'reader') { const b = books().find(x => x.id === back.book); if (b) openBook(b); } else if (back?.view === 'words') go('words');
  if (!Cloud.inClaude) navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the shelf
  Store.connect().catch(() => {});
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ view, book: cur?.id, title: $('ntitle').value, text: $('ntext').value }));
hot?.ready ? hot.ready(start) : start(hot?.data);
}
