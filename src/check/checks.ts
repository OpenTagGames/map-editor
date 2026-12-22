/* What is wrong with a map, in plain words, each with its places. */
import { canWire, isPortal, isSlant, isSolid, swapGate, swapTile, turnTile } from '../map/pieces';
import { at, exitOf, gateAt, gateGroup, key, marsOf, spawnsOf, targetsOf, unkey, type MapDoc, type P } from '../map/map';
import { copies, type Sym } from '../map/symmetry';
import { find, open, spread } from './paths';

/* stops: the test game can not start with it */
export interface Note {
  level: 'bad' | 'warn' | 'info';
  stops?: boolean;
  text: string;
  cells: P[];
  fix?: { name: string; id: string };
}
const s = (n: number, one: string, many = one + 's') => `${n === 1 ? 'A' : n} ${n === 1 ? one : many}`;
const is = (n: number) => (n === 1 ? 'is' : 'are');
/* a wall hems the ball in there: also the solid half of a slanted wall */
const wallish = (c: string) => c === '' || isSolid(c);

/* tiles a ball gets to from some places (gates count as open: they open; spikes pop you, so nobody rolls over them) */
function reach(d: MapDoc, from: P[], rev = false): Uint8Array {
  const seen = new Uint8Array(d.w * d.h),
    q: number[] = [];
  const add = (x: number, y: number) => {
    const c = at(d, x, y),
      i = y * d.w + x;
    if (!open(c) || c === '*' || seen[i]) return;
    seen[i] = 1;
    q.push(i);
  };
  const into = new Map<string, P[]>();
  if (rev)
    for (const k of Object.keys(d.j.portals ?? {})) {
      const e = exitOf(d, k);
      if (e && isPortal(at(d, ...unkey(k)))) into.set(key(...e), [...(into.get(key(...e)) ?? []), unkey(k)]);
    }
  /* through a slanted wall only by its open half */
  const side: Record<string, [number, number]> = { '7': [1, 1], '9': [-1, 1], '1': [1, -1], '3': [-1, -1] };
  const by = (c: string, dx: number, dy: number) => {
    const o = side[c];
    return !o || (dx ? o[0] === dx : o[1] === dy);
  };
  for (const p of from) add(...p);
  while (q.length) {
    const i = q.pop()!,
      x = i % d.w,
      y = (i / d.w) | 0,
      c = d.t[i];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = at(d, x + dx, y + dy);
      if (n && by(c, dx, dy) && by(n, -dx, -dy)) add(x + dx, y + dy);
    }
    if (rev) for (const p of into.get(key(x, y)) ?? []) add(...p);
    else if (isPortal(c)) {
      const e = exitOf(d, key(x, y));
      if (e) add(...e);
    }
  }
  return seen;
}
/* the symmetry the map comes closest to, and the tiles that break it */
export function symmetryOf(d: MapDoc): { sym: Sym; off: P[] } | null {
  let best: { sym: Sym; off: P[] } | null = null;
  const solid = d.t.replace(/ /g, '').length;
  for (const sym of ['half', 'lr', 'tb', ...(d.w === d.h ? ['down', 'up'] : [])] as Sym[]) {
    const off: P[] = [];
    for (let y = 0; y < d.h; y++)
      for (let x = 0; x < d.w; x++) {
        const [, c] = copies(sym, d.w, d.h, x, y);
        if (!c) continue;
        const a = at(d, x, y),
          b = at(d, c.x, c.y),
          want = swapTile(turnTile(a, c.m));
        /* (a neutral thing off the middle has a neutral twin; either floor is floor) */
        const f = (q: string) => (q === ',' ? '.' : q);
        if (f(want) !== f(b) || (a === 'g' && swapGate(gateAt(d, x, y)) !== gateAt(d, c.x, c.y))) off.push([x, y]);
      }
    if (!best || off.length < best.off.length) best = { sym, off };
  }
  return best && best.off.length < Math.max(8, solid * 0.12) ? best : null;
}

