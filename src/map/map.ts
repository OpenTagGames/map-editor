/* The map: one character for each tile, and the JSON of its file just as it was. Anything a file holds that
   this editor doesn't know stays where it was, so a pair that comes in goes out the same. A map is never changed in
   place: an Edit makes the next one, and undo keeps the ones before. */
import { BY_C, BY_ID, GATES, canWire, isPortal, swapGate, swapTile, turnTile, type Gate, type Mat, type Piece } from './pieces';

export type P = [number, number];
interface XY {
  x: number;
  y: number;
}
export interface Spawn extends XY {
  radius: number;
  weight?: number;
}
export interface Switch {
  toggle?: { pos?: XY }[];
  timer?: unknown;
  [k: string]: unknown;
}
export interface Portal {
  destination?: XY;
  cooldown?: number;
  [k: string]: unknown;
}
export interface PairJson {
  info?: { name?: string; author?: string; gameMode?: string; [k: string]: unknown };
  switches?: Record<string, Switch>;
  fields?: Record<string, { defaultState?: string }>;
  portals?: Record<string, Portal>;
  spawnPoints?: { red?: Spawn[]; blue?: Spawn[] };
  marsballs?: XY[];
  [k: string]: unknown;
}
export interface MapDoc {
  w: number;
  h: number;
  /* the tiles, row by row */
  t: string;
  /* pixels of an opened picture in a color no piece has, by tile number: written back as they were */
  odd: Record<number, readonly number[]>;
  j: PairJson;
  /* the map of somebody it was opened from: its name, maker, number on the map site, and a mark of how it was */
  from?: From;
}
export interface From {
  name: string;
  author: string;
  id?: number;
  mark: string;
}
const markOf = (d: MapDoc) => {
  let a = 5381;
  const s = `${d.w} ${d.t}${JSON.stringify([d.j.switches, d.j.fields, d.j.portals, d.j.spawnPoints, d.j.marsballs])}`;
  for (let i = 0; i < s.length; i++) a = ((a * 33) ^ s.charCodeAt(i)) >>> 0;
  return a.toString(36);
};
export const marked = (d: MapDoc, f: Omit<From, 'mark'>): MapDoc => ({ ...d, from: { ...f, mark: markOf(d) } });
/* what a changed copy is based on; nothing while it is still the same map */
export const based = (d: MapDoc): From | null => (d.from && d.from.mark !== markOf(d) ? d.from : null);
export const SIDE_MIN = 5,
  SIDE_MAX = 200;
export const key = (x: number, y: number) => `${x},${y}`;
export const unkey = (k: string): P => {
  const i = k.indexOf(',');
  return [Number(k.slice(0, i)), Number(k.slice(i + 1))];
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isXY = (v: unknown): v is XY => isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y);

export const at = (d: MapDoc, x: number, y: number) => (x < 0 || y < 0 || x >= d.w || y >= d.h ? '' : d.t[y * d.w + x]);
export function gateAt(d: MapDoc, x: number, y: number): Gate {
  const s = d.j.fields?.[key(x, y)]?.defaultState;
  return s === 'on' || s === 'red' || s === 'blue' ? s : 'off';
}
export const pieceAt = (d: MapDoc, x: number, y: number): Piece | null => {
  const c = at(d, x, y);
  return !c ? null : c === 'g' ? GATES[gateAt(d, x, y)] : (BY_C[c] ?? null);
};
export const targetsOf = (d: MapDoc, k: string): P[] =>
  list<{ pos?: XY }>(d.j.switches?.[k]?.toggle)
    .filter((t) => isXY(t?.pos))
    .map((t) => [t.pos!.x, t.pos!.y]);
