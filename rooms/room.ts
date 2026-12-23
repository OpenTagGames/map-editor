/* The room of "Draw together": one Durable Object a room. It holds the map, gives every change its place in the order
   and passes it on; it says who is there, passes pointers, balls and a small chat, and forgets the room 30 days after
   its last use. It sleeps while nobody does anything (WebSocket hibernation). It knows no accounts, keeps no addresses
   and takes nothing but a map.
   Reached only through the page's own site (site/worker.js): /room (POST a map: a new room), /room/<id> (WebSocket). */
import { Board, movePatch, okDoc, okPatch, okSize, type Patch, type Size } from '../src/map/slots';

interface Me {
  id: number;
  cid: string;
  name: string;
  color: number;
}
interface Kept {
  doc: ReturnType<Board['doc']>;
  q: number;
  g: number;
  moves: { g: number; z: Size; w: number; h: number }[];
  last: [string, number][];
  chat: { n: string; c: number; s: string }[];
  ids: number;
}
const DAYS = 30 * 86400000,
  PEOPLE = 12,
  BIG = 700000;
const read = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const plain = (v: unknown, n: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

interface Env {
  METER: DurableObjectNamespace;
  SECONDS_A_DAY?: string;
  MESSAGES_A_DAY?: string;
}
const DAY = 86400000,
  midnight = () => (Math.floor(Date.now() / DAY) + 1) * DAY;
/* asks the day's meter for leave; no answer counts as no */
const leave = async (env: Env, s: number, m: number): Promise<boolean> => {
  try {
    return (await env.METER.get(env.METER.idFromName('day')).fetch(`https://meter/?s=${Math.ceil(s)}&m=${m}`)).status === 200;
  } catch {
    return false;
  }
};
/* One for all rooms: how long rooms were awake today and how many messages they took. Over the day's amount nobody
   draws together until midnight UTC. So the cost has an end on any plan, also on one that bills what goes over it. */
export class Meter implements DurableObject {
  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}
  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url).searchParams,
      day = Math.floor(Date.now() / DAY),
      v = await this.ctx.storage.get<{ day: number; s: number; m: number }>('day'),
      d = v?.day === day ? v : { day, s: 0, m: 0 };
    const over = () => d.s >= Number(this.env.SECONDS_A_DAY ?? 72000) || d.m >= Number(this.env.MESSAGES_A_DAY ?? 500000);
    if (over()) return new Response('full', { status: 507 });
    d.s += Math.max(0, Number(u.get('s')) || 0);
    d.m += Math.max(0, Number(u.get('m')) || 0);
    await this.ctx.storage.put('day', d);
    return new Response('ok', { status: over() ? 507 : 200 });
  }
}

