// Dictionary lookup: exact word, base form (went -> go), phrases (gave up -> give up).
const Dict = (() => {
  const words = new Map(), names = new Map(), forms = new Map();
  const add = (map, obj) => { for (const k in obj) map.set(k, obj[k]); };

  const RULES = [
    ['ies', ['y', 'ie']], ['ves', ['f', 'fe', 've']], ['es', ['e', '']], ['s', ['']],
    ['ied', ['y', 'ie']], ['ed', ['e', '']], ['ying', ['ie', 'y']], ['ing', ['', 'e']],
    ['iest', ['y']], ['ier', ['y']], ['est', ['', 'e']], ['er', ['', 'e']],
    ['ily', ['y']], ['lly', ['l', 'll']], ['ly', ['', 'le']], ['men', ['man']],
  ];
  // Derived words that dictionaries skip: kindness -> kind, unkind -> kind.
  const ROOTS = [['iness', ['y']], ['ness', ['']], ['ably', ['able']], ['able', ['', 'e']], ['less', ['']], ['like', ['']], ['ful', ['']]];

  function strip(w, rules) {
    const out = [];
    for (const [end, subs] of rules) {
      if (!w.endsWith(end) || w.length - end.length < 2) continue;
      const r = w.slice(0, -end.length);
      const dbl = r.length > 2 && r.at(-1) === r.at(-2) ? [r.slice(0, -1)] : [];
      for (const s of [...subs.map(x => r + x), ...dbl]) if (words.has(s) && !out.includes(s)) out.push(s);
    }
    return out;
  }
  const spell = w => [w.replace(/our/, 'or'), w.replace(/is(e|ed|es|ing)$/, 'iz$1'), w.replace(/iz(e|ed|es|ing)$/, 'is$1'), w.replace(/xion/, 'ction')]
    .filter(x => x !== w);

  // Base forms of w, best first. w itself is not included.
  function lemmas(w) {
    if (forms.has(w)) return forms.get(w).filter(x => words.has(x));
    if (words.has(w)) {
      // "running" has its own entry; still show the verb. Never do this for "thing" or "during".
      if (!/(ing|ed)$/.test(w)) return [];
      const own = new Set(words.get(w)[0].map(s => s[1]));
      return strip(w, RULES.filter(r => /ing|ed|ied/.test(r[0]))).filter(x => x.length > 2 &&
        words.get(x)[0].some(s => s[0] === 'verb' && !own.has(s[1]))).slice(0, 1);
    }
    let r = strip(w, RULES);
    if (!r.length) r = spell(w).flatMap(x => words.has(x) ? [x] : strip(x, RULES));
    return r.slice(0, 1);
  }

  const NT = { ca: 'can', wo: 'will', sha: 'shall', ai: 'be' };
  const TAIL = { "'re": 'are', "'ve": 'have', "'ll": 'will', "'d": 'had / would', "'m": 'am' };

  const entry = (word, map = words, from) => ({ word, senses: map.get(word)[0], from });
  const modal = e => e.word === 'will' ? { ...e, senses: [['verb', 'будет, буду (будущее время)'], ...e.senses] } : e;

  // raw: the word as printed. start: it opens a sentence, so its capital means nothing.
  function word(raw, start) {
    let s = raw.replace(/[’ʼ]/g, "'"), out = [], note = '';
    if (/'s$/i.test(s) && !words.has(s.toLowerCase())) s = s.slice(0, -2);
    const w = s.toLowerCase();
    const cap = /^[A-Z]/.test(s), shout = s.length > 1 && s === s.toUpperCase();
    if (cap && !start && !shout && names.has(s)) out.push(entry(s, names));
    if (words.has(w)) out.push(entry(w));
    let base = lemmas(w);
    const nt = w.match(/^([a-z]+)n't$/), tail = w.match(/^([a-z]+)('(?:re|ve|ll|d|m))$/);
    if (nt) { const b = NT[nt[1]] || nt[1]; note = b + ' not'; if (!out.length) base = [b, ...(forms.get(b) || [])]; }
    else if (tail) { note = tail[1] + ' ' + TAIL[tail[2]]; if (tail[1] === 'i') { note = note.replace(/^i/, 'I'); out.push(entry('I', names)); } else if (!out.length) base = [tail[1]]; }
    for (const b of base) if (words.has(b) && !out.some(e => e.word === b)) out.push(modal(entry(b, words, w)));
    if (!out.length && cap) {
      const t = shout ? s[0] + s.slice(1).toLowerCase() : s;
      if (names.has(s)) out.push(entry(s, names)); else if (names.has(t)) out.push(entry(t, names));
    }
    if (!out.length) {
      let r = strip(w, ROOTS);
      const un = w.match(/^(?:un|in|im|ir|re|over|out)([a-z]{3,})$/);
      if (!r.length && un) r = words.has(un[1]) ? [un[1]] : lemmas(un[1]);
      if (r[0]) out.push({ ...entry(r[0]), root: true });
    }
    return { note, entries: out.slice(0, 3) };
  }

  /* phrases */
  const phrasal = new Map(); // "give up" -> "сдаться; бросить"
  // Fixed expressions: "make up one's mind" also finds "made up her mind". first word -> [words, key, translation]
  const idioms = new Map(), POSS = new Set('my your his her its our their whose'.split(' ')), SELF = /^(my|your|him|her|it|one|our|them)sel(f|ves)$/;
  const addIdioms = obj => { for (const k in obj) { const w = k.split(' ').map(x => x.replace(/'$/, '')); if (!idioms.has(w[0])) idioms.set(w[0], []); idioms.get(w[0]).push([w, k, obj[k]]); } };
  // How many tokens from a on match the expression: 0 when it is not there.
  function fits(low, a, w, t = a, k = 0) {
    for (; k < w.length; k++, t++) {
      const x = low[t]?.replace(/'$/, ''), y = w[k];
      if (x === undefined) return 0;
      if (y === "one's") { if (!POSS.has(x) && !/[a-z]'s$/.test(x)) return 0; }
      else if (y === 'oneself') { if (!SELF.test(x)) return 0; }
      else if (y === 'someone') { // him, Tom, the old man
        if (STOP.has(x)) return 0;
        const most = PRON.has(x) ? 1 : DET.has(x) ? 4 : 2;
        for (let n = DET.has(x) && !PRON.has(x) ? 2 : 1; n <= most; n++) { const r = fits(low, a, w, t + n, k + 1); if (r) return r; }
        return 0;
      }
      else if (x !== y && !lemmas(x).includes(y)) return 0;
    }
    return t - a;
  }
  function idiomAt(low, a) {
    let best = null;
    for (const h of [...new Set([low[a], ...lemmas(low[a]), "one's"])]) for (const [w, k, ru] of idioms.get(h) || []) {
      const n = fits(low, a, w);
      if (n && (!best || n > best.n)) best = { n, word: k, idiom: true, senses: ru.split('; ').map(t => ['idiom', t]) };
    }
    return best && { ...best, at: Array.from({ length: best.n }, (_, k) => a + k) };
  }
  const has = k => phrasal.has(k) || words.has(k);
  const found = k => phrasal.has(k) ? { word: k, phrasal: true, senses: phrasal.get(k).split('; ').map(t => ['phrasal', t]) }
    : { ...entry(k), phrasal: / (up|down|off|out|on|in|away|back|over|through|along|around|round|about|by|forward|apart|together|into|for|with|after|at|of|to|upon|from)$/.test(k) && words.get(k)[0][0][0] === 'verb' };
  const set = s => new Set(s.split(' '));
  const PRON = set('it him her them me us you this that these those himself herself itself myself yourself themselves everything something nothing someone everyone');
  const DET = set("the a an my his her its our their your this that these those some any no all both every each one two three another");
  const PART = set('up down off out on in away back over through along around round about forward apart together aside');
  const STOP = set('of to at by for with from into upon and or but as if when who which that is are was were be been had has have did do does will would could should can may might must not then than so because while where after before until under'
    + ' up down off out on in away back over through along around round about forward apart together aside');
  const LOOSE = set('on in over through along around round about'); // before a noun these are plain prepositions
  const STAY = set('come go fall sit stand lie rise grow walk live die wait step arrive be look seem stay happen'); // take no object
  const norm = tokens => tokens.map(t => t.replace(/[’ʼ]/g, "'").toLowerCase());
  const heads = w => [...new Set([w, ...lemmas(w)])];
  const isVerb = w => words.get(w)?.[0].some(s => s[0] === 'verb');

  // Phrases that include the tapped word. tokens: one clause. Each result has at: indexes of its words.
  function phrases(tokens, i) {
    const low = norm(tokens), out = [];
    for (let a = Math.max(0, i - 9); a <= i; a++) { const e = idiomAt(low, a); if (e && a + e.n > i && (!out[0] || e.n > out[0].n)) out[0] = e; }
    const covered = at => out[0]?.idiom && at.every(x => out[0].at.includes(x));
    const put = (key, at) => { if (has(key) && !covered(at) && !out.some(e => e.word === key)) { out.push({ ...found(key), at }); return true; } };
    // Split phrasal verb: "took her hat off", "gave it up".
    for (let v = Math.max(0, i - 4); v <= i; v++) for (let p = v + 2; p <= v + 4 && p < low.length; p++) {
      if ((i !== v && i !== p) || !PART.has(low[p])) continue;
      const mid = low.slice(v + 1, p), next = low[p + 1];
      const object = mid.length === 1 ? PRON.has(mid[0]) || !STOP.has(mid[0]) && !DET.has(mid[0]) && !mid[0].endsWith('ly') && words.get(mid[0])?.[0].some(s => s[0] === 'noun') || /s$/.test(mid[0]) && !STOP.has(mid[0])
        : DET.has(mid[0]) && !mid.slice(1).some(w => STOP.has(w));
      if (!object || LOOSE.has(low[p]) && next && !STOP.has(next)) continue;
      for (const h of heads(low[v])) if (isVerb(h) && (!STAY.has(h) || h === 'look' && low[p] === 'up'))
        if (next && put(`${h} ${low[p]} ${next}`, [v, p, p + 1]) || put(`${h} ${low[p]}`, [v, p])) break;
    }
    // Words in a row, longest first.
    for (let n = 5; n > 1; n--) for (let a = Math.max(0, i - n + 1); a <= i && a + n <= low.length; a++) {
      const rest = low.slice(a + 1, a + n), at = [...rest, 0].map((_, k) => a + k);
      if (out.some(e => at.every(x => e.at.includes(x)))) continue; // inside a longer one
      for (const h of heads(low[a])) if (put([h, ...rest].join(' '), at) || n === 2 && put(h + '-' + rest[0], at)) break;
    }
    return out.slice(0, 2);
  }
  // A verb with a particle that no dictionary here lists ("wolfed it down"): its words, for the translator.
  function loose(tokens, i) {
    const low = norm(tokens), STRONG = set('up down off out away back');
    for (const v of [i, i - 1]) if (v >= 0 && STRONG.has(low[v + 1]) && heads(low[v]).some(isVerb) && !STOP.has(low[v]))
      return { text: tokens.slice(v, v + 2).join(' '), at: [v, v + 1] };
    return null;
  }

  // A selected run of words as one dictionary entry: "to give it up" -> give up.
  function phrase(tokens) {
    const low = tokens.map(t => t.replace(/[’ʼ]/g, "'").toLowerCase());
    if (low.length > 1 && /^(to|a|an|the)$/.test(low[0]) && !has(low.join(' '))) low.shift();
    if (!low.length || low.length > 11) return null;
    const fixed = low.length > 1 && idiomAt(low, 0);
    if (fixed && fixed.n === low.length) return fixed;
    if (low.length > 9) return null;
    if (low.length === 1) return words.has(low[0]) ? entry(low[0]) : null;
    const split = phrases(low, 0).find(e => e.at[0] === 0 && e.at.at(-1) === low.length - 1);
    if (split) return split;
    const rest = low.slice(1), last = lemmas(low.at(-1));
    for (const h of heads(low[0])) {
      const k = [[h, ...rest].join(' '), [h, ...rest].join('-'), ...last.map(l => [h, ...rest.slice(0, -1), l].join(' '))].find(has);
      if (k) return found(k);
    }
    return null;
  }
  // Word by word, taking the longest known phrase at each place.
  function gloss(tokens, starts = []) {
    const out = [];
    for (let i = 0; i < tokens.length;) {
      let n = Math.min(8, tokens.length - i), e = null;
      for (; n > 1 && !(e = /^(to|a|an|the)$/i.test(tokens[i]) ? null : phrase(tokens.slice(i, i + n))); n--);
      if (!e) { n = 1; const all = word(tokens[i], starts[i]).entries; e = /ing$/i.test(tokens[i]) && all.find(x => x.from) || all[0]; } // "sitting" in a sentence is mostly "to sit"
      out.push({ text: tokens.slice(i, i + n).join(' '), ru: e ? e.senses[0][1] : null });
      i += n;
    }
    return out;
  }

  return { words, names, forms, phrasal, add, addIdioms, word, phrases, loose, phrase, gloss, lemmas };
})();
if (typeof module !== 'undefined') module.exports = Dict;
