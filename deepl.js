// Optional: DeepL through the person's own DeepL connector in claude.ai. Costs nothing from Claude's limits.
const Deep = (() => {
  const SERVER = 'DeepL', TOOL = 'translate-text', done = new Map();
  let mcp = null, shape = null;
  const ready = Promise.resolve(window.claude?.use ? window.claude.use('mcp') : null).then(m => mcp = m).catch(() => null);

  // The connector says itself what its fields are called. If it does not answer, use the names from DeepL's open-source server.
  async function learn() {
    if (shape) return shape;
    let props = null;
    try { props = (await mcp.describeTool(SERVER, TOOL)).inputSchema?.properties; } catch {}
    if (!props) return { text: ['text'], target: ['targetLangCode', 'ru'], source: ['sourceLangCode', 'en'], context: ['context'] };
    const names = Object.keys(props), pick = (...res) => { for (const r of res) { const n = names.find(x => r.test(x)); if (n) return n; } };
    const kinds = p => [p.type, ...(p.anyOf || p.oneOf || []).map(x => x.type)].flat();
    const field = (n, code) => {
      if (!n) return null;
      const p = props[n], k = kinds(p), list = k.includes('array') && !k.includes('string');
      const codes = p.enum || p.items?.enum || (p.anyOf || []).flatMap(x => x.enum || x.items?.enum || []);
      return [n, code && (codes.find(c => String(c).toLowerCase() === code) || code), list];
    };
    return shape = { text: field(pick(/^texts?$/i, /text/i)), target: field(pick(/^target.*(lang|code)/i, /target/i), 'ru'), source: field(pick(/^source.*(lang|code)/i, /source/i), 'en'), context: field(pick(/^context$/i, /context/i)) };
  }
  // The answer's layout is not documented, so take the first Russian text in it.
  function read(r) {
    const all = [], walk = v => { if (typeof v === 'string') all.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    const texts = (r.content || []).filter(b => b.type === 'text').map(b => b.text);
    if (r.structuredContent) walk(r.structuredContent);
    for (const t of texts) { try { walk(JSON.parse(t)); } catch { all.push(t); } }
    const ru = all.find(s => /[а-яё]/i.test(s)) ?? texts[0];
    if (!ru) throw Object.assign(new Error('empty'), { code: 'empty' });
    return ru.trim();
  }
  const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);

  async function translate(text, context = '') {
    const key = text + '\n' + context;
    if (done.has(key)) return done.get(key);
    if (!mcp) await limit(ready, 5000).catch(() => {});
    if (!mcp) throw Object.assign(new Error('no connectors here'), { code: 'none' });
    const s = await learn(), input = {}, put = (f, v) => { if (f && v) input[f[0]] = f[2] ? [v] : v; };
    put(s.text, text); put(s.target, s.target?.[1]); put(s.source, s.source?.[1]); if (context && context !== text) put(s.context, context);
    const out = read(await limit(mcp.callTool(SERVER, TOOL, input), 15000));
    done.set(key, out); return out;
  }
  // The first call makes claude.ai ask for permission; only after that can the fields be read.
  async function connect() {
    await ready; if (!mcp) throw Object.assign(new Error('no connectors here'), { code: 'none' });
    await mcp.callTool(SERVER, 'get-source-languages', {}).catch(e => { if (e.code !== 'tool_error' && e.code !== 'bad_request' && e.code !== 'blocked_by_policy') throw e; });
    shape = null; return translate('burning with curiosity', 'He peered out of the window, burning with curiosity.');
  }
  const why = e => ({
    server_not_connected: 'DeepL не подключён. Добавь его в claude.ai: Настройки, Коннекторы, DeepL.', server_not_found: 'DeepL не подключён. Добавь его в claude.ai: Настройки, Коннекторы, DeepL.',
    needs_reauth: 'Нужно снова войти в DeepL: claude.ai, Настройки, Коннекторы.', not_in_manifest: 'Доступ к DeepL для этой страницы не разрешён.',
    selection_required: 'Подключено несколько DeepL. Оставь один в настройках claude.ai.', none: 'Здесь коннекторы недоступны. Открой читалку в claude.ai или приложении Claude.',
    timeout: 'DeepL не ответил. Проверь интернет.', tool_error: 'DeepL отказал: возможно, кончился его лимит.',
  })[e.code] || 'DeepL сейчас недоступен.';
  return { ready, connect, translate, why, get here() { return !!mcp; } };
})();
