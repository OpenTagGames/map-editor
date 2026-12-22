/* A map as many small places, each changed on its own: a tile, one wire, one portal, one spawn point, one line of the
   map's data. Two people who change different places never meet; on the same place the later one stands, in the order
   the room gives. Used by the page, by the room and by the tests, so all of them end with the same map.
   Places: w:bx,by>tx,ty a wire; s: the rest of a button; f: a gate; p: a portal; r: b: spawn points; m: a marsball;
   o: a pixel of an unknown color; i:<key> the map's name and so on; x:<key> what else the file holds. */
import type { MapDoc, From, PairJson, Portal, Spawn, Switch } from './map';

export type Put = [string, unknown]; /* null takes it away */
export interface Patch {
  T: [number, number, string][];
  S: Put[];
} /* T: x, y, a run of tiles to the right */
export type Size = [number, number, number, number]; /* added at the left, top, right, bottom */
export const MAX_SIDE = 200;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/* the keys of an object in one fixed order, so equal things read equal */
const tidy = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(tidy)
    : isObj(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, tidy(v[k])]),
        )
      : v;

export function slotsOf(d: MapDoc): Map<string, unknown> {
  const m = new Map<string, unknown>(),
    j = d.j,
    set = (k: string, v: unknown) => {
      if (v !== undefined) m.set(k, tidy(v));
    };
  for (const [k, s] of Object.entries(j.switches ?? {})) {
    if (!isObj(s)) continue;
    const { toggle, ...rest } = s as Switch;
    set(`s:${k}`, rest);
    for (const t of Array.isArray(toggle) ? toggle : [])
      if (t?.pos) {
        const { pos, ...more } = t as { pos: { x: number; y: number } };
        set(`w:${k}>${pos.x},${pos.y}`, more);
      }
  }
  for (const [k, v] of Object.entries(j.fields ?? {})) set(`f:${k}`, v);
  for (const [k, v] of Object.entries(j.portals ?? {})) set(`p:${k}`, v);
  for (const [t, k] of [
    ['red', 'r'],
    ['blue', 'b'],
  ] as const)
    for (const s of j.spawnPoints?.[t] ?? []) {
      const { x, y, ...rest } = s;
      set(`${k}:${x},${y}`, rest);
    }
  for (const b of j.marsballs ?? []) set(`m:${b.x},${b.y}`, 1);
  for (const [k, v] of Object.entries(j.info ?? {})) set(`i:${k}`, v);
  for (const [k, v] of Object.entries(j)) if (!KNOWN.has(k)) set(`x:${k}`, v);
  for (const [k, v] of Object.entries(d.odd)) set(`o:${Number(k) % d.w},${Math.floor(Number(k) / d.w)}`, v);
  return m;
}
const KNOWN = new Set(['switches', 'fields', 'portals', 'spawnPoints', 'marsballs', 'info']);

/* what makes b out of a (two maps of one size) */
export function diff(a: MapDoc, b: MapDoc): Patch {
  const T: Patch['T'] = [],
    S: Put[] = [];
  for (let i = 0; i < a.t.length; i++)
    if (a.t[i] !== b.t[i]) {
      const l = T[T.length - 1],
        x = i % a.w,
        y = (i / a.w) | 0;
      if (l && l[1] === y && l[0] + l[2].length === x) l[2] += b.t[i];
      else T.push([x, y, b.t[i]]);
    }
  if (a.j !== b.j || a.odd !== b.odd) {
    const p = slotsOf(a),
      q = slotsOf(b);
    for (const [k, v] of q) if (!p.has(k) || !same(p.get(k), v)) S.push([k, v]);
    for (const k of p.keys()) if (!q.has(k)) S.push([k, null]);
  }
  return { T, S };
}
export const nothing = (p: Patch) => !p.T.length && !p.S.length;