export class Room implements DurableObject {
  private b: Board | null = null;
  private k: Omit<Kept, 'doc'> = { q: 0, g: 0, moves: [], last: [], chat: [], ids: 0 };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private full = 0; /* until when nobody draws here: the day is used up, or nothing can be written down */
  private awake = 0;
  private took = 0;
  private lastAt = 0;
  private asking = false;
  /* counted here and told to the meter now and then; a room stays awake about ten seconds after its last message */
  private async count(m: number) {
    const now = Date.now();
    this.awake += Math.min(10, (now - this.lastAt) / 1000);
    this.lastAt = now;
    this.took += m;
    if (this.asking || (this.awake < 300 && this.took < 2000)) return;
    this.asking = true;
    const s = this.awake,
      n = this.took;
    this.awake = 0;
    this.took = 0;
    const ok = await leave(this.env, s, n);
    this.asking = false;
    if (!ok) {
      await this.keep();
      this.rest(midnight());
    }
  }
  private rest(until: number) {
    this.full = until;
    for (const w of this.ctx.getWebSockets())
      try {
        w.close(4010, 'tomorrow');
      } catch {
        /* closing */
      }
  }
  private pace = new Map<WebSocket, { n: number; at: number; say: number }>();
  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    ctx.blockConcurrencyWhile(async () => {
      const v = await ctx.storage.get<Kept>('room');
      if (v) {
        this.b = Board.of(v.doc);
        const { doc: _, ...k } = v;
        this.k = k;
      }
    });
  }
  /* the room written down: at most every two seconds while people draw, in one row */
  private async keep() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.b) return;
    const { q } = this.k;
    /* a row holds 2 MB; a map that does not fit is not written, and the pages keep what was not */
    try {
      await this.ctx.storage.put('room', { doc: this.b.doc(), ...this.k } satisfies Kept);
    } catch {
      /* nobody draws on what is not kept: each page keeps its own unsent changes and brings them tomorrow */
      this.rest(Date.now() + 600000);
      return;
    }
    this.all({ t: 'kept', q });
  }
  private soon() {
    this.timer ??= setTimeout(() => void this.keep(), 2000);
  }
  /* used today: 30 days from now (written once a day) */
  private async used() {
    const a = await this.ctx.storage.getAlarm();
    if (!a || a < Date.now() + DAYS - 86400000) await this.ctx.storage.setAlarm(Date.now() + DAYS);
  }
  async alarm() {
    if (this.ctx.getWebSockets().length) {
      await this.ctx.storage.setAlarm(Date.now() + DAYS);
      return;
    }
    this.b = null;
    await this.ctx.storage.deleteAll();
  }
  async fetch(req: Request): Promise<Response> {
    if (Date.now() < this.full) return new Response('full', { status: 507 });
    const line = req.headers.get('upgrade') === 'websocket';
    /* coming in, or a new room, counts as twenty messages and ten seconds, and each KB kept as one more */
    const raw = req.method === 'POST' ? await req.text() : '';
    if (raw.length > BIG) return new Response('big', { status: 413 });
    if ((req.method === 'POST' || line) && !(await leave(this.env, 10, 20 + (raw.length >> 10)))) {
      this.full = midnight();
      return new Response('full', { status: 507 });
    }
    if (req.method === 'POST') {
      if (this.b) return new Response('taken', { status: 409 });
      const b = okDoc(read(raw));
      if (!b) return new Response('no map', { status: 400 });
      this.b = b;
      await this.keep();
      if (Date.now() < this.full) {
        this.b = null;
        return new Response('full', { status: 507 });
      }
      await this.used();
      return new Response('ok');
    }
    if (!line) return new Response('no', { status: 426 });
    const [out, ws] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const u = new URL(req.url),
      cid = u.searchParams.get('c') ?? '';
    const refuse = (why: string) => {
      ws.accept();
      ws.send(JSON.stringify({ t: 'bye', why }));
      ws.close(4000, 'no');
      return new Response(null, { status: 101, webSocket: out });
    };
    if (!this.b) return refuse('gone');
    if (!/^[\w-]{8,40}$/.test(cid)) return refuse('old');
    /* the same person coming back takes their own place */
    for (const w of this.ctx.getWebSockets())
      if (this.me(w)?.cid === cid) {
        try {
          w.close(4001, 'again');
        } catch {
          /* gone */
        }
      }
    const there = this.people();
    if (there.length >= PEOPLE) return refuse('full');
    const used = new Set(there.map((p) => p.color));
    let color = 0;
    while (used.has(color)) color++;
    const me: Me = { id: ++this.k.ids, cid, name: plain(u.searchParams.get('n'), 20) || 'Somebody', color };
    try {
      await this.used();
    } catch {
      this.full = Date.now() + 600000;
      return new Response('full', { status: 507 });
    }
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment(me);
    ws.send(
      JSON.stringify({
        t: 'all',
        you: me.id,
        q: this.k.q,
        g: this.k.g,
        /* the sizes it had, so that what a page drew while it was away finds its place */
        moves: this.k.moves,
        doc: this.b.doc(),
        chat: this.k.chat,
        last: this.k.last.find((l) => l[0] === cid)?.[1] ?? 0,
        who: this.people().map(({ cid: _, ...p }) => p),
      }),
    );
    this.who();
    return new Response(null, { status: 101, webSocket: out });
  }
  private me(w: WebSocket) {
    return w.readyState === 1 ? (w.deserializeAttachment() as Me | null) : null;
  }
  private people() {
    return this.ctx
      .getWebSockets()
      .map((w) => this.me(w))
      .filter((m): m is Me => !!m);
  }
  private who() {
    this.all({ t: 'who', who: this.people().map(({ cid: _, ...p }) => p) });
  }
  private all(m: unknown, but?: WebSocket) {
    const s = JSON.stringify(m);
    for (const w of this.ctx.getWebSockets())
      if (w !== but && w.readyState === 1)
        try {
          w.send(s);
        } catch {
          /* it is closing */
        }
  }
  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const me = this.me(ws),
      b = this.b;
    if (!me || !b) return;
    void this.count(1 + (typeof raw === 'string' ? raw.length >> 10 : 0));
    if (typeof raw !== 'string' || raw.length > BIG) {
      ws.close(4002, 'too big');
      return;
    }
    /* 25 a second, with room for a burst; far over it, out (the page never comes near) */
    const now = Date.now(),
      p = this.pace.get(ws) ?? { n: 0, at: now, say: 0 };
    p.n = Math.max(0, p.n - ((now - p.at) / 1000) * 25) + 1;
    p.at = now;
    this.pace.set(ws, p);
    if (p.n > 150) {
      ws.close(4003, 'too fast');
      return;
    }
    let m: { t?: string; n?: number; g?: number; p?: Patch; z?: Size; c?: unknown; b?: unknown; s?: unknown; name?: unknown };
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === 'p') {
      const nums = (v: unknown, n: number) =>
        Array.isArray(v) && v.length === n && v.every((q) => typeof q === 'number' && Math.abs(q) < 1000) ? v : null;
      if (p.n < 80) this.all({ t: 'p', by: me.id, c: nums(m.c, 2), b: nums(m.b, 4) }, ws);
      return;
    }
    if (m.t === 'say') {
      const s = plain(m.s, 200);
      if (!s || now - p.say < 700) return;
      p.say = now;
      this.k.chat = [...this.k.chat, { n: me.name, c: me.color, s }].slice(-30);
      this.all({ t: 'say', n: me.name, c: me.color, s });
      this.soon();
      return;
    }
    if (m.t === 'name') {
      me.name = plain(m.name, 20) || 'Somebody';
      ws.serializeAttachment(me);
      this.who();
      return;
    }
    if ((m.t !== 'op' && m.t !== 'size') || !Number.isInteger(m.n)) return;
    const last = this.k.last.find((l) => l[0] === me.cid);
    if (last && m.n! <= last[1]) return; /* had it already, before the line broke */
    const done = () => {
      this.k.last = [...this.k.last.filter((l) => l[0] !== me.cid), [me.cid, m.n!] as [string, number]].slice(-60);
      this.k.q++;
      this.soon();
    };
    const no = () => {
      done();
      ws.send(JSON.stringify({ t: 'no', n: m.n, q: this.k.q }));
    };
    if (m.t === 'size') {
      /* one at a time: a size meant for a map that has changed its size since is not taken */
      if (m.g !== this.k.g || !okSize(m.z, b.w, b.h)) {
        no();
        return;
      }
      b.resize(m.z);
      this.k.g++;
      this.k.moves = [...this.k.moves, { g: this.k.g, z: m.z, w: b.w, h: b.h }].slice(-60);
      done();
      /* written down before anybody hears of it: places drawn after it mean the new size */
      void this.keep();
      this.all({ t: 'size', by: me.id, n: m.n, q: this.k.q, g: this.k.g, z: m.z });
      return;
    }
    /* drawn before the map changed its size: moved along */
    let patch = m.p!,
      w = b.w,
      h = b.h;
    const g = Math.min(m.g ?? 0, this.k.g),
      late = this.k.moves.filter((v) => v.g > g);
    if (late.length !== this.k.g - g) {
      no();
      return;
    }
    for (const v of [...late].reverse()) {
      w -= v.z[0] + v.z[2];
      h -= v.z[1] + v.z[3];
    }
    if (!okPatch(patch, w, h)) {
      no();
      return;
    }
    for (const v of late) patch = movePatch(patch, v.z, v.w, v.h);
    if (patch.S.length && b.s.size + patch.S.filter((q) => q[1] !== null).length > 12000 && patch.S.some((q) => q[1] !== null)) {
      no();
      return;
    }
    b.apply(patch);
    done();
    this.all({ t: 'op', by: me.id, n: m.n, q: this.k.q, p: patch });
  }
  webSocketClose(ws: WebSocket) {
    this.pace.delete(ws);
    try {
      ws.close();
    } catch {
      /* closed */
    }
    this.who();
  }
  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws);
  }
}