export const exitOf = (d: MapDoc, k: string): P | null => {
  const e = d.j.portals?.[k]?.destination;
  return isXY(e) ? [e.x, e.y] : null;
};
export const spawnsOf = (d: MapDoc, team: 'red' | 'blue'): Spawn[] => list<Spawn>(d.j.spawnPoints?.[team]).filter(isXY);
export const marsOf = (d: MapDoc): XY[] => list<XY>(d.j.marsballs).filter(isXY);
/* the buttons that work a tile */
export function buttonsOf(d: MapDoc, x: number, y: number): string[] {
  const out: string[] = [];
  for (const k of Object.keys(d.j.switches ?? {})) if (targetsOf(d, k).some((t) => t[0] === x && t[1] === y)) out.push(k);
  return out;
}
/* the touching gates in the same state (a gate is mostly several tiles) */
export function gateGroup(d: MapDoc, x: number, y: number): P[] {
  const c = at(d, x, y);
  if (c !== 'g') return [[x, y]];
  const s = gateAt(d, x, y),
    seen = new Set([key(x, y)]),
    out: P[] = [[x, y]];
  for (let i = 0; i < out.length; i++)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const X = out[i][0] + dx,
        Y = out[i][1] + dy,
        k = key(X, Y);
      if (seen.has(k) || at(d, X, Y) !== 'g' || gateAt(d, X, Y) !== s) continue;
      seen.add(k);
      out.push([X, Y]);
    }
  return out;
}

export function blank(w = 45, h = 27, name = 'Untitled', author = ''): MapDoc {
  let t = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t += x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.';
  return {
    w,
    h,
    t,
    odd: {},
    j: {
      info: { name, author, gameMode: 'normal' },
      switches: {},
      fields: {},
      portals: {},
      spawnPoints: { red: [], blue: [] },
      marsballs: [],
    },
  };
}

/* ---------- one change ---------- */
export class Edit {
  readonly w: number;
  readonly h: number;
  private c: string[];
  odd: Record<number, readonly number[]>;
  j: PairJson;
  /* gates placed by this edit, to join the wires of the ones they touch */
  private gates: string[] = [];
  changed = false;
  constructor(readonly from: MapDoc) {
    this.w = from.w;
    this.h = from.h;
    this.c = [...from.t];
    this.odd = from.odd;
    this.j = structuredClone(from.j);
  }
  get(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? '' : this.c[y * this.w + x];
  }
  gate(x: number, y: number) {
    return gateAt(this as unknown as MapDoc, x, y);
  }
  /* only for reading, while the edit is still going */
  peek(): MapDoc {
    return { w: this.w, h: this.h, t: this.c.join(''), odd: this.odd, j: this.j, ...(this.from.from && { from: this.from.from }) };
  }

