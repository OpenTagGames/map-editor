/* Part of npm test: maps that grow and shrink by themselves, alone and with several people at once. The pages' side
   (src/share/session.ts) and the room (rooms/room.ts) run here without a browser, with slow and broken lines between
   them.       node tools/check-sizes.mjs [rounds] */
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)),
  out = `${root}node_modules/.check-sizes`;
await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: out,
    emptyOutDir: true,
    target: 'es2022',
    minify: false,
    lib: {
      entry: { session: 'src/share/session.ts', room: 'rooms/room.ts', size: 'src/map/auto-size.ts', map: 'src/map/map.ts', pieces: 'src/map/pieces.ts' },
      formats: ['es'],
      fileName: (_, n) => `${n}.mjs`,
    },
  },
});
const [{ Session }, { Room }, { growBy, trimBy, sized }, { blank, Edit, at }, { BY_ID }] = await Promise.all(
  ['session', 'room', 'size', 'map', 'pieces'].map((n) => import(`${out}/${n}.mjs`)),
);
let faults = 0;
const is = (good, what) => {
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`);
  if (!good) faults++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  rest = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- one map ---------- */
const box = blank(10, 8),
  square = blank(9, 9);
is(growBy(box, [[3, 3], [9, 7]]).z === null, 'nothing past an edge: the size stays');
is(same(growBy(box, [[-2, 3], [11, 8]]).z, [2, 0, 2, 1]), 'each side grows by what is past it');
is(same(growBy(box, [[-2, 3]], 'lr').z, [2, 0, 2, 0]) && same(growBy(box, [[-2, 3]], 'tb').z, [2, 0, 0, 0]), 'mirrored sides grow alike');
is(same(growBy(box, [[-2, -1]], 'half').z, [2, 1, 2, 1]) && same(growBy(square, [[-2, 3]], 'quarter').z, [2, 2, 2, 2]), 'a square stays square');
const most = growBy(blank(198, 8), [[-5, 0]]),
  both = growBy(blank(197, 8), [[-5, 0]], 'lr');
is(most.short && same(most.z, [2, 0, 0, 0]) && both.short && same(both.z, [1, 0, 1, 0]), 'never over the largest size');
const room = sized(box, [3, 1, 2, 4]);
is(same(trimBy(room), [-3, -1, -2, -4]) && same(sized(room, trimBy(room)), box), 'what is empty round the outside goes again');
is(same(trimBy(room, 'lr'), [-2, -1, -2, -4]) && same(trimBy(room, 'none', [1, 0]), [-1, 0, -2, -4]), 'alike on mirrored sides, and a tile to keep stays');
is(trimBy(box) === null && trimBy({ ...box, t: ' '.repeat(80) }) === null, 'a full map and an empty one stay');
const spawn = new Edit(room);
spawn.spawn('red', 0, 5, 3);
is(trimBy(spawn.done())?.[0] === undefined || trimBy(spawn.done())[0] === 0, 'a spawn point on empty space keeps its place');

/* ---------- several people: a room and its pages with lines between them ---------- */
let slow = () => 0;
class Line {
  readyState = 1;
  way = [];
  constructor(from) {
    this.other = from;
  }
  accept() {}
  send(s) {
    const o = this.other;
    if (this.readyState !== 1) return;
    /* each after its time, but always in their order */
    this.way.push(s);
    setTimeout(() => {
      const next = this.way.shift();
      if (o.readyState === 1) o.take(next);
    }, slow());
  }
  close(code = 1000) {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    const o = this.other;
    this.gone?.(code);
    setTimeout(() => {
      if (o.readyState !== 1) return;
      o.readyState = 3;
      o.gone?.(code);
    }, 0);
  }
  serializeAttachment(v) {
    this.v = structuredClone(v);
  }
  deserializeAttachment() {
    return structuredClone(this.v);
  }
}
let cut = false;
function service(doc) {
  const lines = new Set(),
    kept = new Map();
  const ctx = {
    blockConcurrencyWhile: (f) => f(),
    getWebSockets: () => [...lines].filter((l) => l.readyState === 1),
    acceptWebSocket: (l) => {
      lines.add(l);
      l.take = (s) => r.webSocketMessage(l, s);
      l.gone = () => r.webSocketClose(l);
    },
    storage: {
      get: async (k) => structuredClone(kept.get(k)),
      put: async (k, v) => void kept.set(k, structuredClone(v)),
      getAlarm: async () => Date.now() + 1e10,
      setAlarm: async () => {},
      deleteAll: async () => kept.clear(),
    },
  };
  const env = { METER: { idFromName: () => 0, get: () => ({ fetch: async () => ({ status: 200 }) }) } },
    r = new Room(ctx, env);
  return { r, start: () => r.fetch({ method: 'POST', url: 'http://x/', headers: { get: () => null }, text: async () => JSON.stringify(doc) }) };
}
let there;
globalThis.window = globalThis;
globalThis.location = { origin: 'http://x', pathname: '/' };
const stored = new Map();
globalThis.localStorage = {
  getItem: (k) => stored.get(k) ?? null,
  setItem: (k, v) => void stored.set(k, v),
  removeItem: (k) => void stored.delete(k),
};
globalThis.Response = class {
  constructor(body, o) {
    Object.assign(this, { status: 200 }, o);
  }
  clone() {
    return this;
  }
  async json() {
    return null;
  }
};
globalThis.fetch = async () => new Response('', { status: 426 });
globalThis.WebSocketPair = class {
  constructor() {
    this[0] = new Line(null);
    this[1] = new Line(this[0]);
    this[0].other = this[1];
  }
};
globalThis.WebSocket = class {
  readyState = 0;
  constructor(url) {
    if (cut) return void setTimeout(() => this.onclose?.({ code: 1006 }), 1);
    void there.r.fetch({ method: 'GET', url: url.replace(/^ws/, 'http'), headers: { get: () => 'websocket' } }).then(({ webSocket: l }) => {
      if (this.readyState) return l.close();
      this.l = l;
      this.readyState = 1;
      l.take = (s) => this.onmessage?.({ data: s });
      l.gone = (code) => {
        this.readyState = 3;
        this.onclose?.({ code });
      };
    });
  }
  send(s) {
    this.l.send(s);
  }
  close() {
    this.readyState ||= 3;
    this.l?.close();
  }
};
let people = 0;
/* a page: its map moves as together.ts moves it, and it draws as tools.ts draws */
class Page {
  told = [];
  constructor(cid = `person-${++people}-xx`, had = null) {
    this.cid = cid;
    this.map = had;
    this.s = new Session('r', 'P', cid, { doc: () => (this.map = this.s.view()), look() {}, pointers() {}, say: (t) => this.told.push(t) }, had);
  }
  paint(id, cells, sym = 'none') {
    const { z } = growBy(this.map, cells, sym),
      [dx, dy] = z ?? [0, 0];
    if (z && !this.s.grow(z)) throw new Error('no room');
    const from = sized(this.map, z),
      e = new Edit(from);
    for (const [x, y] of cells) e.set(x + dx, y + dy, BY_ID[id]);
    this.s.change(from, e.done());
  }
  get quiet() {
    return this.s.state === 'on' && !this.s.open.length;
  }
}
const calm = async (...l) => {
  for (let i = 0; i < 1500 && !l.every((p) => p.quiet); i++) await rest(5);
  await rest(60);
};
async function open(n, doc = blank(10, 8)) {
  stored.clear();
  there = service(doc);
  await there.start();
  const l = Array.from({ length: n }, () => new Page());
  await calm(...l);
  return l;
}
const end = (l) => l.forEach((p) => p.s.close()),
  count = (m, c) => m.t.split(c).length - 1,
  alike = (l) => l.every((p) => same(p.map, there.r.b.doc()));

{
  slow = () => 15;
  const l = await open(2),
    [a, b] = l;
  a.paint('spike', [[-3, 2]]);
  is(a.map.w === 13 && at(a.map, 0, 2) === '*', 'your own map is larger at once');
  b.paint('bomb', [[-2, 5]]);
  await calm(...l);
  is(alike(l) && a.map.w === 13 && at(a.map, 0, 2) === '*' && at(a.map, 1, 5) === '@', 'two people past the same edge at once: one larger edge, both pieces where they were put');
  a.paint('spike', [[4, -1]]);
  b.paint('bomb', [[14, 6]]);
  await calm(...l);
  is(alike(l) && a.map.w === 15 && a.map.h === 9 && count(a.map, '*') === 2 && count(a.map, '@') === 2, 'and past different edges');
  a.paint('spike', [[-1, 0]]);
  a.paint('spike', [[-1, 0]]);
  a.paint('spike', [[-1, 0]]);
  b.s.size([1, 0, 0, 0]);
  await calm(...l);
  is(alike(l) && count(a.map, '*') === 5 && a.map.w >= 18, 'three times past the edge before the first answer, and a column by hand');
  a.s.undo();
  await calm(...l);
  is(alike(l) && count(a.map, '*') === 4 && count(a.map, '@') === 2, 'undo takes back the piece and nobody else\'s');
  a.s.redo();
  await calm(...l);
  is(alike(l) && count(a.map, '*') === 5, 'and redo brings it again');
  /* the line breaks: both go on drawing */
  cut = true;
  a.s.ws.l.close();
  await rest(30);
  a.paint('spike', [[-2, 3]]);
  a.paint('spike', [[-1, 4]]);
  b.paint('bomb', [[-1, 6]]);
  await rest(100);
  const [stars, w] = [count(a.map, '*'), b.map.w];
  cut = false;
  await calm(...l);
  is(alike(l) && count(a.map, '*') === stars && a.map.w === w + 2 && a.told.length === 0, 'drawn past the edge while the line was gone: it finds its place');
  /* the page is closed before anything was sent, and opened again */
  cut = true;
  a.s.ws.l.close();
  await rest(30);
  a.paint('spike', [[-2, 1]]);
  const had = a.map,
    n = count(had, '*');
  a.s.close(true);
  b.paint('bomb', [[3, -1]]);
  await rest(60);
  cut = false;
  l[0] = new Page(a.cid, had);
  await calm(...l);
  is(alike(l) && count(l[0].map, '*') === n && l[0].map.w === had.w, 'and from a page that was closed in between');
  end(l);
}
/* anything, in any order */
let seed = 1;
const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647,
  whole = (n) => Math.floor(chance() * n);
let odd = 0;
const rounds = Number(process.argv[2] ?? 25);
for (let k = 1; k <= rounds; k++) {
  seed = k * 7919;
  slow = () => whole(25);
  const l = await open(2 + whole(3));
  let bad = '';
  for (let i = 0; i < 60; i++) {
    const p = l[whole(l.length)],
      what = chance();
    try {
      if (!p.map) continue;
      if (what < 0.65) {
        const past = () => [whole(p.map.w + 6) - 3, whole(p.map.h + 6) - 3];
        p.paint(['spike', 'bomb', 'wall', 'button', 'gateOff', 'portal'][whole(6)], [past(), past()], ['none', 'none', 'lr', 'half'][whole(4)]);
      } else if (what < 0.78) p.s.undo();
      else if (what < 0.84) p.s.redo();
      else if (what < 0.92) p.s.size([[1, 0, 0, 0], [0, -1, 0, 0], [-1, 0, 0, 0], [0, 0, -1, 1]][whole(4)]);
      else if (what < 0.95) p.s.ws?.l?.close();
    } catch (e) {
      bad ||= e.stack;
    }
    await rest(whole(12));
  }
  await calm(...l);
  if (bad || !alike(l) || l.some((p) => p.map.w > 200 || p.map.h > 200)) {
    odd++;
    const b = there.r.b.doc(),
      p = l.find((q) => !same(q.map, b));
    if (p) console.log(`page and room: ${same(p.s.view(), b) ? 'only the picture is old' : 'different'}, tiles ${[...p.map.t].filter((c, i) => c !== b.t[i]).length}`);
    console.log(`round ${k}: ${bad || l.map((p) => `${p.s.state} ${p.s.open.length} ${p.map.w}x${p.map.h}`).join(', ')}`);
  }
  end(l);
}
is(!odd, `${rounds} rounds of two to four people doing anything at once: everybody ends with the same map`);
rmSync(out, { recursive: true, force: true });
console.log(faults ? `${faults} faults` : 'The sizes are good.');
process.exit(faults ? 1 : 0);
