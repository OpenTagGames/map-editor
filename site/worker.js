/* Reads one map, or one page of search results, from Fortunate Maps for the editor: that site gives its files to
   everybody but does not let another site's page read them. Only that host, only these three kinds of address, only
   GET, nothing about the person asking is passed on or kept. */
const HOST = 'https://fortunatemaps.herokuapp.com';
const MAX = 1000000,
  seen = new Map();
const say = (status, body, keep = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': keep ? `public, max-age=${keep}` : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
const get = (path, accept) =>
  fetch(HOST + path, {
    headers: { accept, 'user-agent': 'map-editor (one map when a person opens it)' },
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
  });
/* at most max bytes, counted while they come in */
async function bytes(r, max) {
  const parts = [],
    reader = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel();
      throw new Error('big');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}
const plain = (s) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(Math.min(0x10ffff, Number(c))))
    .replace(/&#x27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()
    .slice(0, 150);
export function found(html) {
  const maps = [],
    had = new Set();
  for (const m of html.matchAll(/<a href="\/map\/(\d{1,8})" class="map-link">([\s\S]{0,1200}?)<\/a>/g)) {
    const b = [...m[2].matchAll(/<b>([\s\S]*?)<\/b>/g)].map((q) => plain(q[1]));
    if (!b.length || had.has(m[1])) continue;
    had.add(m[1]);
    maps.push({ id: Number(m[1]), name: b[0] || 'Untitled', author: b[1] ?? '' });
  }
  return maps.slice(0, 60);
}
/* a person's new questions: 40 in ten minutes (counted where the function runs, so roughly) */
function often(who) {
  const now = Date.now();
  if (seen.size > 5000) seen.clear();
  const s = seen.get(who);
  if (!s || s.until < now) {
    seen.set(who, { n: 1, until: now + 600000 });
    return false;
  }
  return ++s.n > 40;
}
async function one(id) {
  const [p, j] = await Promise.all([get(`/png/${id}.png`, 'image/png'), get(`/json/${id}.json`, 'application/json')]);
  if ((p.status >= 300 && p.status < 400) || p.status === 404) return say(404, { error: `Fortunate Maps has no map ${id}.` }, 600);
  if (!p.ok)
    return say(502, { error: 'Fortunate Maps does not answer right now. Try again in a few minutes, or drop the PNG and JSON here.' });
  const png = await bytes(p, MAX);
  if (png[0] !== 137 || png[1] !== 80 || png[2] !== 78 || png[3] !== 71)
    return say(422, { error: 'That map has no readable picture file.' });
  let json = null;
  if (j.ok)
    try {
      const v = JSON.parse(new TextDecoder().decode(await bytes(j, MAX)));
      if (v && typeof v === 'object' && !Array.isArray(v)) json = v;
    } catch {
      /* the tiles are still there */
    }
  /* old maps have no name in the file: the site's page has it */
  let name = '',
    author = '';
  if (!json?.info?.name || !json?.info?.author)
    try {
      const t =
          /<title>([^<]*)<\/title>/i.exec(new TextDecoder().decode(await bytes(await get(`/map/${id}`, 'text/html'), 2 * MAX)))?.[1] ?? '',
        m = /^([\s\S]*?)\s+by\s+([\s\S]+)$/i.exec(plain(t));
      if (m) {
        name = m[1];
        author = m[2];
      }
    } catch {
      /* without a name */
    }
  let bin = '';
  for (let i = 0; i < png.length; i += 8192) bin += String.fromCharCode(...png.subarray(i, i + 8192));
  return say(200, { id: Number(id), png: btoa(bin), json, name, author }, 86400);
}
/* Drawing together: hands a room's line on to its room. A new room gets a name nobody can guess; the name is the key. */
const news = new Map();
/* the free plan's day is used up: said in one sentence, and the page goes on alone */
const USED = 'Drawing together has reached its limit for today and comes back tomorrow; until then you can go on drawing alone.';
const used = (e) => /free tier|exceeded|limit/i.test(String(e?.message));
async function rooms(req, env, url) {
  try {
    return await hand(req, env, url);
  } catch (e) {
    return used(e)
      ? say(503, { error: USED, tomorrow: 1 })
      : say(503, { error: 'Drawing together does not answer right now. Try again in a few minutes.' });
  }
}
async function hand(req, env, url) {
  if (!env.ROOMS || !env.SHELVES)
    return say(503, {
      error: 'Drawing together needs the room service, and it is not running here. On your own computer, start it with: npm run together',
    });
  /* only this editor's own page: a browser says where it comes from */
  const from = req.headers.get('origin');
  if (from ? from !== url.origin : req.headers.get('sec-fetch-site') !== 'same-origin') return say(403, { error: 'Only for this editor.' });
  const id = /^\/room\/([a-z0-9]{24})$/.exec(url.pathname)?.[1];
  /* (without a line: the page asks why it gets none) */
  if (id) {
    const r = await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch(req);
    return r.status === 507 ? say(503, { error: USED, tomorrow: 1 }) : r.status === 101 ? r : say(200, { ok: 1 });
  }
  const shelf = /^\/shelf\/([a-z0-9]{24})$/.exec(url.pathname)?.[1];
  if (shelf) {
    if (Number(req.headers.get('content-length') ?? 0) > 700000) return say(413, { error: 'This map is too big.' });
    if (req.method !== 'GET' && req.method !== 'PUT') return say(405, { error: 'Not here.' });
    return await env.SHELVES.get(env.SHELVES.idFromName(shelf)).fetch(req);
  }
  const mine = url.pathname === '/shelf';
  if ((url.pathname !== '/room' && !mine) || req.method !== 'POST') return say(404, { error: 'Not here.' });
  if (Number(req.headers.get('content-length') ?? 1e9) > 700000) return say(413, { error: 'This map is too big to share.' });
  /* ten new rooms an hour for one person (counted where this runs, so roughly) */
  const who = req.headers.get('cf-connecting-ip') ?? '',
    now = Date.now(),
    n = (news.get(who) ?? []).filter((t) => t > now - 3600000);
  if (n.length >= 10) return say(429, { error: 'You have made a lot of links. Wait an hour.' });
  if (news.size > 5000) news.clear();
  news.set(who, [...n, now]);
  const room = [...crypto.getRandomValues(new Uint8Array(24))].map((v) => 'abcdefghijkmnpqrstuvwxyz23456789'[v & 31]).join('');
  if (mine) {
    const r = await env.SHELVES.get(env.SHELVES.idFromName(room)).fetch(new Request(`${url.origin}/shelf`, { method: 'POST' }));
    return r.ok ? say(200, { shelf: room }) : say(503, { error: USED, tomorrow: 1 });
  }
  const r = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
    new Request(`${url.origin}/room`, { method: 'POST', body: await req.text() }),
  );
  if (r.status === 507) return say(503, { error: USED, tomorrow: 1 });
  return r.ok ? say(200, { room }) : say(400, { error: 'This map can not be shared: something in its file is not a map.' });
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (/^\/(room|shelf)(\/|$)/.test(url.pathname)) return rooms(req, env, url);
    if (!url.pathname.startsWith('/fm/')) return env.ASSETS.fetch(req);
    if (req.method !== 'GET') return say(405, { error: 'Only reading.' });
    /* for this editor's own page, not for others */
    const site = req.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return say(403, { error: 'Only for this editor.' });
    const map = /^\/fm\/map\/(\d{1,8})$/.exec(url.pathname),
      q = url.pathname === '/fm/find' ? (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 60) : '';
    if (!map && !q) return say(404, { error: 'Not here.' });
    const key = new Request(`${url.origin}/fm/${map ? `map/${map[1]}` : `find?q=${encodeURIComponent(q)}`}`),
      store = globalThis.caches?.default;
    const kept = await store?.match(key);
    if (kept) return kept;
    if (often(req.headers.get('cf-connecting-ip') ?? '')) return say(429, { error: 'You have opened a lot of maps. Wait a few minutes.' });
    let r;
    try {
      if (map) r = await one(map[1]);
      else {
        const a = await get(`/search?q=${encodeURIComponent(q)}`, 'text/html');
        r = a.ok
          ? say(200, { maps: found(new TextDecoder().decode(await bytes(a, 12 * MAX))) }, 3600)
          : say(502, { error: 'Fortunate Maps does not answer right now. Try again in a few minutes.' });
      }
    } catch (e) {
      r =
        e?.message === 'big'
          ? say(422, { error: 'That map file is too big.' })
          : say(502, { error: 'Fortunate Maps does not answer right now. Try again in a few minutes, or drop the PNG and JSON here.' });
    }
    if (r.status === 200 || r.status === 404) ctx.waitUntil(store?.put(key, r.clone()) ?? Promise.resolve());
    return r;
  },
};
