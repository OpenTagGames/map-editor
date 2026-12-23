/* The picked area: copy, paste, turn, delete; stamps; rows and columns; making a map symmetric. */
import {
  at,
  cut,
  Edit,
  key,
  moved,
  paste,
  pieceAt,
  SIDE_MAX,
  SIDE_MIN,
  turned,
  type MapDoc,
  type P,
  type Rect,
  type Turn,
} from '../map/map';
import { BY_ID, isSolid, isSlant } from '../map/pieces';
import { copies, type Sym } from '../map/symmetry';
import { growBy, sized } from '../map/auto-size';
import type { Size } from '../map/slots';
import { checked } from '../files/pair';
import { setting } from '../files/store';
import { change, holdSize, map, set, shared, state, changed, movedBy } from './state';
import { flash, redraw, under } from './canvas';
import { say } from './dom';

/* ---------- a map that grows ---------- */
let told = 0;
/* The map with room for `cells`, some of them past its edges, and by how much it grew. Nothing is on the screen yet. */
export function roomFor(cells: readonly P[]): { m: MapDoc; z: Size | null } {
  const m = map(),
    { z, short } = growBy(m, cells, state.sym);
  if (short && performance.now() - told > 4000) {
    told = performance.now();
    say(`The map can not get larger here: ${SIDE_MAX} tiles wide and high is the most.`, { bad: true });
  }
  return { m: sized(m, z), z };
}
/* the change `next`, made on a map that roomFor() gave: one step of undo with the growing. false: nothing changed */
export function changeIn(next: MapDoc, room: { m: MapDoc; z: Size | null }, what: string, same = false): boolean {
  if (next === room.m) return false;
  const { z } = room;
  if (z && shared.undo) {
    if (!shared.grow?.(z)) {
      say('The shared map can get larger when it is open. Try again in a moment.', { bad: true });
      return false;
    }
    movedBy(z[0], z[1]);
    change(next, what, same);
  } else change(next, what, same, z);
  return true;
}
/* the tiles of a copied part that hold something, at their place on the map */
export const filled = (part: MapDoc, ox: number, oy: number): P[] => {
  const l: P[] = [];
  for (let y = 0; y < part.h; y++) for (let x = 0; x < part.w; x++) if (at(part, x, y) !== ' ') l.push([ox + x, oy + y]);
  return l;
};

/* a copied part on its way to its place: it hangs on the pointer until you click */
export interface Floating {
  map: MapDoc;
  at(p: P): P;
}
export const floating = { now: null as Floating | null };
let copied: MapDoc | null = null;
const float = (m: MapDoc) => {
  floating.now = { map: m, at: (p) => [p[0] - Math.floor(m.w / 2), p[1] - Math.floor(m.h / 2)] };
  say('Click where it goes. R turns it, H and Y mirror it, Shift and click places it several times, Esc puts it away.');
  redraw();
};
export const hasCopy = () => !!copied;

