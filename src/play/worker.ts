/* The game off the page's own thread, so drawing stays smooth. Three jobs:
   - your ball on the map while you draw: { t: 'map' } the map changed, { t: 'go' } put the ball there, { t: 'keys' } time went by
   - the boost test: { t: 'boost' } where a boost throws a ball that comes from each of 16 sides
   - bots alone: { t: 'bots' } whole games between bots, with what happened in them
   The answers are the messages named in Out. */
import { forGame, load, newBall, Room, waitingBall, type State } from './engine';
import type { MapDoc } from '../map/map';

export interface Flight {
  angle: number;
  path: [number, number][];
  end: 'pop' | 'slow' | 'far';
}
export interface GameResult {
  red: number;
  blue: number;
  grabs: number;
  pops: { x: number; y: number }[];
  heat: number[];
  seconds: number;
}
export type In =
  | { t: 'load'; address: string }
  | { t: 'map'; map: MapDoc; by: [number, number] }
  | { t: 'go'; x: number; y: number; team: number }
  | { t: 'keys'; keys: number; ms: number }
  | { t: 'boost'; map: MapDoc; x: number; y: number }
  | { t: 'bots'; map: MapDoc; games: number[]; size: number; seconds: number };
export type Out =
  | { t: 'map' }
  | {
      t: 'ball';
      x: number;
      y: number;
      vx: number;
      vy: number;
      angle: number;
      up: boolean;
      flag: number | null;
      gates: [number, number, number][];
    }
  | { t: 'boost'; x: number; y: number; flights: Flight[] }
  | { t: 'game'; result: GameResult }
  | { t: 'error'; text: string };

const page = self as unknown as { postMessage(m: Out): void; onmessage: (e: MessageEvent<In>) => void };
const TICK = 1000 / 60;
let ready: Promise<void> = Promise.resolve();

/* ---------- your ball ---------- */
let room: Room | null = null,
  map: MapDoc | null = null,
  state: State | null = null,
  owed = 0;
let start: [number, number] = [1.5, 1.5],
  team = 1,
  before: [number, number] = start,
  gone = 0;
let trail: [number, number][] = [];

function place(x: number, y: number) {
  const [s] = room!.read();
  /* the clock never runs out while you try things */
  state = { ...s, tick: s.tick, endsAt: s.tick + 1e8, phase: 'play', rests: [], gates: [], balls: [newBall(0, team, 'You', x, y)] };
  room!.put(state);
  before = [x, y];
  gone = 0;
}
/* by: how far everything on it moved since the last one */
function takeMap(next: MapDoc, by: [number, number]) {
  const fresh = new Room(forGame(next)),
    was = state?.balls[0];
  room?.free();
  room = fresh;
  map = next;
  if (!was) return;
  const flag = null,
    [x0, y0, vx, vy, angle, spin] = was[11],
    go = ([x, y]: [number, number]): [number, number] => [x + by[0], y + by[1]],
    [x, y] = go([x0, y0]);
  before = go(before);
  start = go(start);
  trail = trail.map(go);
  const [s] = room.read();
  state = {
    ...s,
    endsAt: s.tick + 1e8,
    balls: [[0, team, 'You', 0, was[4], s.tick + 180, flag, 0, [0, 0, 0], 0, 0, [x, y, vx, vy, angle, spin]]],
  };
  room.put(state);
}
function tick(keys: number) {
  if (gone) {
    /* popped: a moment to see it, then back a little before the place where it happened */
    if (++gone < 30) return;
    const back = trail.length > 3 ? trail[trail.length - 3] : start;
    trail = trail.slice(0, -2);
    place(...back);
    return;
  }
  const was = state!.balls[0][11];
  before = [was[0], was[1]];
  room!.step(0, keys);
  [state] = room!.read();
  const ball = state.balls[0],
    [x, y] = ball[11];
  if (!ball[4]) {
    gone = 1;
    return;
  }
  if (state.tick % 20 === 0) trail = [...trail, [x, y] as [number, number]].slice(-30);
  /* a used boost, bomb or power-up is there again as soon as you are away from it: here you try things and do not wait */
  if (state.tick % 30 === 0) {
    const rests = state.rests.filter(([i]) => Math.hypot(room!.pieces[i].x - x, room!.pieces[i].y - y) < 4);
    if (rests.length < state.rests.length) room!.put((state = { ...state, rests }));
  }
}
function tellBall() {
  const ball = state!.balls[0],
    [x, y, vx, vy, angle] = ball[11],
    part = Math.min(1, owed / TICK),
    far = Math.hypot(x - before[0], y - before[1]) > 1.5;
  page.postMessage({
    t: 'ball',
    x: far ? x : before[0] + (x - before[0]) * part,
    y: far ? y : before[1] + (y - before[1]) * part,
    vx,
    vy,
    angle,
    up: !gone,
    flag: ball[6] === null ? null : room!.pieces[ball[6]].team,
    gates: state!.gates.map(([i, g]) => [room!.pieces[i].x - 0.5, room!.pieces[i].y - 0.5, g]),
  });
}

