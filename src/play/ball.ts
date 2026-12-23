/* Your own ball on the map you draw on. T: roll while you draw. E: play from the pointer, the view goes along closely.
   The ball itself runs in worker.ts; here are its keys, its picture and the view that follows it. */
import { at, spawnsOf, targetsOf, unkey, type MapDoc } from '../map/map';
import { BLUE, GREEN, RED, YEL, flag } from '../view/draw';
import { canvas, hover, overlay, pan, redraw, size, view, zoom } from '../window/canvas';
import { changed, map, onChange, onMoved, trimNow } from '../window/state';
import { say } from '../window/dom';
import { busy } from '../window/tools';
import { KEYS, notInGame } from './engine';
import type { In, Out } from './worker';

export const ball = {
  x: 1.5,
  y: 1.5,
  vx: 0,
  vy: 0,
  angle: 0,
  up: true,
  flag: null as number | null,
  gates: [] as [number, number, number][],
};
/* off, rolling while you draw, or playing with the view on the ball */
export let mode: 'off' | 'roll' | 'play' = 'off';
const CODES: Record<string, number> = {
  KeyW: KEYS.up,
  ArrowUp: KEYS.up,
  KeyS: KEYS.down,
  ArrowDown: KEYS.down,
  KeyA: KEYS.left,
  ArrowLeft: KEYS.left,
  KeyD: KEYS.right,
  ArrowRight: KEYS.right,
};
const held = new Set<string>();
let team = 1,
  worker: Worker | null = null,
  given: MapDoc | null = null,
  waits = false,
  last = 0,
  popped = 0,
  thumb = 0,
  wasView: typeof view | null = null;

export const newWorker = () => {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.postMessage({ t: 'load', address: new URL('game/game.wasm', document.baseURI).href } satisfies In);
  return w;
};
const send = (m: In) => worker!.postMessage(m);
function begin() {
  if (worker) return;
  worker = newWorker();
  worker.onmessage = ({ data: m }: MessageEvent<Out>) => {
    if (m.t === 'map') {
      waits = false;
      sent = [0, 0];
    }
    if (m.t === 'error') {
      stop();
      worker?.terminate();
      worker = null;
      given = null;
      waits = false;
      say(`The ball can not roll on this map. ${m.text}`, { bad: true });
    }
    if (m.t !== 'ball' || mode === 'off') return;
    if (ball.up && !m.up) popped = performance.now();
    /* rolled on the map as it was before rows or columns came at the left or the top */
    const [dx, dy] = [sent[0] + by[0], sent[1] + by[1]];
    Object.assign(ball, m, { x: m.x + dx, y: m.y + dy, gates: m.gates.map(([x, y, s]) => [x + dx, y + dy, s]) });
    if (mode === 'play' && m.up) run.path.push([ball.x, ball.y]);
    follow();
    redraw();
  };
  worker.onerror = () => {
    stop();
    worker = null;
    say('The ball could not be loaded. Load the page again.', { bad: true });
  };
}
/* the map as it is right now goes under the ball */
function giveMap() {
  const m = map();
  if (m === given || waits) return;
  given = m;
  waits = true;
  send({ t: 'map', map: m, by });
  sent = by;
  by = [0, 0];
}
/* how far the map moved since the ball's worker got it, and with the one on its way there */
let by: [number, number] = [0, 0],
  sent: [number, number] = [0, 0];
onMoved.push((dx, dy) => {
  run.path = run.path.map(([x, y]) => [x + dx, y + dy]);
  if (mode === 'off') return;
  by = [by[0] + dx, by[1] + dy];
  ball.x += dx;
  ball.y += dy;
  if (wasView) wasView = { ...wasView, x: wasView.x - dx * wasView.scale, y: wasView.y - dy * wasView.scale };
});

const FREE = '., xomn%()\u00b1rbRBYSTU[]p';
/* the free tile nearest to a place */
function free(m: MapDoc, x: number, y: number): [number, number] {
  let best: [number, number] = [m.w / 2, m.h / 2],
    far = Infinity;
  for (let Y = 0; Y < m.h; Y++)
    for (let X = 0; X < m.w; X++) {
      const c = at(m, X, Y),
        d = (X + 0.5 - x) ** 2 + (Y + 0.5 - y) ** 2;
      if (c !== ' ' && FREE.includes(c) && d < far) {
        far = d;
        best = [X + 0.5, Y + 0.5];
      }
    }
  return best;
}
function home(m: MapDoc, t: number): [number, number] {
  const s = spawnsOf(m, t === 1 ? 'red' : 'blue')[0],
    tile = m.t.search(t === 1 ? /[rRS]/ : /[bBT]/);
  return s
    ? free(m, s.x + 0.5, s.y + 0.5)
    : tile >= 0
      ? free(m, (tile % m.w) + 0.5, Math.floor(tile / m.w) + 0.5)
      : free(m, m.w / 2, m.h / 2);
}
export function go(how: 'roll' | 'play', where: { x: number; y: number } | 'red' | 'blue' | 'last' = 'last') {
  begin();
  const m = map();
  if (where === 'red' || where === 'blue') {
    team = where === 'red' ? 1 : 2;
    [ball.x, ball.y] = home(m, team);
  } else if (where === 'last') [ball.x, ball.y] = ball.x === 1.5 && ball.y === 1.5 ? home(m, team) : free(m, ball.x, ball.y);
  else [ball.x, ball.y] = free(m, where.x, where.y);
  Object.assign(ball, { vx: 0, vy: 0, up: true, flag: null, gates: [] });
  const from = mode;
  mode = how;
  by = sent = [0, 0];
  giveMap();
  send({ t: 'go', x: ball.x, y: ball.y, team });
  if (how === 'play') run.path = [];
  if (how === 'play') {
    if (from !== 'play') wasView = { ...view };
    const s = size();
    /* about as many tiles as the game shows */
    zoom(Math.max(14, Math.sqrt((s.w * s.h) / 640)) / view.scale);
  }
  document.body.classList.toggle('playing', how === 'play');
  if (from === 'off') {
    last = performance.now();
    requestAnimationFrame(frame);
  }
  const less = notInGame(m);
  say(
    `${how === 'play' ? 'Roll with W A S D or the arrow keys. E or Esc ends it.' : 'Roll with W A S D or the arrow keys while you draw. T stops.'}${less ? ` ${less}` : ''}`,
  );
  canvas.focus({ preventScroll: true });
  changed();
}
export function stop() {
  if (mode === 'play' && wasView) {
    Object.assign(view, wasView);
    pan(0, 0);
  }
  mode = 'off';
  held.clear();
  thumb = 0;
  ball.up = true;
  document.body.classList.remove('playing');
  redraw();
  changed();
}
export const toggleRoll = () => (mode === 'off' ? go('roll') : stop());
export function togglePlay() {
  if (mode === 'play') return stop();
  const p = hover(),
    [dx, dy] = trimNow(p);
  go('play', p ? { x: p[0] + dx + 0.5, y: p[1] + dy + 0.5 } : 'last');
}

