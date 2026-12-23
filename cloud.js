// Where books, words and reading places are copied to. Two places, one interface:
//   pull() -> Map(id -> item), push(ids, items), pushText(id, string), getText(id, item), dropText(id, item)
// Inside claude.ai: the viewer's private part of the artifact's database. Elsewhere: a private GitHub repository.
const Cloud = (() => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fail = (code, message = code) => Object.assign(new Error(message), { code });

  /* claude.ai */
  async function claude() {
    const [db, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]).catch(() => []);
    const uid = await u?.id?.(); if (!db || !uid) return null;
    const root = 'data/users/' + uid, ref = id => db.doc(root + '/' + id), PIECE = 60000; // characters; a document holds 256 KiB
    async function retry(fn) {
      for (let n = 0; ; n++) try { return await fn(); } catch (e) {
        if (n > 3 || !/unavailable|resource_exhausted/.test(e?.code)) throw e;
        await wait(800 * 2 ** n + Math.random() * 500);
      }
    }
    return {
      name: 'аккаунт', where: 'в аккаунте', pause: 4000,
      pull: async () => new Map((await retry(() => db.collection(root).get())).docs.map(s => [s.id, s.data()])),
      push: async (ids, items) => { for (const id of ids) await retry(() => ref(id).set(items.get(id))); },
      pushText: async (id, s) => { for (let i = 0; i * PIECE < s.length; i++) await retry(() => ref(id).collection('text').doc('c' + i).set({ s: s.slice(i * PIECE, (i + 1) * PIECE) })); },
      getText: async (id, o) => { const got = []; for (let i = 0; i < o.n; i++) { const c = await retry(() => ref(id).collection('text').doc('c' + i).get()); if (!c.exists) return null; got.push(c.data().s); } return got.join(''); },
      dropText: async (id, o) => { for (let i = 0; i < o.n; i++) await ref(id).collection('text').doc('c' + i).delete().catch(() => {}); },
    };
  }

  /* GitHub: state.json holds every item, books/<id>.json the text of a book */
  const KEY = 'ch-github', API = 'https://api.github.com';
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  function base64(s) {
    const b = new TextEncoder().encode(s); let out = '';
    for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(out);
  }
  function github({ repo, token }) {
    let sha = null; // version of state.json that this device has seen
    async function call(path, { method = 'GET', body, raw } = {}) {
      let r;
      try {
        r = await fetch(`${API}/repos/${repo}${path}`, { method, cache: 'no-store', body: body && JSON.stringify(body),
          headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      } catch { throw fail('net'); }
      if (r.ok) return raw ? r.text() : r.json();
      if (r.status === 401) throw fail('auth');
      if (r.status === 404) throw fail('missing');
      if (r.status === 409 || r.status === 422) throw fail('conflict');
      if (r.status === 403 || r.status === 429) throw fail(r.headers.get('x-ratelimit-remaining') === '0' || r.headers.get('retry-after') ? 'busy' : 'denied');
      throw fail('net', 'HTTP ' + r.status);
    }
    const list = dir => call('/contents/' + dir).catch(e => { if (e.code === 'missing') return []; throw e; });
    const file = id => 'books/' + encodeURIComponent(id) + '.json';
    const old = async id => (await list('books')).find(f => f.name === id + '.json')?.sha;
    return {
      name: 'GitHub', where: 'в твоём закрытом хранилище GitHub', pause: 20000, // every save is a commit: gather them
      check: async () => {
        const r = await call('');
        if (!r.private) throw fail('public');
        if (r.permissions && !r.permissions.push) throw fail('denied');
      },
      pull: async () => {
        sha = (await list('')).find(f => f.name === 'state.json')?.sha || null;
        return new Map(sha ? Object.entries(JSON.parse(await call('/git/blobs/' + sha, { raw: true }))) : []);
      },
      push: async (ids, items) => {
        const s = '{\n' + [...items].map(([id, o]) => JSON.stringify(id) + ': ' + JSON.stringify(o)).join(',\n') + '\n}\n';
        sha = (await call('/contents/state.json', { method: 'PUT', body: { message: 'Чтение', content: base64(s), ...sha && { sha } } })).content.sha;
      },
      pushText: async (id, s) => { const v = await old(id); await call('/contents/' + file(id), { method: 'PUT', body: { message: 'Книга', content: base64(s), ...v && { sha: v } } }); },
      getText: id => call('/contents/' + file(id), { raw: true }).catch(e => { if (e.code === 'missing') return null; throw e; }),
      dropText: async id => { const v = await old(id); if (v) await call('/contents/' + file(id), { method: 'DELETE', body: { message: 'Книга удалена', sha: v } }); },
    };
  }

  const inClaude = !!window.claude?.use;
  return {
    inClaude,
    open: async () => inClaude ? claude() : saved() ? github(saved()) : null,
    linked: () => !inClaude && !!saved(),
    link: async (repo, token) => { await github({ repo, token }).check(); localStorage.setItem(KEY, JSON.stringify({ repo, token })); },
    unlink: () => localStorage.removeItem(KEY),
    why: e => ({ auth: 'GitHub не принял ключ. Скопируй его ещё раз целиком или создай новый.', missing: 'Такого хранилища нет, или ключ его не видит. Проверь имя и то, что ключ выдан именно на него.',
      denied: 'Ключ не даёт записывать. Нужно право Contents: Read and write.', public: 'Это хранилище открытое: книги увидят все. Сделай его закрытым (Private) и повтори.',
      busy: 'GitHub просит подождать. Повтори через несколько минут.', net: 'GitHub не ответил. Проверь интернет и повтори.' })[e?.code] || 'Не получилось подключить GitHub. Повтори ещё раз.',
  };
})();