  private dropIn(x: number, y: number) {
    for (const [k, s] of Object.entries(this.j.switches ?? {})) {
      const t = list<{ pos?: XY }>(s?.toggle);
      if (t.some((q) => q?.pos?.x === x && q.pos.y === y)) s.toggle = t.filter((q) => !(q?.pos?.x === x && q.pos.y === y));
      if (s?.toggle && !s.toggle.length && t.length) delete this.j.switches![k];
    }
    for (const p of Object.values(this.j.portals ?? {}))
      if (isObj(p) && p.destination?.x === x && p.destination.y === y) {
        delete p.destination;
        delete p.cooldown;
      }
  }
  set(x: number, y: number, p: Piece) {
    if (p.thing || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x,
      was = this.c[i],
      k = key(x, y);
    if (was === p.c && (!p.gate || this.gate(x, y) === p.gate) && !this.odd[i]) return;
    this.changed = true;
    if (this.odd[i]) {
      this.odd = { ...this.odd };
      delete this.odd[i];
    }
    this.c[i] = p.c;
    const portals = isPortal(was) && isPortal(p.c),
      wired = canWire(was) && canWire(p.c);
    if (!portals && !wired && (isPortal(was) || canWire(was))) this.dropIn(x, y);
    if (!portals && this.j.portals?.[k]) delete this.j.portals[k];
    if (was !== p.c && this.j.switches?.[k]) delete this.j.switches[k];
    if (p.gate) {
      (this.j.fields ??= {})[k] = { defaultState: p.gate };
      if (!wired) this.gates.push(k);
    } else if (this.j.fields?.[k]) delete this.j.fields[k];
    if (isPortal(p.c) && !portals) (this.j.portals ??= {})[k] = {};
    if (this.j.marsballs && p.c !== '.' && p.c !== ' ') this.dropMars(x, y);
  }
  dropMars(x: number, y: number) {
    const l = marsOf(this as unknown as MapDoc);
    if (l.some((m) => m.x === x && m.y === y)) {
      this.j.marsballs = this.j.marsballs!.filter((m) => !(m.x === x && m.y === y));
      this.changed = true;
    }
  }
  mars(x: number, y: number) {
    if (!this.get(x, y) || marsOf(this as unknown as MapDoc).some((m) => m.x === x && m.y === y)) return;
    this.j.marsballs = [...list<XY>(this.j.marsballs), { x, y }];
    this.changed = true;
  }
  spawn(team: 'red' | 'blue', x: number, y: number, radius: number, weight = 1) {
    if (!this.get(x, y) || spawnsOf(this as unknown as MapDoc, team).some((s) => s.x === x && s.y === y)) return;
    const sp = isObj(this.j.spawnPoints) ? this.j.spawnPoints : (this.j.spawnPoints = {});
    sp[team] = [...list<Spawn>(sp[team]), { x, y, radius, weight }];
    this.changed = true;
  }
  dropSpawn(x: number, y: number) {
    const sp = this.j.spawnPoints;
    if (!isObj(sp)) return;
    for (const team of ['red', 'blue'] as const) {
      const l = list<Spawn>((sp as PairJson['spawnPoints'])![team]);
      if (l.some((s) => s?.x === x && s.y === y)) {
        (sp as { red?: Spawn[]; blue?: Spawn[] })[team] = l.filter((s) => !(s?.x === x && s.y === y));
        this.changed = true;
      }
    }
  }
  wire(button: P, target: P, on: boolean) {
    const k = key(...button);
    if (this.get(...button) !== 'x' || !canWire(this.get(...target))) return;
    const all = (this.j.switches ??= {});
    const s = isObj(all[k]) ? all[k] : (all[k] = { toggle: [], timer: 0 });
    const t = list<{ pos?: XY }>(s.toggle),
      has = t.some((q) => q?.pos?.x === target[0] && q.pos.y === target[1]);
    if (has === on) return;
    this.changed = true;
    s.toggle = on ? [...t, { pos: { x: target[0], y: target[1] } }] : t.filter((q) => !(q?.pos?.x === target[0] && q.pos.y === target[1]));
    if (!s.toggle.length) delete all[k];
  }
  /* portal a leads to b; both ways when b leads nowhere yet */
  link(a: P, b: P, both = true) {
    if (!isPortal(this.get(...a)) || !this.get(...b) || (a[0] === b[0] && a[1] === b[1])) return;
    const all = (this.j.portals ??= {});
    const one = (f: P, t: P) => {
      all[key(...f)] = { ...all[key(...f)], destination: { x: t[0], y: t[1] } };
      this.changed = true;
    };
    one(a, b);
    if (both && isPortal(this.get(...b)) && !isXY(all[key(...b)]?.destination)) one(b, a);
  }
  unlink(a: P) {
    const p = this.j.portals?.[key(...a)];
    if (p?.destination) {
      delete p.destination;
      this.changed = true;
    }
  }
  /* newly placed gates take the buttons of the gate they touch */
  private joinWires() {
    const fresh = new Set(this.gates.filter((k) => this.get(...unkey(k)) === 'g'));
    const me = this as unknown as MapDoc;
    for (let again = fresh.size > 0; again;) {
      again = false;
      for (const k of fresh) {
        const [x, y] = unkey(k),
          s = this.gate(x, y);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const X = x + dx,
            Y = y + dy;
          if (this.get(X, Y) !== 'g' || fresh.has(key(X, Y)) || this.gate(X, Y) !== s) continue;
          for (const b of buttonsOf(me, X, Y)) this.wire(unkey(b), [x, y], true);
          fresh.delete(k);
          again = true;
          break;
        }
      }
    }
    this.gates = [];
  }
  done(): MapDoc {
    if (!this.changed) return this.from;
    this.joinWires();
    return this.peek();
  }
}