function frame(now: number) {
  if (mode === 'off') return;
  requestAnimationFrame(frame);
  giveMap();
  let keys = thumb;
  for (const k of held) keys |= CODES[k];
  send({ t: 'keys', keys, ms: Math.max(0, now - last) });
  last = now;
}
/* the view goes along: closely while you play, near the edges while you draw */
function follow() {
  const s = size(),
    x = ball.x * view.scale + view.x,
    y = ball.y * view.scale + view.y;
  if (mode === 'play') return pan((s.w / 2 - x) * 0.2, (s.h / 2 - y) * 0.2);
  if (busy()) return;
  const mx = Math.min(s.w * 0.22, 190),
    my = Math.min(s.h * 0.22, 150);
  const dx = Math.max(0, x - (s.w - mx)) - Math.max(0, mx - x),
    dy = Math.max(0, y - (s.h - my)) - Math.max(0, my - y);
  if (dx || dy) pan(-dx * 0.14, -dy * 0.14);
}
/* true: the key is the ball's */
export function ballKey(e: KeyboardEvent, down: boolean): boolean {
  if (!(e.code in CODES)) return false;
  if (!down) {
    held.delete(e.code);
    return mode !== 'off';
  }
  if (mode === 'off' || e.ctrlKey || e.metaKey || e.altKey) return false;
  held.add(e.code);
  return true;
}
addEventListener('blur', () => held.clear());
/* four large buttons for a phone, drawn by window/bars.ts */
export const thumbKeys = (keys: number) => {
  thumb = keys;
};
/* another map: the ball of the one before is not on it */
onChange((w) => {
  if (w.tab) {
    run.path = [];
    if (mode !== 'off') stop();
    ball.x = ball.y = 1.5;
  }
});

/* the way you took the last time you played, for View, Last run path */
export const run = { path: [] as [number, number][], shown: false };
overlay((g, _, s) => {
  if (!run.shown || run.path.length < 2) return;
  g.strokeStyle = '#7ee787';
  g.lineWidth = Math.max(0.1, 2 / s);
  g.beginPath();
  run.path.forEach(([x, y], i) =>
    i && Math.hypot(x - run.path[i - 1][0], y - run.path[i - 1][1]) < 1.5 ? g.lineTo(x, y) : g.moveTo(x, y),
  );
  g.stroke();
});
overlay((g, m) => {
  if (mode === 'off') return;
  const on = `${Math.floor(ball.x)},${Math.floor(ball.y)}`;
  if (at(m, ...unkey(on)) === 'x')
    for (const [x, y] of targetsOf(m, on)) {
      g.strokeStyle = YEL;
      g.lineWidth = 0.08;
      g.strokeRect(x, y, 1, 1);
    }
  /* gates that are not as usual while a button is held */
  for (const [x, y, now] of ball.gates) {
    g.fillStyle = ['#c9d2ef', RED, BLUE, GREEN][now];
    g.globalAlpha = 0.7;
    g.fillRect(x, y, 1, 1);
    g.globalAlpha = 1;
  }
  if (!ball.up) {
    const k = Math.min(1, (performance.now() - popped) / 380);
    g.strokeStyle = team === 1 ? RED : BLUE;
    g.globalAlpha = 1 - k;
    g.lineWidth = 0.16;
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI * 2) / 9;
      g.beginPath();
      g.arc(ball.x + Math.cos(a) * k * 1.3, ball.y + Math.sin(a) * k * 1.3, 0.1, 0, 7);
      g.stroke();
    }
    return;
  }
  g.save();
  g.translate(ball.x, ball.y);
  g.fillStyle = team === 1 ? '#e8483f' : '#3a86e0';
  g.strokeStyle = '#0b0e18';
  g.lineWidth = 0.06;
  g.beginPath();
  g.arc(0, 0, 0.45, 0, 7);
  g.fill();
  g.stroke();
  g.rotate(ball.angle);
  g.strokeStyle = 'rgba(255,255,255,.75)';
  g.lineWidth = 0.08;
  g.beginPath();
  g.arc(0, 0, 0.27, 0.2, 2.2);
  g.stroke();
  g.restore();
  if (ball.flag !== null) {
    g.translate(ball.x - 0.2, ball.y - 1.2);
    flag(g, [YEL, RED, BLUE][ball.flag]);
  }
});
export const rollingBall = () =>
  mode !== 'off' && ball.up ? ([ball.x, ball.y, ball.vx, ball.vy] as [number, number, number, number]) : null;