/* ---------- the boost test ---------- */
function flights(m: MapDoc, x: number, y: number): Flight[] {
  const game = new Room(forGame(m)),
    side = m.t[y * m.w + x] === 'n' ? 2 : 1,
    out: Flight[] = [];
  for (let k = 0; k < 16; k++) {
    const angle = (k * Math.PI) / 8,
      path: [number, number][] = [[x + 0.5, y + 0.5]],
      [s] = game.read();
    game.put({
      ...s,
      endsAt: s.tick + 1e8,
      phase: 'play',
      rests: [],
      gates: [],
      balls: [newBall(0, side, 'You', x + 0.5, y + 0.5, Math.cos(angle) * 6.25, Math.sin(angle) * 6.25)],
    });
    let end: Flight['end'] = 'far';
    for (let i = 0; i < 150; i++) {
      game.step(0, 0);
      const [now] = game.read(),
        ball = now.balls[0],
        last = path[path.length - 1];
      if (!ball[4]) {
        end = 'pop';
        break;
      }
      const [bx, by] = ball[11];
      if (i > 20 && Math.hypot(bx - last[0], by - last[1]) < 0.02) {
        end = 'slow';
        break;
      }
      path.push([bx, by]);
    }
    out.push({ angle, path, end });
  }
  game.free();
  return out;
}

/* ---------- games between bots ---------- */
function botGame(m: MapDoc, seed: number, size: number, seconds: number): GameResult {
  const game = new Room(forGame(m), seed),
    [first] = game.read();
  const balls = Array.from({ length: size * 2 }, (_, i) => waitingBall(i, (i % 2) + 1, `Bot ${i + 1}`));
  game.put({ ...first, endsAt: seconds * 60, balls });
  const r: GameResult = { red: 0, blue: 0, grabs: 0, pops: [], heat: new Array(m.w * m.h).fill(0), seconds: 0 };
  for (let i = 0; i < seconds * 60; i++) {
    game.step(-1, 0, true);
    if (i % 4) continue;
    const [now, events] = game.read();
    r.seconds = Math.round(now.tick / 60);
    for (const e of events)
      if (e.kind === 'grab') r.grabs++;
      else if (e.kind === 'pop') r.pops.push({ x: e.x, y: e.y });
    for (const b of now.balls)
      if (b[4]) {
        const at = Math.floor(b[11][1]) * m.w + Math.floor(b[11][0]);
        if (at >= 0 && at < r.heat.length) r.heat[at]++;
      }
    [, r.red, r.blue] = now.score;
    if (now.phase === 'over') break;
  }
  game.free();
  return r;
}

page.onmessage = async ({ data: m }) => {
  try {
    if (m.t === 'load') {
      await (ready = load(m.address));
      return;
    }
    await ready;
    if (m.t === 'map') {
      takeMap(m.map, m.by);
      page.postMessage({ t: 'map' });
    }
    if (m.t === 'go') {
      start = [m.x, m.y];
      team = m.team;
      trail = [];
      owed = 0;
      if (map) {
        place(m.x, m.y);
        tellBall();
      }
    }
    if (m.t === 'keys' && room && state) {
      for (owed += Math.min(100, m.ms); owed >= TICK; owed -= TICK) tick(m.keys);
      tellBall();
    }
    if (m.t === 'boost') page.postMessage({ t: 'boost', x: m.x, y: m.y, flights: flights(m.map, m.x, m.y) });
    if (m.t === 'bots') for (const n of m.games) page.postMessage({ t: 'game', result: botGame(m.map, n, m.size, m.seconds) });
  } catch (e) {
    page.postMessage({ t: 'error', text: (e as Error)?.message || 'The game could not run.' });
  }
};
