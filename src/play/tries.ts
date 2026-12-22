/* Trying a map without playing it yourself: where a boost throws a ball, ten games between bots, and lines for lanes,
   chases and long boost paths. All of it is drawn over the map. */
import { at, type MapDoc, type P } from '../map/map';
import { boostPaths, chases, ends, lanes, type BoostPath, type Chase, type Lane } from '../check/paths';
import { BLUE, RED, YEL } from '../view/draw';
import { beforeTools, overlay, pointer, redraw, type G } from '../window/canvas';
import { changed, map, onChange } from '../window/state';
import { say } from '../window/dom';
import { newWorker } from './ball';
import type { Flight, GameResult, In, Out } from './worker';

/* ---------- the boost test ---------- */
export const boost = { on: false, flights: null as { x: number; y: number; flights: Flight[] } | null };
let pilot: Worker | null = null;
const CLICK = 'Click a boost. The lines show where it throws a ball that rolls onto it. Esc ends the test.';
export function toggleBoostTest() {
  boost.on = !boost.on;
  boost.flights = null;
  if (boost.on) say(CLICK);
  redraw();
  changed();
}
beforeTools.push((p) => {
  if (!boost.on) return false;
  const m = map(),
    near = [0, -1, 1].flatMap((j) => [0, -1, 1].map((i): P => [p[0] + i, p[1] + j])),
    b = near.find((q) => 'omn'.includes(at(m, ...q) || '#'));
  if (!b) {
    boost.flights = null;
    say(CLICK);
    redraw();
    return true;
  }
  if (!pilot) {
    pilot = newWorker();
    pilot.onmessage = ({ data }: MessageEvent<Out>) => {
      if (data.t === 'error') say(data.text, { bad: true });
      if (data.t !== 'boost' || !boost.on) return;
      boost.flights = data;
      say('Point around the boost to pick the side the ball comes from. Red lines end in a pop.');
      redraw();
    };
  }
  pilot.postMessage({ t: 'boost', map: m, x: b[0], y: b[1] } satisfies In);
  return true;
});

/* ---------- ten games by bots ---------- */
export const bots = { results: [] as GameResult[], of: null as MapDoc | null, left: 0, size: 4, trouble: '', dots: true };
let crew: Worker[] = [];
export function stopBots() {
  for (const w of crew) w.terminate();
  crew = [];
  bots.left = 0;
  changed();
}
export function runBots() {
  stopBots();
  const m = map(),
    total = 10,
    many = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  Object.assign(bots, { results: [], of: m, left: total, trouble: '' });
  for (let i = 0; i < many; i++) {
    const w = newWorker(),
      fail = (text: string) => {
        stopBots();
        bots.trouble = text;
        changed();
      };
    crew.push(w);
    w.onerror = () => fail('The games could not run in this browser.');
    w.onmessage = ({ data }: MessageEvent<Out>) => {
      if (data.t === 'error') return fail(data.text);
      if (data.t !== 'game') return;
      bots.results.push(data.result);
      if (!--bots.left) stopBots();
      redraw();
      changed();
    };
    w.postMessage({
      t: 'bots',
      map: m,
      size: bots.size,
      seconds: 180,
      games: Array.from({ length: total }, (_, n) => n + 1).filter((n) => n % many === i),
    } satisfies In);
  }
  changed();
}

/* ---------- lanes, chases, boost paths ---------- */
export const show = { lanes: false, chases: false, boosts: false };
let worked: MapDoc | null = null,
  lane: Lane[] = [],
  chase: Chase[] = [],
  paths: BoostPath[] = [];
function work() {
  const m = map();
  if (m === worked) return;
  worked = m;
  lane = show.lanes || show.chases ? lanes(m) : [];
  chase = show.chases ? chases(m, lane) : [];
  paths = show.boosts ? boostPaths(m) : [];
}
export function toggleLines(k: keyof typeof show) {
  show[k] = !show[k];
  worked = null;
  work();
  redraw();
  changed();
  if (!show[k]) return;
  if (k === 'lanes')
    say(
      lane.length
        ? `${lane.length} ${lane.length === 1 ? 'way' : 'ways'} ${ends(map())!.what}: ${lane.map((l) => Math.round(l.len)).join(', ')} tiles.`
        : 'No way found between the flags yet.',
    );
  if (k === 'chases')
    say(
      chase.length
        ? chase
            .map(
              (c) => `Lane ${c.lane + 1}: ${c.team} coming back at its spawn cuts the runner off ${Math.round(c.share * 100)}% of the way.`,
            )
            .join(' ')
        : 'Nobody coming back at a spawn can cut a runner off on these lanes.',
    );
  if (k === 'boosts')
    say(
      paths.length
        ? `${paths.length} straight boost ${paths.length === 1 ? 'path' : 'paths'} of 10 tiles or more.`
        : 'No boost has a free straight of 10 tiles that ends at something useful.',
    );
}
onChange((w) => {
  if (!w.map) return;
  boost.flights = null;
  if (w.tab) {
    boost.on = false;
    if (bots.left) stopBots();
  }
});

