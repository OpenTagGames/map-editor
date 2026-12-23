/* A map without a size to set: what is drawn past an edge makes the map larger there (growBy), and what is empty round
   the outside is cut off again (trimBy). Both only say how much each side changes; resized() in map.ts does it. With
   symmetry both sides change alike, so the line it mirrors on stays where it is. */
import { exitOf, marsOf, resized, SIDE_MAX, SIDE_MIN, spawnsOf, targetsOf, unkey, type MapDoc, type P } from './map';
import type { Size } from './slots';
import type { Sym } from './symmetry';

const wide = (s: Sym) => s !== 'none' && s !== 'tb',
  tall = (s: Sym) => s !== 'none' && s !== 'lr',
  /* these need a square map, and keep it one */
  square = (s: Sym, d: MapDoc) => d.w === d.h && (s === 'quarter' || s === 'down' || s === 'up');

/* How much each side grows so that `cells` are on the map; null: they are, or there is no room at all. short: the
   largest size is in the way of some of them. */
export function growBy(d: MapDoc, cells: readonly P[], sym: Sym = 'none'): { z: Size | null; short: boolean } {
  let [l, t, r, b] = [0, 0, 0, 0];
  for (const [x, y] of cells) {
    l = Math.max(l, -x);
    t = Math.max(t, -y);
    r = Math.max(r, x - d.w + 1);
    b = Math.max(b, y - d.h + 1);
  }
  if (wide(sym)) l = r = Math.max(l, r);
  if (tall(sym)) t = b = Math.max(t, b);
  if (square(sym, d)) l = t = r = b = Math.max(l, t);
  const fit = (one: number, two: number, room: number, both: boolean): [number, number] =>
    one + two <= room ? [one, two] : both ? [room >> 1, room >> 1] : [Math.min(one, room), Math.min(two, room - Math.min(one, room))];
  const [L, R] = fit(l, r, Math.max(0, SIDE_MAX - d.w), wide(sym)),
    [T, B] = fit(t, b, Math.max(0, SIDE_MAX - d.h), tall(sym));
  return { z: L || T || R || B ? [L, T, R, B] : null, short: L < l || R < r || T < t || B < b };
}

/* How much each side loses (numbers below 0) when the empty outside goes; null: nothing. keep: a tile that stays. */
export function trimBy(d: MapDoc, sym: Sym = 'none', keep: P | null = null): Size | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) return;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (let i = 0; i < d.t.length; i++) if (d.t[i] !== ' ') add(i % d.w, Math.floor(i / d.w));
  if (x1 < 0) return null;
  /* what the file says about a tile stays too, also where the tile is empty */
  for (const i of Object.keys(d.odd)) add(Number(i) % d.w, Math.floor(Number(i) / d.w));
  for (const k of Object.keys(d.j.switches ?? {})) for (const p of [unkey(k), ...targetsOf(d, k)]) add(...p);
  for (const k of Object.keys(d.j.fields ?? {})) add(...unkey(k));
  for (const k of Object.keys(d.j.portals ?? {})) {
    add(...unkey(k));
    const to = exitOf(d, k);
    if (to) add(...to);
  }
  for (const s of [...spawnsOf(d, 'red'), ...spawnsOf(d, 'blue'), ...marsOf(d)]) add(s.x, s.y);
  if (keep) add(...keep);
  let [l, t, r, b] = [x0, y0, d.w - 1 - x1, d.h - 1 - y1];
  if (wide(sym)) l = r = Math.min(l, r);
  if (tall(sym)) t = b = Math.min(t, b);
  if (square(sym, d)) l = t = r = b = Math.min(l, t);
  while (d.w - l - r < SIDE_MIN) (r && r--, l && l--);
  while (d.h - t - b < SIDE_MIN) (b && b--, t && t--);
  return l || t || r || b ? [0 - l, 0 - t, 0 - r, 0 - b] : null;
}
export const sized = (d: MapDoc, z: Size | null): MapDoc => (z ? resized(d, ...z) : d);