export function check(d: MapDoc): Note[] {
  const out: Note[] = [];
  const say = (level: Note['level'], text: string, cells: P[] = [], fix?: Note['fix']) => void out.push({ level, text, cells, fix });
  const red = find(d, 'RS'),
    blue = find(d, 'BT'),
    yel = find(d, 'YU'),
    er = find(d, '['),
    eb = find(d, ']');
  const nf = yel.length > 0;
  /* flags */
  if (!red.length && !blue.length && !yel.length)
    out.push({
      level: 'bad',
      stops: true,
      cells: [],
      text: 'There is no flag yet. Place a red and a blue flag, or a neutral flag with a red and a blue end zone.',
    });
  else if (!nf && !red.length !== !blue.length)
    out.push({
      level: 'bad',
      stops: true,
      cells: [...red, ...blue],
      text: `Only ${red.length ? 'red' : 'blue'} has a flag. ${red.length ? 'Blue' : 'Red'} needs one too.`,
    });
  else if (nf && !red.length && !blue.length && !er.length && !eb.length)
    say('info', 'A neutral flag and no end zones: the team that holds the flag longest wins. Add end zones if you want scoring.', yel);
  else if (nf && !er.length !== !eb.length && !red.length && !blue.length)
    say('warn', `Only ${er.length ? 'red' : 'blue'} has an end zone, so only that team can score.`, [...er, ...eb]);
  if (!nf && (er.length || eb.length) && red.length && blue.length)
    say('info', 'End zones do something only with a neutral flag.', [...er, ...eb]);
  if (red.length > 1 || blue.length > 1)
    say('info', 'A team has more than one flag. All of them count.', [...(red.length > 1 ? red : []), ...(blue.length > 1 ? blue : [])]);

  /* where balls start */
  const start: Record<'red' | 'blue', P[]> = { red: [], blue: [] };
  for (const team of ['red', 'blue'] as const) {
    const T = team === 'red' ? 'Red' : 'Blue',
      tiles = find(d, team === 'red' ? 'r' : 'b'),
      pts = spawnsOf(d, team),
      stuck: P[] = [],
      sharp: P[] = [];
    for (const p of pts) {
      const R = Math.max(0, Number(p.radius) || 0),
        c = at(d, p.x, p.y);
      let free = 0;
      for (let y = Math.floor(p.y - R); y <= p.y + R; y++)
        for (let x = Math.floor(p.x - R); x <= p.x + R; x++)
          if (Math.hypot(x - p.x, y - p.y) <= R && '., ()±'.includes(at(d, x, y) || '#')) {
            free++;
            start[team].push([x, y]);
          }
      if (!free) stuck.push([p.x, p.y]);
      else if (wallish(c) || c === ' ') {
        if (R < 1) stuck.push([p.x, p.y]);
      }
      if (c === '*') sharp.push([p.x, p.y]);
    }
    if (stuck.length)
      say('bad', `${s(stuck.length, `${team} spawn point`)} ${is(stuck.length)} in a wall or has no clear floor in its circle.`, stuck);
    if (sharp.length) say('warn', `${s(sharp.length, `${team} spawn point`)} ${is(sharp.length)} on a spike.`, sharp);
    if (!pts.length && !tiles.length && (red.length || blue.length || nf))
      say(
        (team === 'red' ? red : blue).length ? 'warn' : 'bad',
        `${T} has no spawn point${(team === 'red' ? red : blue).length ? ', so its balls start on the flag' : ''}. Place one near its base.`,
      );
    start[team].push(...tiles);
    if (!start[team].length) start[team].push(...(team === 'red' ? red : blue));
  }
  const all = [...start.red, ...start.blue, ...red, ...blue, ...yel].filter((p) => open(at(d, ...p)));

  /* buttons and gates */
  const idle: P[] = [],
    dead: P[] = [],
    shut: P[] = [],
    ghost: P[] = [];
  for (const p of find(d, 'x')) if (!targetsOf(d, key(...p)).some((t) => canWire(at(d, ...t)))) idle.push(p);
  for (const k of Object.keys(d.j.switches ?? {})) {
    const b = unkey(k);
    if (at(d, ...b) !== 'x') ghost.push(b);
    else for (const t of targetsOf(d, k)) if (!canWire(at(d, ...t))) ghost.push(t);
  }
  const wired = new Set(Object.keys(d.j.switches ?? {}).flatMap((k) => targetsOf(d, k).map((t) => key(...t)))),
    done = new Set<string>();
  const half: P[] = [];
  for (const p of find(d, 'g')) {
    if (done.has(key(...p))) continue;
    const grp = gateGroup(d, ...p);
    for (const q of grp) done.add(key(...q));
    const n = grp.filter((q) => wired.has(key(...q))).length;
    if (!n) (gateAt(d, ...p) === 'off' ? dead : shut).push(...grp);
    else if (n < grp.length) half.push(...grp.filter((q) => !wired.has(key(...q))));
  }
  if (idle.length)
    say(
      'warn',
      `${s(idle.length, 'button')} ${idle.length === 1 ? 'does' : 'do'} nothing. Wire ${idle.length === 1 ? 'it' : 'them'} to a gate or a bomb with the Wire tool (W).`,
      idle,
      { name: 'Wire it', id: 'wire' },
    );
  if (dead.length) say('warn', 'A gate without a button never closes. Wire a button to it (W).', dead, { name: 'Wire it', id: 'wire' });
  if (shut.length) say('info', 'A gate has no button, so it always stays as it is. That is fine if you mean it.', shut);
  if (half.length)
    say(
      'warn',
      `${s(half.length, 'gate tile')} next to a wired gate ${is(half.length)} not wired, so part of the gate does not change.`,
      half,
      { name: 'Wire the rest', id: 'gates' },
    );
  if (ghost.length) say('info', 'The file has wires to places with no button, gate or bomb. They do nothing.', ghost);

  /* portals */
  const ports = find(d, 'puv'),
    into = new Set<string>(),
    lost: P[] = [],
    wall: P[] = [],
    hurt: P[] = [];
  for (const p of ports) {
    const e = exitOf(d, key(...p));
    if (e) into.add(key(...e));
  }
  for (const p of ports) {
    const e = exitOf(d, key(...p));
    if (!e) {
      if (!into.has(key(...p))) lost.push(p);
      continue;
    }
    const c = at(d, ...e);
    if (wallish(c) || isSlant(c)) wall.push(p, e);
    else if (
      c === '*' ||
      (!isPortal(c) &&
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([i, j]) => at(d, e[0] + i, e[1] + j) === '*'))
    )
      hurt.push(p, e);
  }
  if (lost.length)
    say(
      'bad',
      `${s(lost.length, 'portal')} ${lost.length === 1 ? 'leads' : 'lead'} nowhere. Join ${lost.length === 1 ? 'it' : 'them'} to another portal with the Wire tool (W).`,
      lost,
      { name: 'Join it', id: 'wire' },
    );
  if (wall.length) say('bad', 'A portal leads into a wall.', wall);
  if (hurt.length) say('warn', 'A portal leads onto or right next to a spike.', hurt);

  /* can everyone get everywhere */
  if (all.length) {
    const fwd = reach(d, all),
      home = [...red, ...blue, ...yel].filter((p) => open(at(d, ...p))),
      rev = reach(d, home.length ? home : all, true);
    const trap: P[] = [],
      cut: P[] = [];
    for (let i = 0; i < d.t.length; i++) {
      const c = d.t[i],
        p: P = [i % d.w, (i / d.w) | 0];
      if (c === ' ' || isSlant(c)) continue;
      if (fwd[i] && !rev[i]) trap.push(p);
      else if (!fwd[i] && open(c) && c !== '*') cut.push(p);
    }
    if (trap.length) say('bad', 'A one way trap: a ball that gets in here can not get out again.', trap);
    const cutThings = cut.filter((p) => at(d, ...p) !== '.' && at(d, ...p) !== ',');
    if (cutThings.length) say('warn', 'Pieces are placed where no ball can get to.', cutThings);
    else if (cut.length) say('info', `${cut.length} floor ${cut.length === 1 ? 'tile' : 'tiles'} can not be reached.`, cut);
    if (red.length && blue.length) {
      const a = reach(d, [red[0]]);
      if (blue.every((p) => !a[p[1] * d.w + p[0]])) say('bad', 'There is no way from the red flag to the blue flag.', [red[0], blue[0]]);
    }
    /* the way out of the map */
    const leak: P[] = [];
    for (let i = 0; i < d.t.length; i++) {
      const x = i % d.w,
        y = (i / d.w) | 0;
      if (
        fwd[i] &&
        d.t[i] !== ' ' &&
        (x === 0 ||
          y === 0 ||
          x === d.w - 1 ||
          y === d.h - 1 ||
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([dx, dy]) => at(d, x + dx, y + dy) === ' ')) &&
        !isSlant(d.t[i])
      )
        leak.push([x, y]);
    }
    const seenOut = leak.filter(([x, y]) => x === 0 || y === 0 || x === d.w - 1 || y === d.h - 1 || edgeSpace(d, x, y));
    if (seenOut.length) say('warn', 'The map is open here: a ball can roll out of it. Close it with a wall.', seenOut);
  }

  /* fair for both sides */
  const near = symmetryOf(d);
  if (near && near.off.length)
    say(
      'warn',
      `The two sides are not the same: ${near.off.length} ${near.off.length === 1 ? 'tile differs from its twin' : 'tiles differ from their twins'} on the other side.`,
      near.off,
      { name: 'Copy left side over', id: 'mirror' },
    );
  if (!near && red.length && blue.length) {
    const a = spread(d, red[0]),
      b = spread(d, blue[0]);
    const uneven: string[] = [];
    for (const [cs, name] of [
      ['omn', 'boosts'],
      ['%', 'power-ups'],
      ['@', 'bombs'],
      ['puv', 'portals'],
    ] as const) {
      const n = [a, b].map(
        (f) => find(d, cs).filter((p) => f.dist[p[1] * d.w + p[0]] < (f === a ? b : a).dist[p[1] * d.w + p[0]] - 2).length,
      );
      if (Math.abs(n[0] - n[1]) > 0) uneven.push(`${n[0]} ${name} nearer to red and ${n[1]} nearer to blue`);
    }
    if (uneven.length) say('warn', `The sides may not be fair: ${uneven.join(', ')}.`);
  }
  /* smaller things */
  const off = marsOf(d)
    .filter((m) => {
      const c = at(d, m.x, m.y);
      return !c || isSolid(c) || isSlant(c) || c === '*';
    })
    .map((m): P => [m.x, m.y]);
  if (off.length) say('warn', `${s(off.length, 'marsball')} ${is(off.length)} not on floor.`, off);
  if (Object.keys(d.odd).length)
    say(
      'info',
      'Some pixels of the file you opened have colors no piece has. They stay as they were until you draw over them.',
      Object.keys(d.odd)
        .slice(0, 200)
        .map((i): P => [Number(i) % d.w, (Number(i) / d.w) | 0]),
    );
  if (!String(d.j.info?.name ?? '').trim() || String(d.j.info?.name) === 'Untitled')
    say('info', 'Give the map a name before you share it.');
  if (!String(d.j.info?.author ?? '').trim()) say('info', 'Put your name in as the author. Map sites ask for one.');
  return out.sort((a, b) => 'bwi'.indexOf(a.level[0]) - 'bwi'.indexOf(b.level[0]));
}
/* empty space beside a tile that runs on to the picture's edge */
function edgeSpace(d: MapDoc, x: number, y: number): boolean {
  const c = OUT.get(d) ?? OUT.set(d, outside(d)).get(d)!;
  return [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(([i, j]) => x + i >= 0 && y + j >= 0 && x + i < d.w && y + j < d.h && c[(y + j) * d.w + x + i] === 1);
}
const OUT = new WeakMap<MapDoc, Uint8Array>();
function outside(d: MapDoc) {
  const seen = new Uint8Array(d.w * d.h),
    q: P[] = [];
  const add = (x: number, y: number) => {
    if (at(d, x, y) !== ' ' || seen[y * d.w + x]) return;
    seen[y * d.w + x] = 1;
    q.push([x, y]);
  };
  for (let x = 0; x < d.w; x++) {
    add(x, 0);
    add(x, d.h - 1);
  }
  for (let y = 0; y < d.h; y++) {
    add(0, y);
    add(d.w - 1, y);
  }
  while (q.length) {
    const [x, y] = q.pop()!;
    add(x + 1, y);
    add(x - 1, y);
    add(x, y + 1);
    add(x, y - 1);
  }
  return seen;
}

/* what keeps a map from being played at all */
export const errors = (d: MapDoc) =>
  check(d)
    .filter((n) => n.level === 'bad' && n.stops)
    .map((n) => n.text);