export function copy(): boolean {
  if (!state.picked) return false;
  copied = cut(map(), state.picked);
  /* as text too, so it can go to another tab or window of the browser */
  void navigator.clipboard?.writeText(`map-part ${JSON.stringify(copied)}`).catch(() => {});
  say(`${copied.w} by ${copied.h} tiles copied.`);
  return true;
}
export function partFrom(text: string): boolean {
  if (!text.startsWith('map-part ')) return false;
  try {
    copied = checked(JSON.parse(text.slice(9)) as MapDoc);
    float(copied);
    return true;
  } catch {
    return false;
  }
}
export const pasteIt = () => {
  if (copied) float(copied);
};
export function place(again = false) {
  const f = floating.now,
    p = under();
  if (!f || !p) return;
  let [x, y] = f.at(p);
  const room = roomFor(filled(f.map, x, y)),
    e = new Edit(room.m);
  x += room.z?.[0] ?? 0;
  y += room.z?.[1] ?? 0;
  paste(e, f.map, x, y);
  if (!changeIn(e.done(), room, 'Paste') && room.z) return;
  if (again) return;
  floating.now = null;
  set('picked', within({ x, y, w: f.map.w, h: f.map.h }));
}
const within = (r: Rect): Rect | null => {
  const m = map(),
    x = Math.max(0, r.x),
    y = Math.max(0, r.y),
    w = Math.min(m.w, r.x + r.w) - x,
    h = Math.min(m.h, r.y + r.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
};

/* pieces go first and leave the floor; only floor picked: it becomes empty space */
export function remove(empty = false, what = 'Delete') {
  const r = state.picked,
    m = map();
  if (!r) return;
  const e = new Edit(m),
    part = cut(m, r),
    bare = !/[^., ]/.test(part.t) && !part.j.spawnPoints?.red?.length && !part.j.spawnPoints?.blue?.length && !part.j.marsballs?.length;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++)
      for (const c of copies(state.sym, m.w, m.h, x, y)) {
        e.dropSpawn(c.x, c.y);
        e.dropMars(c.x, c.y);
        if (empty || bare) e.set(c.x, c.y, BY_ID.empty);
        else if (e.get(c.x, c.y) !== ' ') e.set(c.x, c.y, BY_ID.floor);
      }
  change(e.done(), what);
}
export function cutIt() {
  if (copy()) remove(false, 'Cut');
}
export function duplicate() {
  const r = state.picked,
    m = map();
  if (!r) return;
  const e = new Edit(m),
    x = r.x + r.w * 2 <= m.w ? r.x + r.w : Math.max(0, r.x - r.w);
  paste(e, cut(m, r), x, r.y);
  change(e.done(), 'Duplicate');
  set('picked', within({ ...r, x }));
}
/* turns what hangs on the pointer, else the picked area in place, else the slanted wall in your hand */
export function turn(t: Turn) {
  if (floating.now) {
    const m = turned(floating.now.map, t);
    floating.now = { map: m, at: (p) => [p[0] - Math.floor(m.w / 2), p[1] - Math.floor(m.h / 2)] };
    return redraw();
  }
  const r = state.picked,
    m = map();
  if (!r) {
    const l = ['w7', 'w9', 'w3', 'w1'],
      i = l.indexOf(state.piece);
    if (state.piece === 'slant' || i >= 0) {
      state.piece = l[(i + (t === 'ccw' ? 3 : 1)) % 4];
      changed();
    }
    return;
  }
  const part = turned(cut(m, r), t);
  let x = r.x + Math.floor((r.w - part.w) / 2),
    y = r.y + Math.floor((r.h - part.h) / 2);
  const room = roomFor(filled(part, x, y)),
    [dx, dy] = room.z ?? [0, 0],
    e = new Edit(room.m);
  x += dx;
  y += dy;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      e.set(x + dx, y + dy, BY_ID.floor);
      e.dropSpawn(x + dx, y + dy);
      e.dropMars(x + dx, y + dy);
    }
  paste(e, part, x, y);
  if (!changeIn(e.done(), room, 'Turn')) return;
  set('picked', within({ x, y, w: part.w, h: part.h }));
}
export function fillPicked() {
  const r = state.picked,
    p = BY_ID[state.piece];
  if (!r || p.thing) return;
  const e = new Edit(map()),
    q = p.auto ? BY_ID.w7 : p;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) e.set(x, y, q);
  change(e.done(), 'Fill');
}
export const pickAll = () => {
  const m = map();
  state.tool = 'pointer';
  set('picked', { x: 0, y: 0, w: m.w, h: m.h });
};

/* every tile like one of these, shown with a flash and changed together */
export function findLike(p: P): P[] {
  const m = map(),
    c = pieceAt(m, ...p)?.id,
    l: P[] = [];
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (pieceAt(m, x, y)?.id === c) l.push([x, y]);
  return l;
}
export function changeAll(from: string, to: string) {
  const m = map(),
    e = new Edit(m);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (pieceAt(m, x, y)?.id === from) e.set(x, y, BY_ID[to]);
  change(e.done(), `Change all: ${BY_ID[to].name}`);
}
/* walls that touch the outside of the map, or the others */
export function showWalls(which: 'outer' | 'inner' | 'all') {
  const m = map(),
    seen = new Set<string>(),
    q: P[] = [],
    wall = (x: number, y: number) => isSolid(at(m, x, y)) || isSlant(at(m, x, y));
  const add = (x: number, y: number) => {
    const k = key(x, y);
    if (x < -1 || y < -1 || x > m.w || y > m.h || seen.has(k)) return;
    seen.add(k);
    if (!at(m, x, y) || at(m, x, y) === ' ' || wall(x, y)) q.push([x, y]);
  };
  add(-1, -1);
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    add(x + 1, y);
    add(x - 1, y);
    add(x, y + 1);
    add(x, y - 1);
  }
  const outer = new Set(q.map((p) => key(...p))),
    l: P[] = [];
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) if (wall(x, y) && (which === 'all' || (which === 'outer') === outer.has(key(x, y)))) l.push([x, y]);
  if (l.length) flash(l);
  say(`${l.length} ${which === 'all' ? '' : `${which} `}wall tiles.`);
}