export class Board {
  constructor(
    public w: number,
    public h: number,
    public t: string[],
    public s: Map<string, unknown>,
    public from?: From,
  ) {}
  static of(d: MapDoc) {
    return new Board(d.w, d.h, [...d.t], slotsOf(d), d.from).tidied();
  }
  private tidied() {
    this.neat();
    return this;
  }
  copy() {
    return new Board(this.w, this.h, this.t.slice(), new Map(this.s), this.from);
  }
  apply(p: Patch) {
    for (const [x, y, r] of p.T)
      if (y >= 0 && y < this.h) for (let i = 0; i < r.length; i++) if (x + i >= 0 && x + i < this.w) this.t[y * this.w + x + i] = r[i];
    let wires = false;
    for (const [k, v] of p.S) {
      if (v === null) this.s.delete(k);
      else this.s.set(k, v);
      wires ||= k[1] === ':' && (k[0] === 's' || k[0] === 'w');
    }
    if (wires) this.neat();
  }
  /* a button is written down when it has a wire, and only then: so a map read from a file and one made of changes are the same */
  private neat() {
    const has = new Set<string>();
    for (const k of this.s.keys()) if (k[0] === 'w' && k[1] === ':') has.add(k.slice(2, k.indexOf('>')));
    for (const k of [...this.s.keys()]) if (k[0] === 's' && k[1] === ':' && !has.delete(k.slice(2))) this.s.delete(k);
    for (const b of has) this.s.set(`s:${b}`, {});
  }
  /* what is there now, at the places a patch changes */
  at(p: Patch): Patch {
    return {
      T: p.T.map(([x, y, r]) => [x, y, this.t.slice(y * this.w + x, y * this.w + x + r.length).join('')]),
      S: p.S.map(([k]) => [k, this.s.has(k) ? this.s.get(k) : null]),
    };
  }
  resize(z: Size) {
    const [l, t, r, b] = z,
      w = this.w + l + r,
      h = this.h + t + b,
      c = new Array<string>(w * h).fill(' ');
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const X = x + l,
          Y = y + t;
        if (X >= 0 && Y >= 0 && X < w && Y < h) c[Y * w + X] = this.t[y * this.w + x];
      }
    const s = new Map<string, unknown>();
    for (const [k, v] of this.s) {
      const q = movePut([k, v], z, w, h);
      if (q) s.set(...q);
    }
    Object.assign(this, { w, h, t: c, s });
    this.neat();
  }
  doc(): MapDoc {
    const j: PairJson = {},
      odd: MapDoc['odd'] = {},
      sw: Record<string, Switch> = {},
      fi: PairJson['fields'] = {},
      po: Record<string, Portal> = {},
      red: Spawn[] = [],
      blue: Spawn[] = [],
      mars: { x: number; y: number }[] = [],
      info: Record<string, unknown> = {};
    /* always in the same order, so that equal maps are equal files */
    for (const k of [...this.s.keys()].sort()) {
      const v = structuredClone(this.s.get(k)),
        a = k[0],
        q = k.slice(2);
      const xy = () => {
        const [x, y] = q.split(',').map(Number);
        return { x, y };
      };
      if (a === 's') sw[q] = { ...(v as object), toggle: sw[q]?.toggle ?? [] };
      else if (a === 'w') {
        const i = q.indexOf('>'),
          [x, y] = q
            .slice(i + 1)
            .split(',')
            .map(Number);
        ((sw[q.slice(0, i)] ??= { toggle: [] }).toggle ??= []).push({ ...(v as object), pos: { x, y } });
      } else if (a === 'f') fi[q] = v as { defaultState?: string };
      else if (a === 'p') po[q] = v as Portal;
      else if (a === 'r') red.push({ ...xy(), ...(v as Omit<Spawn, 'x' | 'y'>) });
      else if (a === 'b') blue.push({ ...xy(), ...(v as Omit<Spawn, 'x' | 'y'>) });
      else if (a === 'm') mars.push(xy());
      else if (a === 'i') info[q] = v;
      else if (a === 'o') {
        const p = xy();
        odd[p.y * this.w + p.x] = v as number[];
      } else if (a === 'x') j[q] = v;
    }
    for (const k of Object.keys(sw)) if (!sw[k].toggle?.length) delete sw[k];
    return {
      w: this.w,
      h: this.h,
      t: this.t.join(''),
      odd,
      j: { ...j, info, switches: sw, fields: fi, portals: po, spawnPoints: { red, blue }, marsballs: mars },
      ...(this.from && { from: this.from }),
    };
  }
}
/* one place after the map grew or shrank; null: it is gone */
function movePut([k, v]: Put, [l, t]: Size, w: number, h: number): Put | null {
  const a = k[0];
  if (a === 'i' || a === 'x') return [k, v];
  let out = false;
  const go = (q: string) => {
    const [x, y] = q.split(',').map(Number),
      X = x + l,
      Y = y + t;
    if (X < 0 || Y < 0 || X >= w || Y >= h) out = true;
    return `${X},${Y}`;
  };
  const key = `${a}:${k.slice(2).split('>').map(go).join('>')}`;
  if (out) return null;
  const e = a === 'p' && isObj(v) ? (v.destination as { x: number; y: number } | undefined) : undefined;
  if (!e) return [key, v];
  const x = e.x + l,
    y = e.y + t;
  if (x >= 0 && y >= 0 && x < w && y < h) return [key, { ...(v as object), destination: { x, y } }];
  const { destination: _, ...rest } = v as Record<string, unknown>;
  return [key, rest];
}
/* a change made before the map was resized, for the map after it (w and h: the new size) */
export function movePatch(p: Patch, z: Size, w: number, h: number): Patch {
  const T: Patch['T'] = [];
  for (const [x, y, r] of p.T) {
    const X = x + z[0],
      Y = y + z[1],
      a = Math.max(0, -X),
      b = Math.min(r.length, w - X);
    if (Y >= 0 && Y < h && b > a) T.push([X + a, Y, r.slice(a, b)]);
  }
  return { T, S: p.S.map((q) => movePut(q, z, w, h)).filter((q): q is Put => !!q) };
}

