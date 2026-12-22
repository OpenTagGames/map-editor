/* Lanes, chase lines and boost paths, worked out from the tiles. */
import { isPortal, isSlant, isSolid } from '../map/pieces';
import { at, exitOf, gateAt, key, spawnsOf, unkey, type MapDoc, type P } from '../map/map';

const D8: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/* a ball can be on it at all */
export const open = (c: string) => c !== '' && !isSolid(c);
/* on a way someone would take: a shut gate or a spike is not */
const walk = (d: MapDoc, x: number, y: number) => {
  const c = at(d, x, y);
  return open(c) && c !== ' ' && c !== '*' && !isSlant(c) && !(c === 'g' && gateAt(d, x, y) !== 'off');
};
const find = (d: MapDoc, cs: string): P[] => {
  const o: P[] = [];
  for (let i = 0; i < d.t.length; i++) if (cs.includes(d.t[i])) o.push([i % d.w, (i / d.w) | 0]);
  return o;
};
const mid = (l: P[]): P | null => {
  if (!l.length) return null;
  const x = l.reduce((a, p) => a + p[0], 0) / l.length,
    y = l.reduce((a, p) => a + p[1], 0) / l.length;
  return l.reduce((b, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(b[0] - x, b[1] - y) ? p : b));
};

/* tiles from the nearest wall, up to 3 */
function clear(d: MapDoc): Float32Array {
  const o = new Float32Array(d.w * d.h);
  for (let y = 0; y < d.h; y++)
    for (let x = 0; x < d.w; x++) {
      let b = 3;
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const c = at(d, x + i, y + j);
          if (!open(c) || isSlant(c) || c === '*') b = Math.min(b, Math.hypot(i, j));
        }
      o[y * d.w + x] = b;
    }
  return o;
}
export interface Field {
  dist: Float32Array;
  from: Int32Array;
}
/* the shortest ways from a tile to all others, through portals too */
export function spread(d: MapDoc, a: P, cost?: Float32Array): Field {
  const n = d.w * d.h,
    dist = new Float32Array(n).fill(Infinity),
    from = new Int32Array(n).fill(-1);
  const heap: [number, number][] = [];
  const push = (v: number, i: number) => {
    heap.push([v, i]);
    let k = heap.length - 1;
    while (k) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0],
      l = heap.pop()!;
    if (heap.length) {
      heap[0] = l;
      for (let k = 0; ;) {
        let m = 2 * k + 1;
        if (m >= heap.length) break;
        if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++;
        if (heap[k][0] <= heap[m][0]) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  const s = a[1] * d.w + a[0];
  dist[s] = 0;
  push(0, s);
  while (heap.length) {
    const [v, i] = pop();
    if (v > dist[i]) continue;
    const x = i % d.w,
      y = (i / d.w) | 0;
    const go = (X: number, Y: number, w: number) => {
      const k = Y * d.w + X,
        nv = v + w * (cost ? cost[k] : 1);
      if (nv < dist[k]) {
        dist[k] = nv;
        from[k] = i;
        push(nv, k);
      }
    };
    if (isPortal(d.t[i])) {
      const e = exitOf(d, key(x, y));
      if (e && walk(d, ...e)) go(e[0], e[1], 0.5);
    }
    for (const [dx, dy] of D8)
      if (walk(d, x + dx, y + dy) && (!dx || !dy || (walk(d, x + dx, y) && walk(d, x, y + dy))))
        go(x + dx, y + dy, dx && dy ? Math.SQRT2 : 1);
  }
  return { dist, from };
}
const back = (d: MapDoc, f: Field, b: P): P[] | null => {
  let i = b[1] * d.w + b[0];
  if (!Number.isFinite(f.dist[i])) return null;
  const o: P[] = [];
  for (; i >= 0; i = f.from[i]) o.push([i % d.w, (i / d.w) | 0]);
  return o.reverse();
};
const long = (p: P[]) =>
  p.reduce((n, q, i) => {
    const s = i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0;
    return n + (s > 2 ? 0.5 : s);
  }, 0);

export interface Ends {
  from: P;
  to: P;
  what: string;
}
/* where a run starts and ends: flag to flag, or the neutral flag to an end zone */
export function ends(d: MapDoc): Ends | null {
  const r = mid(find(d, 'RS')),
    b = mid(find(d, 'BT'));
  if (r && b) return { from: r, to: b, what: 'from flag to flag' };
  const y = mid(find(d, 'YU')),
    zone = mid(find(d, ']')) ?? mid(find(d, '['));
  return y && zone ? { from: y, to: zone, what: 'from the neutral flag to an end zone' } : null;
}
export interface Lane {
  p: P[];
  len: number;
}
export function lanes(d: MapDoc): Lane[] {
  const e = ends(d);
  if (!e) return [];
  const cl = clear(d),
    cost = new Float32Array(d.w * d.h),
    out: Lane[] = [];
  for (let i = 0; i < cost.length; i++) cost[i] = 1 + Math.max(0, 2.5 - cl[i]);
  for (let k = 0; k < 4; k++) {
    const p = back(d, spread(d, e.from, cost), e.to);
    if (!p) break;
    const len = long(p),
      far = p.filter((q) => Math.min(Math.hypot(q[0] - e.from[0], q[1] - e.from[1]), Math.hypot(q[0] - e.to[0], q[1] - e.to[1])) > 6);
    const own = far.filter((q) => out.every((l) => l.p.every((z) => Math.hypot(z[0] - q[0], z[1] - q[1]) >= 3.5))).length;
    if (k && (len > 2.2 * out[0].len || (far.length > 0 && own / far.length < 0.4))) break;
    out.push({ p, len });
    for (const [x, y] of far)
      for (let j = -4; j <= 4; j++)
        for (let i = -4; i <= 4; i++)
          if (x + i >= 0 && y + j >= 0 && x + i < d.w && y + j < d.h && Math.hypot(i, j) < 5)
            cost[(y + j) * d.w + x + i] += 60 / far.length;
  }
  return out.sort((a, b) => a.len - b.len);
}
/* for each lane, the first place a chaser who starts at its spawn gets to no later than a runner who took the flag at
   that moment: where the runner is cut off */
export interface Chase {
  lane: number;
  team: 'red' | 'blue';
  p: P[];
  meet: P;
  share: number;
}
export function chases(d: MapDoc, ls: Lane[]): Chase[] {
  const out: Chase[] = [],
    e = ends(d);
  if (!e) return out;
  const start = (team: 'red' | 'blue'): P | null => {
    const s = spawnsOf(d, team).filter((q) => walk(d, q.x, q.y));
    if (s.length) {
      const b = s.reduce((a, q) => ((q.radius || 0) > (a.radius || 0) ? q : a));
      return [b.x, b.y];
    }
    return mid(find(d, team === 'red' ? 'r' : 'b')) ?? mid(find(d, team === 'red' ? 'R' : 'B'));
  };
  const nf = d.t.includes('Y') || d.t.includes('U');
  for (const team of ['red', 'blue'] as const) {
    const s = start(team);
    if (!s) continue;
    /* the runner took this team's flag and goes to the other end */
    const f = spread(d, s);
    ls.forEach((l, i) => {
      const run = nf || team === 'red' ? l.p : [...l.p].reverse();
      let gone = 0;
      for (let k = 1; k < run.length; k++) {
        const st = Math.hypot(run[k][0] - run[k - 1][0], run[k][1] - run[k - 1][1]);
        gone += st > 2 ? 0.5 : st;
        if (gone < 4 || f.dist[run[k][1] * d.w + run[k][0]] > gone) continue;
        const p = back(d, f, run[k]);
        if (p) out.push({ lane: i, team, p, meet: run[k], share: gone / l.len });
        return;
      }
    });
  }
  return out;
}
export interface BoostPath {
  from: P;
  to: P;
  hit: string;
}
/* a boost with a free straight of 10 tiles or more that ends at something useful */
export function boostPaths(d: MapDoc): BoostPath[] {
  const boosts = find(d, 'omn'),
    goals = find(d, 'RBYSTU[]'),
    out: BoostPath[] = [];
  const free = (x: number, y: number) => {
    const c = at(d, x, y);
    return open(c) && c !== ' ' && c !== '*' && !isSlant(c);
  };
  for (const [x, y] of boosts)
    for (const [i, j] of D8) {
      const u = Math.hypot(i, j);
      let X = x,
        Y = y,
        L = 0,
        hit = '';
      while (free(X + i, Y + j) && (!i || !j || (free(X, Y + j) && free(X + i, Y)))) {
        X += i;
        Y += j;
        L += u;
        if (L >= 6 && boosts.some((b) => (b[0] !== x || b[1] !== y) && Math.hypot(b[0] - X, b[1] - Y) < 1.5)) hit = 'another boost';
        if (L >= 8 && goals.some((b) => Math.hypot(b[0] - X, b[1] - Y) <= 2)) hit ||= 'a flag or end zone';
        if (hit && L >= 10) break;
      }
      if (L >= 10 && !hit && isSlant(at(d, X + i, Y + j))) hit = 'a slanted wall that turns it';
      if (L >= 10 && hit) out.push({ from: [x, y], to: [X, Y], hit });
    }
  return out;
}
export { find, unkey, walk };