/* ---------- the whole map, or a piece of it, moved ---------- */
/* every tile to where `to` puts it (null: gone); tiles nothing lands on get `fill`. m turns the slanted tiles. */
export function moved(
  d: MapDoc,
  w: number,
  h: number,
  to: (x: number, y: number) => P | null,
  m: Mat = [1, 0, 0, 1],
  swap = false,
  fill = ' ',
): MapDoc {
  const c = new Array<string>(w * h).fill(fill);
  const odd: Record<number, readonly number[]> = {};
  const go = (x: number, y: number): P | null => {
    const q = to(x, y);
    return q && q[0] >= 0 && q[1] >= 0 && q[0] < w && q[1] < h ? q : null;
  };
  for (let y = 0; y < d.h; y++)
    for (let x = 0; x < d.w; x++) {
      const q = go(x, y);
      if (!q) continue;
      const i = y * d.w + x,
        o = q[1] * w + q[0],
        t = turnTile(d.t[i], m);
      c[o] = swap ? swapTile(t) : t;
      if (d.odd[i]) odd[o] = d.odd[i];
    }
  const keyed = <T>(r: unknown, f: (v: T) => T | null): Record<string, T> | undefined => {
    if (!isObj(r)) return r as undefined;
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(r)) {
      const q = go(...unkey(k)),
        n = q && f(v as T);
      if (q && n) out[key(...q)] = n;
    }
    return out;
  };
  const pos = (p: XY) => {
    const q = go(p.x, p.y);
    return q ? { ...p, x: q[0], y: q[1] } : null;
  };
  const all = <T extends XY>(l: unknown) =>
    Array.isArray(l) ? ((l as T[]).filter(isXY).map(pos).filter(Boolean) as unknown as T[]) : (l as T[]);
  const j: PairJson = { ...d.j };
  if (j.switches)
    j.switches = keyed<Switch>(j.switches, (s) => {
      const t = list<{ pos?: XY }>(s?.toggle)
        .map((q) => (isXY(q?.pos) ? { ...q, pos: pos(q.pos) } : null))
        .filter((q) => q?.pos) as { pos: XY }[];
      return t.length ? { ...s, toggle: t } : null;
    });
  if (j.fields)
    j.fields = keyed<{ defaultState?: string }>(j.fields, (f) =>
      swap && f?.defaultState ? { ...f, defaultState: swapGate(f.defaultState as Gate) } : f,
    );
  if (j.portals)
    j.portals = keyed<Portal>(j.portals, (p) => {
      if (!isXY(p?.destination)) return p;
      const q = pos(p.destination);
      const { destination: _, ...rest } = p;
      return q ? { ...p, destination: q } : rest;
    });
  if (isObj(j.spawnPoints)) {
    const sp = d.j.spawnPoints!,
      r = all<Spawn>(sp.red),
      b = all<Spawn>(sp.blue);
    j.spawnPoints = swap ? { ...sp, red: b, blue: r } : { ...sp, red: r, blue: b };
  }
  if (j.marsballs) j.marsballs = all<XY>(j.marsballs);
  return { w, h, t: c.join(''), odd, j, ...(d.from && { from: d.from }) };
}
/* more or fewer rows and columns on each side */
export const resized = (d: MapDoc, l: number, t: number, r: number, b: number, fill = ' '): MapDoc =>
  moved(d, d.w + l + r, d.h + t + b, (x, y) => [x + l, y + t], undefined, false, fill);