/* ---------- what the room lets in: only a map ---------- */
const int = (v: unknown, a: number, b: number): v is number => Number.isInteger(v) && (v as number) >= a && (v as number) <= b;
const TILE = /^[ .,#7913RBYSTU\[\]rbomnpuv%*@Gxg()\u00b1]$/;
const long = (v: unknown, n: number) => JSON.stringify(v)?.length <= n;
function okPut(q: unknown, w: number, h: number): q is Put {
  if (!Array.isArray(q) || q.length !== 2 || typeof q[0] !== 'string' || q[0].length > 80) return false;
  const [k, v] = q as Put,
    a = k.slice(0, 2),
    r = k.slice(2);
  const on = (s: string) => {
    const m = /^(\d{1,3}),(\d{1,3})$/.exec(s);
    return !!m && String(Number(m[1])) === m[1] && String(Number(m[2])) === m[2] && Number(m[1]) < w && Number(m[2]) < h;
  };
  const spot =
    a === 'w:'
      ? r.split('>').length === 2 && r.split('>').every(on)
      : 'sfprbmo'.includes(a[0]) && a[1] === ':'
        ? on(r)
        : a === 'i:' || a === 'x:'
          ? /^[A-Za-z]\w{0,39}$/.test(r) && !KNOWN.has(a === 'x:' ? r : '') && r !== 'constructor'
          : false;
  if (!spot) return false;
  if (v === null) return true;
  switch (a) {
    case 'w:':
    case 's:':
      return isObj(v) && long(v, 300);
    case 'f:':
      return isObj(v) && long(v, 60);
    case 'p:': {
      const e = isObj(v) ? v.destination : null;
      return isObj(v) && long(v, 200) && (e === undefined || (isObj(e) && int(e.x, 0, w - 1) && int(e.y, 0, h - 1)));
    }
    case 'r:':
    case 'b:':
      return isObj(v) && long(v, 120) && Object.values(v).every((n) => Number.isFinite(n) || n === null);
    case 'm:':
      return v === 1;
    case 'o:':
      return Array.isArray(v) && v.length === 4 && v.every((n) => int(n, 0, 255));
    case 'i:':
      return (['string', 'number', 'boolean'].includes(typeof v) && long(v, 400)) || long(v, 200);
    default:
      return long(v, 2000);
  }
}
export function okPatch(p: unknown, w: number, h: number): p is Patch {
  if (!isObj(p) || !Array.isArray(p.T) || !Array.isArray(p.S) || p.T.length > MAX_SIDE * MAX_SIDE || p.S.length > 20000) return false;
  return (
    p.T.every(
      (q) =>
        Array.isArray(q) &&
        q.length === 3 &&
        int(q[0], 0, w - 1) &&
        int(q[1], 0, h - 1) &&
        typeof q[2] === 'string' &&
        q[2].length > 0 &&
        q[0] + q[2].length <= w &&
        [...q[2]].every((c) => TILE.test(c)),
    ) && p.S.every((q) => okPut(q, w, h))
  );
}
export const okSize = (z: unknown, w: number, h: number): z is Size =>
  Array.isArray(z) &&
  z.length === 4 &&
  z.every((n) => int(n, -MAX_SIDE, MAX_SIDE)) &&
  int(w + z[0] + z[2], 5, MAX_SIDE) &&
  int(h + z[1] + z[3], 5, MAX_SIDE);
/* a whole map somebody opens a room with */
export function okDoc(d: unknown): Board | null {
  if (
    !isObj(d) ||
    !int(d.w, 5, MAX_SIDE) ||
    !int(d.h, 5, MAX_SIDE) ||
    typeof d.t !== 'string' ||
    d.t.length !== d.w * d.h ||
    !isObj(d.j) ||
    !isObj(d.odd)
  )
    return null;
  try {
    const b = Board.of(d as unknown as MapDoc),
      S = [...b.s];
    /* a part of a file this can not carry is left out, the map itself must be right */
    for (const q of S) if (!okPut(q, b.w, b.h)) b.s.delete(q[0]);
    const f = isObj(d.from) ? d.from : null;
    b.from =
      f && typeof f.mark === 'string'
        ? {
            name: String(f.name).slice(0, 150),
            author: String(f.author ?? '').slice(0, 150),
            ...(int(f.id, 1, 99999999) && { id: f.id as number }),
            mark: f.mark.slice(0, 12),
          }
        : undefined;
    return b.t.every((c) => TILE.test(c)) ? b : null;
  } catch {
    return null;
  }
}