/* "My maps on other devices": the drafts of one person, behind a private link. Whoever has the link has the maps; there
   is no other sign-in. At most 80 maps; forgotten a year after the last use. */
export class Shelf implements DurableObject {
  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
  async fetch(req: Request): Promise<Response> {
    const st = this.ctx.storage,
      say = (v: unknown, status = 200) =>
        new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    const id = /^[a-z0-9]{6,20}$/.exec(new URL(req.url).searchParams.get('m') ?? '')?.[0];
    const raw = req.method === 'PUT' ? await req.text() : '';
    if (raw.length > BIG) return say({ error: 'This map is too big.' }, 413);
    if (!(await leave(this.env, 1, 20 + (raw.length >> 10)))) return say({ error: 'Used up for today.', tomorrow: 1 }, 503);
    if (req.method === 'POST') {
      await st.put('is', { n: 0, day: 0 });
      await st.setAlarm(Date.now() + 366 * 86400000);
      return say({ ok: true });
    }
    const is = await st.get<{ n: number; day: number }>('is');
    if (!is) return say({ error: 'These maps are gone. They are deleted a year after their last use.' }, 404);
    const a = await st.getAlarm();
    if (!a || a < Date.now() + 360 * 86400000) await st.setAlarm(Date.now() + 366 * 86400000);
    if (req.method === 'GET' && !id) return say({ maps: (await st.get<Record<string, { at: number; gone?: 1 }>>('list')) ?? {} });
    if (req.method === 'GET') {
      const v = await st.get(`m:${id}`);
      return v ? say(v) : say({ error: 'This map is not there.' }, 404);
    }
    if (req.method !== 'PUT' || !id) return say({ error: 'Not here.' }, 405);
    /* at most 1,500 savings a day */
    const day = Math.floor(Date.now() / 86400000);
    if (is.day === day && is.n >= 1500) return say({ error: 'Too many changes today. Your maps are still kept in this browser.' }, 429);
    const v = read(raw) as { at?: number; doc?: unknown; gone?: boolean } | null,
      list = (await st.get<Record<string, { at: number; gone?: 1 }>>('list')) ?? {};
    if (!v || !Number.isFinite(v.at)) return say({ error: 'No map.' }, 400);
    const at = Math.min(v.at!, Date.now() + 60000);
    if (v.gone) {
      list[id] = { at, gone: 1 };
      await st.delete(`m:${id}`);
    } else {
      const b = okDoc(v.doc);
      if (!b) return say({ error: 'No map.' }, 400);
      if (!list[id] && Object.values(list).filter((q) => !q.gone).length >= 80)
        return say({ error: 'There is room for 80 maps. Delete one first.' }, 413);
      list[id] = { at };
      await st.put(`m:${id}`, { at, doc: b.doc() });
    }
    const gone = Object.keys(list)
      .filter((k) => list[k].gone)
      .sort((p, q) => list[q].at - list[p].at)
      .slice(100);
    for (const k of gone) delete list[k];
    await st.put({ list, is: { n: is.day === day ? is.n + 1 : 1, day } });
    return say({ ok: true, at });
  }
}

/* this Worker has no address of its own; the page's site hands rooms on */
export default { fetch: () => new Response('Not here.', { status: 404 }) };