/* ---------- rows and columns ---------- */
export type Side = 'left' | 'top' | 'right' | 'bottom';
/* what a change of size does to other people's strokes (share/together.ts takes it) */
export const resizing = { with: null as null | ((z: [number, number, number, number]) => void) };
export function resize(l: number, t: number, r: number, b: number) {
  const m = map(),
    w = m.w + l + r,
    h = m.h + t + b;
  if (w < SIDE_MIN || h < SIDE_MIN || w > SIDE_MAX || h > SIDE_MAX)
    return say(`A map is between ${SIDE_MIN} and ${SIDE_MAX} tiles wide and high.`, { bad: true });
  /* a size set by hand stays: nothing is cut off this map from now on */
  holdSize(true);
  if (resizing.with) return resizing.with([l, t, r, b]);
  change(sized(m, [l, t, r, b]), 'Size', false, [l, t, r, b]);
}
/* a row or column inside the map: the new one is a copy of the one beside it, without its pieces */
export function insertLine(row: boolean, i: number) {
  const m = map();
  if ((row ? m.h : m.w) >= SIDE_MAX) return say(`A map is at most ${SIDE_MAX} tiles wide and high.`, { bad: true });
  const d = moved(m, m.w + (row ? 0 : 1), m.h + (row ? 1 : 0), (x, y) => (row ? [x, y >= i ? y + 1 : y] : [x >= i ? x + 1 : x, y])),
    e = new Edit(d);
  for (let k = 0; k < (row ? d.w : d.h); k++) {
    const c = row ? at(m, k, Math.min(i, m.h - 1)) : at(m, Math.min(i, m.w - 1), k);
    const [x, y] = row ? [k, i] : [i, k];
    e.set(x, y, c === '#' ? BY_ID.wall : c === ' ' ? BY_ID.empty : BY_ID.floor);
  }
  change(e.done(), row ? 'Add a row' : 'Add a column');
}
export function removeLine(row: boolean, i: number, n = 1) {
  const m = map();
  if ((row ? m.h : m.w) - n < SIDE_MIN) return say(`A map is at least ${SIDE_MIN} tiles wide and high.`, { bad: true });
  const go = (v: number) => (v < i ? v : v < i + n ? null : v - n);
  change(
    moved(m, m.w - (row ? 0 : n), m.h - (row ? n : 0), (x, y) => {
      const v = go(row ? y : x);
      return v === null ? null : row ? [x, v] : [v, y];
    }),
    row ? 'Take rows away' : 'Take columns away',
  );
}
/* the empty space around the map goes */
export function trim() {
  const m = map();
  let [l, t, r, b] = [m.w, m.h, -1, -1];
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (at(m, x, y) !== ' ') {
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
      }
  if (r < 0 || (!l && !t && r === m.w - 1 && b === m.h - 1)) {
    holdSize(false);
    return say('There is no empty space around this map.');
  }
  resize(-l, -t, r + 1 - m.w, b + 1 - m.h);
  /* and from now on by itself again */
  holdSize(false);
}

/* ---------- symmetry of a whole map ---------- */
/* the first half (or quarter) copied over the others, turned, with the teams changed where they change */
export function makeSymmetric(s: Sym) {
  const was = map(),
    first = (x: number, y: number) =>
      copies(s, was.w, was.h, x, y).every((c) =>
        s === 'tb' ? y <= c.y : s === 'up' ? x + y <= c.x + c.y : s === 'down' ? x >= c.x : x < c.x || (x === c.x && y <= c.y),
      );
  if ((s === 'quarter' || s === 'down' || s === 'up') && was.w !== was.h)
    return say('This works on a square map only. Change the size first, under Map on the right.', { bad: true });
  let m = was;
  for (const k of copies(s, 1000, 1000, 1, 2).slice(1)) {
    const over = moved(
        was,
        was.w,
        was.h,
        (x, y): P | null => {
          const c = copies(s, was.w, was.h, x, y).find((q) => q.n === k.n);
          return first(x, y) && c ? [c.x, c.y] : null;
        },
        k.m,
        k.swap,
        '\0',
      ),
      e = new Edit(m);
    for (let y = 0; y < was.h; y++)
      for (let x = 0; x < was.w; x++)
        if (over.t[y * was.w + x] !== '\0') {
          e.dropSpawn(x, y);
          e.dropMars(x, y);
          e.set(x, y, BY_ID.floor);
        }
    paste(e, over, 0, 0);
    m = e.done();
  }
  change(m, 'Make symmetric');
}

/* ---------- stamps: parts you keep for later ---------- */
export interface Stamp {
  name: string;
  map: MapDoc;
}
export function stamps(): Stamp[] {
  try {
    return (JSON.parse(setting('stamps') ?? '[]') as Stamp[]).map((s) => ({ name: String(s.name), map: checked(s.map) }));
  } catch {
    return [];
  }
}
const keepStamps = (l: Stamp[]) => {
  setting('stamps', JSON.stringify(l));
  changed();
};
export const addStamp = (name: string) => {
  if (state.picked) keepStamps([...stamps(), { name, map: cut(map(), state.picked) }]);
};
export const dropStamp = (i: number) => keepStamps(stamps().filter((_, k) => k !== i));
export const useStamp = (s: Stamp) => {
  copied = s.map;
  float(s.map);
};
