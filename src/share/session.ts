/* Drawing together: the page's side of a room (rooms/room.ts). Your change shows at once and goes to the room; the
   room's order decides, and yours are laid on top until it has them. Undo takes back your own changes only, and leaves
   alone what somebody else has changed since. Loaded when somebody draws together. */
import { Board, diff, movePatch, nothing, type Patch, type Size } from '../map/slots';
import { SIDE_MAX, type MapDoc } from '../map/map';

export interface Person {
  id: number;
  name: string;
  color: number;
}
export interface Line {
  n: string;
  c: number;
  s: string;
}
interface Step {
  set: Patch;
  was: Patch;
  size?: Size;
  n?: number;
}
/* z with grew: the map got larger because you drew past an edge. That shows at once, and everything after it in the
   list means the larger map, so it waits until the room has the size too. */
interface Sent {
  n: number;
  g: number;
  p?: Patch;
  z?: Size;
  grew?: boolean;
  out?: boolean;
  q?: number;
}
interface Seen {
  c: [number, number] | null;
  b: [number, number, number, number] | null;
  at: number;
  x: number;
  y: number;
  bx: number;
  by: number;
}
export const COLORS = [
  '#ffd23f',
  '#5ad1ff',
  '#7ee787',
  '#ff8ad4',
  '#ffa04d',
  '#b79bff',
  '#4de0c0',
  '#ff7b72',
  '#c8e04d',
  '#9ab8ff',
  '#e0b0a0',
  '#d0d6e8',
];
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class Session {
  you = 0;
  people: Person[] = [];
  chat: Line[] = [];
  state: 'joining' | 'on' | 'away' | 'rest' | 'over' = 'joining';
  private base: Board | null = null;
  private g = 0;
  private n = 0;
  private kept = 0;
  private open: Sent[] = [];
  private late: Sent[] = []; /* sent and not answered; answered and not yet written down there */
  private back: Step[] = [];
  private forth: Step[] = [];
  private after: { n: number; go: () => void } | null = null;
  private ws: WebSocket | null = null;
  private tries = 0;
  private timer = 0;
  private shut = false;
  private seen = new Map<number, Seen>();
  private mine = '';
  private told = 0;
  /* doc: the map changed (z: its size, own: by you); look: people, chat or the line changed; pointers: draw again */
  constructor(
    readonly room: string,
    private name: string,
    private cid: string,
    private on: { doc(d: MapDoc, z?: Size, own?: boolean): void; look(): void; pointers(): void; say(t: string): void },
    had: MapDoc | null = null,
  ) {
    /* what was drawn and not sent when this page was closed or loaded again */
    try {
      const v = JSON.parse(localStorage.getItem(`ce.w.${room}`) ?? 'null') as { cid: string; g: number; l: Sent[] } | null;
      if (v?.cid === cid && Array.isArray(v.l)) {
        this.open = v.l.map((s) => ({ ...s, out: false }));
        this.n = Math.max(0, ...v.l.map((s) => s.n));
        if (had && Number.isInteger(v.g)) {
          this.g = v.g;
          this.base = Board.of(had);
          /* it was kept with its larger size, and that is in the list too */
          for (const s of [...v.l].reverse()) if (s.z && s.grew) this.base.resize(s.z.map((k) => 0 - k) as Size);
        }
      }
    } catch {
      /* no storage */
    }
    if (typeof addEventListener === 'function') addEventListener('pagehide', this.note);
    this.dial();
  }
  private note = () => {
    const l = [...this.late, ...this.open],
      k = `ce.w.${this.room}`;
    try {
      if (!this.shut) localStorage.setItem(k, JSON.stringify({ cid: this.cid, g: this.g, l }));
      else localStorage.removeItem(k);
    } catch {
      /* full or no storage */
    }
  };
  private dial() {
    if (this.shut) return;
    const ws = (this.ws = new WebSocket(
      `${location.origin.replace(/^http/, 'ws')}/room/${this.room}?c=${this.cid}&n=${encodeURIComponent(this.name)}`,
    ));
    /* a line can die without a word: no answer for a while, and it is made anew */
    this.watch(() => this.state !== 'on', 15000);
    ws.onmessage = (e) => {
      if (ws === this.ws) this.hear(JSON.parse(e.data as string));
    };
    ws.onclose = (e) => {
      if (ws !== this.ws || this.shut) return;
      if (e.code === 4001) {
        this.end('This map is open in another window of yours, so this one stopped drawing together.');
        return;
      }
      if (e.code === 4010) {
        this.rest();
        return;
      }
      if (this.state !== 'over') this.lost();
    };
  }
  private lost() {
    const ws = this.ws;
    this.ws = null;
    this.seen.clear();
    ws?.close();
    if (this.state !== 'rest') this.state = this.base ? 'away' : 'joining';
    this.on.look();
    clearTimeout(this.timer);
    if (this.tries >= 2) {
      void this.why();
      return;
    }
    this.again();
  }
  private again() {
    this.timer = window.setTimeout(() => this.dial(), Math.min(15000, 500 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6));
  }
  /* a browser does not say why a line is refused, so the site is asked: is the free plan's day used up? */
  private async why() {
    let r: Response | null = null;
    try {
      r = await fetch(`/room/${this.room}`);
    } catch {
      /* no connection at all */
    }
    if (this.shut) return;
    if (r && (await dayUsed(r))) {
      this.rest();
      return;
    }
    if (this.state === 'rest') {
      this.state = this.base ? 'away' : 'joining';
      this.on.look();
    }
    this.again();
  }
  /* alone until tomorrow: what you draw is kept, and sent when the room is back */
  private rest() {
    const ws = this.ws;
    this.ws = null;
    this.seen.clear();
    ws?.close();
    if (!this.base) {
      this.end(TOMORROW);
      return;
    }
    if (this.state !== 'rest') this.on.say(TOMORROW);
    this.state = 'rest';
    this.people = [];
    this.note();
    this.on.look();
    this.on.pointers();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.dial(), 900000 * (1 + Math.random()));
  }
  private eye = 0;
  private watch(still: () => boolean, ms = 8000) {
    const ws = this.ws;
    clearTimeout(this.eye);
    this.eye = window.setTimeout(() => {
      this.eye = 0;
      if (!this.shut && ws && ws === this.ws && still()) this.lost();
    }, ms);
  }
  private end(why: string) {
    this.state = 'over';
    this.shut = true;
    this.note();
    if (typeof removeEventListener === 'function') removeEventListener('pagehide', this.note);
    this.ws?.close();
    this.ws = null;
    this.people = [];
    this.seen.clear();
    this.on.say(why);
    this.on.look();
  }
  close(comesBack = false) {
    if (comesBack) this.note();
    this.shut = true;
    this.state = 'over';
    if (!comesBack) this.note();
    if (typeof removeEventListener === 'function') removeEventListener('pagehide', this.note);
    clearTimeout(this.timer);
    clearTimeout(this.eye);
    this.ws?.close();
    this.ws = null;
  }
  private send(m: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  /* sends what may go: all up to a size that has no answer yet */
  private flow() {
    if (this.state !== 'on') return;
    for (const s of this.open) {
      if (!s.out) {
        s.out = true;
        /* a size set by hand is meant for the map as it was then */
        if (!s.z || s.grew) s.g = this.g;
        this.ship(s);
      }
      if (s.grew) return;
    }
  }
  private ship(s: Sent) {
    if (!this.eye) {
      const { n } = s;
      this.watch(() => this.open.some((o) => o.n <= n));
    }
    this.send(s.z ? { t: 'size', n: s.n, g: s.g, z: s.z } : { t: 'op', n: s.n, g: s.g, p: s.p });
  }
  /* the map as you see it: the room's, and yours on top */
  view(): MapDoc {
    return this.top().doc();
  }
  private top(): Board {
    const b = this.base!.copy();
    for (const s of this.open)
      if (s.p) b.apply(s.p);
      else if (s.grew) b.resize(s.z!);
    return b;
  }
  /* The room's map changed its size by z and is w by h now: what is yours and not there yet moves along. Where you grew
     the same side at the same time, you both get one larger edge and not two. Says how far things moved for you.
     but: a step that knows it already. */
  private moveMine(z: Size, g: number, w: number, h: number, but = -1): Size {
    const left = [...z];
    let [dx, dy] = z;
    for (const o of this.open) {
      if (o.p) {
        o.p = movePatch(o.p, [dx, dy, 0, 0], w, h);
        o.g = g;
      } else if (o.grew) {
        const was = o.z!,
          now = was.map((v, i) => (v ? Math.max(0, v - left[i]) : 0)) as Size;
        left.forEach((v, i) => (left[i] = was[i] ? Math.max(0, v - was[i]) : v));
        const over = (side: number, a: number, b: number) => {
          for (let n = side + now[a] + now[b] - SIDE_MAX; n > 0; n--) now[now[b] ? b : a]--;
        };
        over(w, 0, 2);
        over(h, 1, 3);
        o.z = now;
        dx += now[0] - was[0];
        dy += now[1] - was[1];
        w += now[0] + now[2];
        h += now[1] + now[3];
      }
    }
    this.moveSteps([dx, dy, 0, 0], w, h, but);
    return [dx, dy, 0, 0];
  }
  private moveSteps(z: Size, w: number, h: number, but = -1) {
    for (const l of [this.back, this.forth])
      for (const e of l)
        if (e.n !== but) {
          e.set = movePatch(e.set, z, w, h);
          e.was = movePatch(e.was, z, w, h);
        }
  }
  /* growing that is not needed any more goes; the rest gets new numbers, for the room takes each number once */
  private renumber() {
    this.open = this.open.filter((o) => !o.grew || o.z!.some((v) => v > 0));
    const i = this.open.findIndex((o) => o.grew);
    if (i < 0) return;
    for (const o of this.open.slice(i)) {
      const n = ++this.n;
      for (const e of this.back) if (e.n === o.n) e.n = n;
      if (this.after?.n === o.n) this.after.n = n;
      o.n = n;
      o.out = false;
    }
  }
  private hear(m: {
    t: string;
    why: string;
    you: number;
    q: number;
    g: number;
    moves?: { g: number; z: Size; w: number; h: number }[];
    doc: MapDoc;
    chat: Line[];
    last: number;
    who: Person[];
    by: number;
    n: number & string;
    p: Patch;
    z: Size;
    c: unknown;
    b: unknown;
    s: string;
  }) {
    switch (m.t) {
      case 'bye':
        this.end(
          m.why === 'full'
            ? 'Twelve people are drawing there already. Try again later.'
            : m.why === 'gone'
              ? 'This shared map is gone. Shared maps are deleted 30 days after their last use.'
              : 'This page is too old for this shared map. Load it again.',
        );
        return;
      case 'all': {
        clearTimeout(this.eye);
        this.eye = 0;
        this.you = m.you;
        const had = !!this.base,
          from = this.g;
        this.g = m.g;
        this.base = Board.of(m.doc);
        this.chat = m.chat;
        this.people = m.who;
        this.state = 'on';
        this.tries = 0;
        this.mine = '';
        /* what it does not have, it gets again: a change on its way when the line broke, or one the room had not written down */
        this.n = Math.max(this.n, m.last);
        const lost = this.late.filter((s) => s.n > m.last && s.p);
        /* growing stays in the list even when the room took it: moveMine() then finds it done */
        this.open = this.open.filter((s) => s.n > m.last || s.grew);
        this.late = [];
        const moves = (m.moves ?? []).filter((v) => v.g > from);
        let by: Size | undefined;
        if (had && moves.length === m.g - from) {
          for (const v of moves) {
            for (const s of lost) if (s.g < v.g) ((s.p = movePatch(s.p!, v.z, v.w, v.h)), (s.g = v.g));
            const [x, y] = this.moveMine(v.z, v.g, v.w, v.h);
            by = [(by?.[0] ?? 0) + x, (by?.[1] ?? 0) + y, 0, 0];
          }
        } else if (this.open.some((s) => s.grew)) {
          /* away for so long that nobody knows any more where it would go */
          this.open = this.open.slice(
            0,
            this.open.findIndex((s) => s.grew),
          );
          this.on.say('What you drew past the edge while you were away did not fit the shared map any more, so it was taken back.');
        }
        this.renumber();
        this.open = [...lost, ...this.open];
        for (const s of this.open) s.out = false;
        this.flow();
        this.on.doc(this.view(), by);
        this.on.look();
        return;
      }
      case 'op':
      case 'size':
      case 'no': {
        const own = m.t === 'no' || m.by === this.you,
          i = own ? this.open.findIndex((s) => s.n === m.n) : -1;
        if (m.t === 'no' && this.open[i]?.grew && this.open[i].g !== this.g) {
          /* somebody else's size came first; yours was fitted to it when theirs came in, and goes again */
          this.renumber();
          this.flow();
          return;
        }
        const s = i >= 0 ? this.open.splice(i, 1)[0] : null;
        /* (the room writes a size down at once) */
        if (s?.p && m.t !== 'no') this.late.push({ ...s, q: m.q });
        if (m.t === 'op') this.base!.apply(m.p);
        let by: Size | undefined;
        if (m.t === 'size') {
          this.base!.resize(m.z);
          this.g = m.g;
          if (s?.grew) for (const o of this.open) o.g = m.g;
          else by = this.moveMine(m.z, m.g, this.base!.w, this.base!.h, own ? m.n : -1);
        }
        if (m.t === 'no' && s?.z) this.back = this.back.filter((e) => e.n !== m.n);
        if (m.t === 'no') this.on.say('That change did not fit the shared map any more, so it was taken back.');
        /* where you grew yourself you see it already */
        if (!own || (m.t !== 'op' && !s?.grew)) this.on.doc(this.view(), by, own);
        this.flow();
        if (this.after?.n === m.n && own) {
          const a = this.after;
          this.after = null;
          if (m.t === 'size') a.go();
        }
        return;
      }
      case 'kept':
        this.kept = m.q;
        this.late = this.late.filter((s) => s.q! > this.kept);
        return;
      case 'who': {
        this.people = m.who;
        const ids = new Set(m.who.map((p) => p.id));
        for (const k of this.seen.keys()) if (!ids.has(k)) this.seen.delete(k);
        this.on.look();
        this.on.pointers();
        return;
      }
      case 'say':
        this.chat = [...this.chat, { n: m.n, c: m.c as number, s: m.s }].slice(-30);
        this.on.look();
        return;
      case 'p': {
        const c = m.c as Seen['c'],
          b = m.b as Seen['b'],
          o = this.seen.get(m.by);
        this.seen.set(m.by, {
          c,
          b,
          at: performance.now(),
          x: o?.c ? o.x : (c?.[0] ?? 0),
          y: o?.c ? o.y : (c?.[1] ?? 0),
          bx: o?.b ? o.bx : (b?.[0] ?? 0),
          by: o?.b ? o.by : (b?.[1] ?? 0),
        });
        this.on.pointers();
      }
    }
  }
  private put(p: Patch) {
    this.open.push({ n: ++this.n, g: this.g, p });
    this.flow();
    if (this.state !== 'on') this.note();
  }
  /* a change you made: from the map you started it on to the map after it */
  change(from: MapDoc, to: MapDoc): boolean {
    if (!this.base) return false;
    return this.patch(diff(from, to));
  }
  /* size: what the map moved by just now, for the page */
  patch(set: Patch, size?: Size): boolean {
    if (!this.base) return false;
    if (nothing(set)) {
      this.on.doc(this.view(), size);
      return true;
    }
    this.back.push({ set, was: this.top().at(set) });
    if (this.back.length > 200) this.back.shift();
    this.forth = [];
    this.put(set);
    this.on.doc(this.view(), size);
    return true;
  }
  /* room for what you draw past an edge: at once here, and in the room as soon as it can be */
  grow(z: Size): boolean {
    if (!this.base) return false;
    const last = this.open[this.open.length - 1];
    if (last?.grew && !last.out) last.z = last.z!.map((v, i) => v + z[i]) as Size;
    else this.open.push({ n: ++this.n, g: this.g, z: [...z], grew: true });
    const { w, h } = this.top();
    this.moveSteps(z, w, h);
    this.flow();
    if (this.state !== 'on') this.note();
    return true;
  }
  size(z: Size) {
    if (!this.base || this.state !== 'on') {
      this.on.say('You can change the size when the connection is back.');
      return;
    }
    const b = this.top(),
      was = b.copy();
    was.resize(z);
    const inv = z.map((v) => -v) as Size,
      cut = was.copy();
    cut.resize(inv);
    /* what falls off the edge comes back with undo */
    this.back.push({ set: { T: [], S: [] }, was: diff(cut.doc(), b.doc()), size: inv, n: this.n + 1 });
    this.forth = [];
    this.resize(z);
  }
  private resize(z: Size, go?: () => void) {
    const n = ++this.n;
    this.open.push({ n, g: this.g, z });
    if (go) this.after = { n, go };
    this.flow();
  }
  /* a size of yours the room has not answered yet */
  get sizing() {
    return this.open.some((s) => !!s.z && !s.grew);
  }
  get canUndo() {
    return this.back.length > 0;
  }
  get canRedo() {
    return this.forth.length > 0;
  }
  undo() {
    this.turn(this.back, this.forth);
  }
  redo() {
    this.turn(this.forth, this.back);
  }
  private turn(from: Step[], to: Step[]) {
    if (!this.base) return;
    if (from[from.length - 1]?.size && this.state !== 'on') {
      this.on.say('You can change the size when the connection is back.');
      return;
    }
    const s = from.pop();
    if (!s) return;
    if (s.size) {
      const b = this.top(),
        z = s.size,
        small = b.copy();
      small.resize(z);
      const again = small.copy(),
        inv = z.map((v) => -v) as Size;
      again.resize(inv);
      const lost = diff(again.doc(), b.doc()),
        { was } = s;
      this.resize(z, () => {
        to.push({ set: { T: [], S: [] }, was: lost, size: inv });
        if (!nothing(was)) {
          this.put(was);
          this.on.doc(this.view());
        }
        this.on.look();
      });
      return;
    }
    /* only where your change still stands */
    const now = this.top().at(s.set),
      T: Patch['T'] = [],
      S: Patch['S'] = [];
    s.set.T.forEach(([x, y, r], i) => {
      for (let k = 0; k < r.length; k++)
        if (now.T[i][2][k] === r[k] && s.was.T[i]?.[2][k] !== r[k]) {
          const l = T[T.length - 1];
          if (l && l[1] === y && l[0] + l[2].length === x + k) l[2] += s.was.T[i][2][k];
          else T.push([x + k, y, s.was.T[i][2][k]]);
        }
    });
    s.set.S.forEach(([k, v], i) => {
      if (eq(now.S[i][1], v)) S.push([k, s.was.S[i][1]]);
    });
    const p = { T, S };
    if (nothing(p)) {
      this.on.say('Somebody else has changed that since, so it stays.');
      this.on.look();
      return;
    }
    to.push({ set: p, was: this.top().at(p) });
    this.put(p);
    this.on.doc(this.view());
  }
  say(s: string) {
    if (s.trim()) this.send({ t: 'say', s });
  }
  rename(n: string) {
    this.name = n;
    this.send({ t: 'name', name: n });
  }
  /* where you point and roll: at most seven times a second, and only when it changed */
  tell(c: [number, number] | null, b: [number, number, number, number] | null) {
    const t = performance.now();
    if (t - this.told < 140 || this.people.length < 2 || this.ws?.readyState !== 1) return;
    const r = (v: number) => Math.round(v * 20) / 20,
      m = JSON.stringify({ t: 'p', c: c?.map(r) ?? null, b: b?.map(r) ?? null });
    if (m === this.mine) return;
    this.mine = m;
    this.told = t;
    this.ws.send(m);
  }
  /* the others' pointers and balls; true while something still moves */
  draw(g: CanvasRenderingContext2D, z: number): boolean {
    let moves = false;
    const now = performance.now();
    for (const p of this.people) {
      const s = this.seen.get(p.id),
        col = COLORS[p.color % COLORS.length];
      if (!s || p.id === this.you) continue;
      if (s.b) {
        /* where it is by now, going on as it went for a moment */
        const t = Math.min(0.2, (now - s.at) / 1000),
          tx = s.b[0] + s.b[2] * t,
          ty = s.b[1] + s.b[3] * t,
          far = Math.hypot(tx - s.bx, ty - s.by) > 3;
        s.bx = far ? tx : s.bx + (tx - s.bx) * 0.3;
        s.by = far ? ty : s.by + (ty - s.by) * 0.3;
        moves ||= Math.hypot(s.b[2], s.b[3]) > 0.05 || Math.hypot(tx - s.bx, ty - s.by) > 0.02;
        g.fillStyle = col;
        g.strokeStyle = '#0b0e18';
        g.lineWidth = 0.07;
        g.beginPath();
        g.arc(s.bx, s.by, 0.45, 0, 7);
        g.fill();
        g.stroke();
        this.tag(g, p.name, s.bx, s.by - 0.6 - 9 / z, col, z, true);
      }
      if (s.c) {
        s.x += (s.c[0] - s.x) * 0.3;
        s.y += (s.c[1] - s.y) * 0.3;
        moves ||= Math.hypot(s.c[0] - s.x, s.c[1] - s.y) > 0.02;
        const u = 1 / z;
        g.fillStyle = col;
        g.strokeStyle = '#0b0e18';
        g.lineWidth = 1.2 * u;
        g.beginPath();
        g.moveTo(s.x, s.y);
        g.lineTo(s.x, s.y + 16 * u);
        g.lineTo(s.x + 4.5 * u, s.y + 12 * u);
        g.lineTo(s.x + 11 * u, s.y + 11.5 * u);
        g.closePath();
        g.fill();
        g.stroke();
        if (!s.b) this.tag(g, p.name, s.x + 12 * u, s.y + 24 * u, col, z, false);
      }
    }
    return moves;
  }
  private tag(g: CanvasRenderingContext2D, t: string, x: number, y: number, col: string, z: number, mid: boolean) {
    g.save();
    g.translate(x, y);
    g.scale(1 / z, 1 / z);
    g.font = '600 12px system-ui';
    const w = g.measureText(t).width + 10;
    if (mid) g.translate(-w / 2, 0);
    g.fillStyle = col;
    g.beginPath();
    g.roundRect(0, -9, w, 18, 5);
    g.fill();
    g.fillStyle = '#10131f';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText(t, 5, 0.5);
    g.restore();
  }
}
export const TOMORROW = 'Drawing together has reached its limit for today and comes back tomorrow; until then you can go on drawing alone.';
/* the site says so itself, or its function is not run any more today: then the answer is not one of ours */
async function dayUsed(r: Response): Promise<boolean> {
  const v = (await r
    .clone()
    .json()
    .catch(() => null)) as { tomorrow?: number } | null;
  return v ? !!v.tomorrow : r.status < 500;
}
/* a new room for this map: its name in the link */
export async function newRoom(doc: MapDoc): Promise<string> {
  let r: Response;
  try {
    r = await fetch('/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(doc) });
  } catch {
    throw new Error('There is no connection. Try again.');
  }
  if (await dayUsed(r)) throw new Error(TOMORROW);
  const v = (await r.json().catch(() => null)) as { room?: string; error?: string } | null;
  if (!r.ok || !v?.room) throw new Error(v?.error ?? 'Drawing together does not work here right now.');
  return v.room;
}