/* ---------- the picture ---------- */
type Path = readonly (readonly [number, number])[];
function way(g: G, s: number, p: Path, color: string, width: number, off = 0.5) {
  const far = (i: number) => Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) >= 2.5;
  g.strokeStyle = color;
  g.lineWidth = Math.max(width, 2 / s);
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  p.forEach((q, i) => (i && !far(i) ? g.lineTo(q[0] + off, q[1] + off) : g.moveTo(q[0] + off, q[1] + off)));
  g.stroke();
  /* through a portal: a thin dashed jump */
  g.setLineDash([0.25, 0.35]);
  g.lineWidth = Math.max(width / 4, 1 / s);
  g.beginPath();
  p.forEach((q, i) => {
    if (i && far(i)) {
      g.moveTo(p[i - 1][0] + off, p[i - 1][1] + off);
      g.lineTo(q[0] + off, q[1] + off);
    }
  });
  g.stroke();
  g.setLineDash([]);
}
const dot = (g: G, x: number, y: number, r: number, color: string) => {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
};
const LANE = ['#ffe28a', '#8fe3b0', '#b9a5ff', '#ffa98a'];
overlay((g, m, s) => {
  if (show.lanes || show.chases || show.boosts) work();
  if (show.lanes)
    lane.forEach((l, i) => {
      g.globalAlpha = 0.75;
      way(g, s, l.p, LANE[i], 0.34);
      g.globalAlpha = 1;
      const [x, y] = l.p[Math.floor(l.p.length * (0.42 + 0.06 * i))];
      dot(g, x + 0.5, y + 0.5, 0.62, LANE[i]);
      g.fillStyle = '#14161f';
      g.font = '700 0.9px system-ui';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), x + 0.5, y + 0.55);
    });
  if (show.boosts) for (const b of paths) way(g, s, [b.from, ...steps(b.from, b.to)], 'rgba(255,240,120,.85)', 0.09);
  if (show.chases)
    for (const c of chase) {
      const k = c.team === 'red' ? RED : BLUE,
        [x, y] = [c.meet[0] + 0.5, c.meet[1] + 0.5];
      way(g, s, c.p, k, 0.12);
      dot(g, x, y, 0.45, k);
      g.strokeStyle = '#fff';
      g.lineWidth = 0.1;
      g.beginPath();
      g.moveTo(x - 0.2, y - 0.2);
      g.lineTo(x + 0.2, y + 0.2);
      g.moveTo(x + 0.2, y - 0.2);
      g.lineTo(x - 0.2, y + 0.2);
      g.stroke();
    }
  const f = boost.flights;
  if (f) {
    /* the side the pointer is on picks the ball that rolls in from there */
    const p = pointer.at,
      a = p ? Math.atan2(f.y + 0.5 - p[1], f.x + 0.5 - p[0]) : 0,
      off = (q: Flight) => Math.abs(Math.atan2(Math.sin(q.angle - a), Math.cos(q.angle - a)));
    const main = p ? f.flights.reduce((b, q) => (off(q) < off(b) ? q : b)) : null;
    for (const q of f.flights) {
      g.globalAlpha = q === main ? 1 : 0.4;
      const end = q.path[q.path.length - 1],
        c = q.end === 'pop' ? RED : q === main ? YEL : '#fff2a0';
      way(g, s, q.path, c, q === main ? 0.24 : 0.08, 0);
      dot(g, ...end, q === main ? 0.35 : 0.2, c);
    }
    g.globalAlpha = 1;
  }
  if (bots.dots && bots.results.length && bots.of === m) {
    g.globalAlpha = 0.6;
    for (const r of bots.results) for (const p of r.pops) dot(g, p.x, p.y, 0.2, '#ffb03a');
    g.globalAlpha = 1;
  }
});
/* a straight in steps of a tile, so that it is not taken for a jump */
const steps = (a: P, b: P): [number, number][] => {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
  return Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n]);
};