export type Turn = 'cw' | 'ccw' | 'fx' | 'fy';
export const TURNS: Record<Turn, Mat> = { cw: [0, -1, 1, 0], ccw: [0, 1, -1, 0], fx: [-1, 0, 0, 1], fy: [1, 0, 0, -1] };
export function turned(d: MapDoc, t: Turn, swap = false): MapDoc {
  const { w, h } = d;
  if (t === 'fx') return moved(d, w, h, (x, y) => [w - 1 - x, y], TURNS.fx, swap);
  if (t === 'fy') return moved(d, w, h, (x, y) => [x, h - 1 - y], TURNS.fy, swap);
  if (t === 'cw') return moved(d, h, w, (x, y) => [h - 1 - y, x], TURNS.cw, swap);
  return moved(d, h, w, (x, y) => [y, w - 1 - x], TURNS.ccw, swap);
}

/* a copied piece of map: a small map of its own */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const cut = (d: MapDoc, r: Rect): MapDoc =>
  moved(d, r.w, r.h, (x, y) => (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h ? [x - r.x, y - r.y] : null));
export function paste(e: Edit, clip: MapDoc, ox: number, oy: number) {
  for (let y = 0; y < clip.h; y++)
    for (let x = 0; x < clip.w; x++) {
      const p = pieceAt(clip, x, y);
      if (!p) continue;
      e.set(ox + x, oy + y, p);
      e.dropSpawn(ox + x, oy + y);
      if (e.j.marsballs) e.dropMars(ox + x, oy + y);
    }
  for (const [k, s] of Object.entries(clip.j.switches ?? {})) {
    const [x, y] = unkey(k),
      b: P = [x + ox, y + oy];
    for (const t of targetsOf(clip, k)) e.wire(b, [t[0] + ox, t[1] + oy], true);
    const made = e.j.switches?.[key(...b)];
    if (made && s.timer !== undefined) made.timer = s.timer;
  }
  for (const [k, p] of Object.entries(clip.j.portals ?? {})) {
    const [x, y] = unkey(k),
      a: P = [x + ox, y + oy],
      to = exitOf(clip, k);
    if (!isPortal(e.get(...a))) continue;
    if (to) e.link(a, [to[0] + ox, to[1] + oy], false);
    const made = e.j.portals?.[key(...a)];
    if (made && p.cooldown !== undefined) made.cooldown = p.cooldown;
  }
  for (const team of ['red', 'blue'] as const) for (const s of spawnsOf(clip, team)) e.spawn(team, s.x + ox, s.y + oy, s.radius, s.weight);
  for (const m of marsOf(clip)) e.mars(m.x + ox, m.y + oy);
}
/* parts moved, each by its own way (a part and its twins): what is wired to them or leads to them stays so */
export interface Shift {
  r: Rect;
  dx: number;
  dy: number;
}
export function moveParts(e: Edit, parts: Shift[]) {
  const d = e.from,
    hit = (p: P) => parts.findIndex(({ r }) => p[0] >= r.x && p[1] >= r.y && p[0] < r.x + r.w && p[1] < r.y + r.h);
  const by = (p: P): P => {
    const k = hit(p);
    return k < 0 ? p : [p[0] + parts[k].dx, p[1] + parts[k].dy];
  };
  const wires: [P, P][] = [],
    trips: [P, P][] = [],
    clips = parts.map(({ r }) => cut(d, r));
  for (const k of Object.keys(d.j.switches ?? {})) {
    const b = unkey(k);
    for (const t of targetsOf(d, k)) if (hit(b) !== hit(t)) wires.push([by(b), by(t)]);
  }
  for (const k of Object.keys(d.j.portals ?? {})) {
    const a = unkey(k),
      t = exitOf(d, k);
    if (t && hit(a) !== hit(t)) trips.push([by(a), by(t)]);
  }
  for (const { r } of parts)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        e.set(x, y, BY_ID.floor);
        e.dropSpawn(x, y);
        e.dropMars(x, y);
      }
  /* the part itself last, so it stays whole where it meets a twin */
  for (let i = parts.length - 1; i >= 0; i--) paste(e, clips[i], parts[i].r.x + parts[i].dx, parts[i].r.y + parts[i].dy);
  for (const [b, t] of wires) e.wire(b, t, true);
  for (const [a, t] of trips) e.link(a, t, false);
}
