/* The tools: what a press, a drag and a release on the map do. Each finished action is one step of undo. */
import { at, cut, Edit, exitOf, gateAt, gateGroup, key, moveParts, pieceAt, type MapDoc, type P, type Rect } from '../map/map';
import { BY_C, BY_ID, canWire, fitSlant, GATES, isPortal, isSolid, swapGate, swapTile, turnTile, type Piece } from '../map/pieces';
import { copies, type Copy } from '../map/symmetry';
import { drawPiece } from '../view/draw';
import { beforeTools, canvas, hover, kindOf, overlay, pan, pointer, redraw, thingAt, toTiles, under, view, zoom } from './canvas';
import { change, changed, map, onMoved, set, state, type Tool } from './state';
import { closeMenu, say } from './dom';
import { changeIn, filled, floating, place, roomFor, type Floating } from './select';
import { openTileMenu } from './menus';
import { setting } from '../files/store';

/* ---------- putting pieces down ---------- */
/* the piece as it is in one of the other halves: turned, and the other team's where the teams change */
function twin(p: Piece, c: Copy): Piece {
  if (p.thing) return !c.swap || p.thing === 'mars' ? p : BY_ID[p.thing === 'spawnRed' ? 'spawnBlue' : 'spawnRed'];
  if (p.gate) return GATES[c.swap ? swapGate(p.gate) : p.gate];
  const t = turnTile(p.c, c.m);
  return BY_C[c.swap ? swapTile(t) : t];
}
const locked = (e: Edit, x: number, y: number) => {
  const k = kindOf(e.get(x, y));
  return !!k && state.locked.has(k);
};
function put(e: Edit, x: number, y: number, p: Piece) {
  if (!e.get(x, y) || (state.keep && e.get(x, y) !== '.' && !p.thing) || locked(e, x, y)) return;
  if (p.auto) p = BY_C[fitSlant((dx, dy) => isSolid(e.get(x + dx, y + dy)))];
  for (const c of copies(state.sym, e.w, e.h, x, y)) {
    if (locked(e, c.x, c.y)) continue;
    const q = twin(p, c);
    if (q.thing === 'mars') e.mars(c.x, c.y);
    else if (q.thing) {
      e.dropSpawn(c.x, c.y);
      e.spawn(q.thing === 'spawnRed' ? 'red' : 'blue', c.x, c.y, 3);
    } else e.set(c.x, c.y, q);
  }
}
function wipe(e: Edit, x: number, y: number, empty: boolean) {
  for (const c of copies(state.sym, e.w, e.h, x, y)) {
    if (!e.get(c.x, c.y) || locked(e, c.x, c.y)) continue;
    if (!state.locked.has('flags')) e.dropSpawn(c.x, c.y);
    e.dropMars(c.x, c.y);
    if (empty) e.set(c.x, c.y, BY_ID.empty);
    else if (e.get(c.x, c.y) !== ' ') e.set(c.x, c.y, BY_ID.floor);
  }
}
/* the tiles under a brush of 1, 2 or 3 */
const brush = ([x, y]: P): P[] => {
  const o: P[] = [],
    n = state.size,
    d = n > 2 ? 1 : 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o.push([x + i - d, y + j - d]);
  return o;
};
export function lineOf(a: P, b: P): P[] {
  const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) || 1;
  return Array.from({ length: n + 1 }, (_, i): P => [
    Math.round(a[0] + ((b[0] - a[0]) * i) / n),
    Math.round(a[1] + ((b[1] - a[1]) * i) / n),
  ]);
}
export const rectOf = (a: P, b: P): Rect => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  w: Math.abs(a[0] - b[0]) + 1,
  h: Math.abs(a[1] - b[1]) + 1,
});
function shape(tool: Tool, a: P, b: P): P[] {
  if (tool === 'line') return lineOf(a, b);
  const r = rectOf(a, b),
    o: P[] = [];
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++)
      if (tool === 'box' || x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1) o.push([x, y]);
  return o;
}
/* the touching tiles that are the same as this one */
export function same(m: MapDoc, [x, y]: P): P[] {
  const c = at(m, x, y),
    g = gateAt(m, x, y),
    seen = new Set([key(x, y)]),
    o: P[] = [[x, y]];
  for (let i = 0; i < o.length; i++)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const [X, Y] = [o[i][0] + dx, o[i][1] + dy];
      if (seen.has(key(X, Y)) || at(m, X, Y) !== c || (c === 'g' && gateAt(m, X, Y) !== g)) continue;
      seen.add(key(X, Y));
      o.push([X, Y]);
    }
  return o;
}

/* ---------- wires and portals ---------- */
let from: P | null = null,
  loose: P | null = null;
export const wireFrom = (p: P | null) => {
  from = p;
  if (p) {
    state.tool = 'wire';
    say('Now click what it works: a gate, a bomb or another portal. Esc stops.');
  }
  changed();
};
const works = (m: MapDoc, p: P) => at(m, ...p) === 'x' || canWire(at(m, ...p)) || isPortal(at(m, ...p));
/* the same join in every other half */
function join(m: MapDoc, a: P, b: P, f: (e: Edit, a: P, b: P) => void) {
  const e = new Edit(m),
    A = copies(state.sym, m.w, m.h, ...a),
    B = copies(state.sym, m.w, m.h, ...b);
  for (const c of A) {
    const d = B.find((q) => q.n === c.n);
    if (d) f(e, [c.x, c.y], [d.x, d.y]);
  }
  return e.done();
}
function wire(p: P) {
  const m = map();
  if (!works(m, p)) {
    from = null;
    say('A wire goes from a button to a gate or a bomb, or from a portal to a portal.');
    return;
  }
  if (!from) return wireFrom(p);
  let [a, b] = [from, p];
  if (a[0] === b[0] && a[1] === b[1]) {
    from = null;
    changed();
    return;
  }
  if (isPortal(at(m, ...a)) && at(m, ...b) && isPortal(at(m, ...b))) {
    change(
      join(m, a, b, (e, x, y) => e.link(x, y)),
      'Join portals',
    );
    from = null;
    return;
  }
  if (at(m, ...b) === 'x') [a, b] = [b, a];
  if (at(m, ...a) !== 'x' || !canWire(at(m, ...b))) {
    say('These two do not go together. A button works gates and bombs; a portal leads to a portal.');
    return;
  }
  const on = !(m.j.switches?.[key(...a)]?.toggle ?? []).some((t) => t.pos?.x === b[0] && t.pos.y === b[1]);
  change(
    join(m, a, b, (e, x, y) => {
      for (const q of gateGroup(e.peek(), ...y)) e.wire(x, q, on);
    }),
    on ? 'Wire' : 'Take a wire away',
  );
  /* the button stays in hand: it often works several things */
  from = a;
}
/* two portals placed one after the other lead to each other */
function newPortal(p: P) {
  const m = map();
  if (!isPortal(at(m, ...p)) || exitOf(m, key(...p))) return;
  if (loose && isPortal(at(m, ...loose)) && !exitOf(m, key(...loose)) && key(...loose) !== key(...p)) {
    change(
      join(m, loose, p, (e, a, b) => e.link(a, b)),
      'Portals',
      true,
    );
    loose = null;
  } else loose = p;
}

/* ---------- the pointer on the map ---------- */
type Drag =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'stroke'; last: P; erase: boolean; empty: boolean; first: boolean; box: Rect | null }
  | { kind: 'shape'; from: P; erase: boolean }
  | { kind: 'area'; from: P }
  | { kind: 'move'; from: P; r: Rect; dx: number; dy: number };
let drag: Drag | null = null,
  space = false;
export const busy = () => !!drag || !!floating.now;
/* in the middle of a stroke */
export const drawing = () => !!drag && drag.kind !== 'pan';
export const holdSpace = (on: boolean) => {
  space = on;
  canvas.classList.toggle('grab', on);
};
const cell = (e: PointerEvent): P => {
  const [x, y] = toTiles(e);
  return [Math.floor(x), Math.floor(y)];
};
const inside = (r: Rect | null, [x, y]: P) => !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
const grown = (r: Rect | null, p: P): Rect => {
  if (!r) return { x: p[0], y: p[1], w: 1, h: 1 };
  const x = Math.min(r.x, p[0]),
    y = Math.min(r.y, p[1]);
  return { x, y, w: Math.max(r.x + r.w, p[0] + 1) - x, h: Math.max(r.y + r.h, p[1] + 1) - y };
};
const clip = (r: Rect): Rect | null => {
  const m = map(),
    x = Math.max(0, r.x),
    y = Math.max(0, r.y),
    w = Math.min(m.w, r.x + r.w) - x,
    h = Math.min(m.h, r.y + r.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
};

/* the map with room for what is drawn; the eraser and empty space never make it larger */
const roomTo = (cells: P[], erase: boolean) =>
  erase || state.piece === 'empty' ? { m: map(), z: null } : roomFor(cells);
function stroke(d: Extract<Drag, { kind: 'stroke' }>, to: P) {
  const p = BY_ID[state.piece],
    cells = lineOf(d.last, to).flatMap((c) => (d.erase || !p.thing ? brush(c) : [c])),
    room = roomTo(cells, d.erase),
    [dx, dy] = room.z ?? [0, 0],
    e = new Edit(room.m);
  for (const q of cells) {
    if (d.erase) wipe(e, q[0], q[1], d.empty);
    else put(e, q[0] + dx, q[1] + dy, p);
    if (e.get(q[0] + dx, q[1] + dy)) d.box = grown(d.box, q);
  }
  /* before the change: where the map grows, this moves with it (onMoved below) */
  d.last = to;
  if (changeIn(e.done(), room, d.erase ? 'Erase' : p.name, !d.first)) d.first = false;
}
onMoved.push((dx, dy) => {
  const go = ([x, y]: P): P => [x + dx, y + dy],
    rect = (r: Rect): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
  from &&= go(from);
  loose &&= go(loose);
  if (drag?.kind === 'stroke') {
    drag.last = go(drag.last);
    drag.box &&= rect(drag.box);
  } else if (drag && drag.kind !== 'pan') {
    drag.from = go(drag.from);
    if (drag.kind === 'move') drag.r = rect(drag.r);
  }
});
export function pickPiece(id: string) {
  state.piece = id;
  if (!['paint', 'line', 'box', 'outline', 'fill'].includes(state.tool)) state.tool = 'paint';
  from = null;
  floating.now = null;
  /* on a phone the list lies over the map */
  document.body.dataset.sheet = '';
  changed();
}
export function setTool(t: Tool) {
  state.tool = t;
  from = null;
  floating.now = null;
  changed();
}
export function eyedrop(p: P) {
  const m = map(),
    t = thingAt(m, ...p),
    q = pieceAt(m, ...p);
  pickPiece(t === 'red' ? 'spawnRed' : t === 'blue' ? 'spawnBlue' : t === 'mars' ? 'mars' : q?.hidden ? 'floor' : (q?.id ?? 'empty'));
}

function down(e: PointerEvent) {
  const p = cell(e),
    m = map(),
    on = !!at(m, ...p);
  if (e.button === 1 || space || e.ctrlKey || e.metaKey) {
    drag = { kind: 'pan', x: e.clientX, y: e.clientY };
    return;
  }
  if (floating.now) {
    if (e.button === 2) floating.now = null;
    else place(e.shiftKey);
    redraw();
    return;
  }
  const right = e.button === 2;
  if (!right && beforeTools.some((f) => f(p))) return;
  const { tool } = state;
  if (tool === 'pointer') {
    state.pane = 'picked';
    if (right) {
      if (on && !inside(state.picked, p)) set('picked', { x: p[0], y: p[1], w: 1, h: 1 });
      if (on) openTileMenu(p, e);
      return;
    }
    if (e.altKey && on) return eyedrop(p);
    if (e.shiftKey && on) {
      set('picked', grown(state.picked, p));
      return;
    }
    drag = inside(state.picked, p) ? { kind: 'move', from: p, r: state.picked!, dx: 0, dy: 0 } : { kind: 'area', from: p };
    if (drag.kind === 'area') set('picked', on ? { x: p[0], y: p[1], w: 1, h: 1 } : null);
    return;
  }
  if (e.altKey && tool !== 'erase' && !right) {
    if (on) eyedrop(p);
    return;
  }
  if (tool === 'pick') {
    if (on) eyedrop(p);
    return;
  }
  if (tool === 'wire') {
    if (right) from = null;
    else if (on) wire(p);
    redraw();
    return;
  }
  if (tool === 'fill') {
    if (!on) return;
    const edit = new Edit(m);
    for (const q of same(m, p))
      if (right) wipe(edit, ...q, false);
      else put(edit, ...q, BY_ID[state.piece]);
    change(edit.done(), 'Fill');
    return;
  }
  if (tool === 'line' || tool === 'box' || tool === 'outline' || (tool === 'erase' && e.shiftKey)) {
    drag = { kind: 'shape', from: p, erase: right || tool === 'erase' };
    redraw();
    return;
  }
  const piece = BY_ID[state.piece],
    erase = right || tool === 'erase';
  /* a click on the middle of a spawn circle of the same team takes it away */
  if (
    !erase &&
    piece.thing &&
    on &&
    ((piece.thing === 'spawnRed' && thingAt(m, ...p) === 'red') || (piece.thing === 'spawnBlue' && thingAt(m, ...p) === 'blue'))
  ) {
    const edit = new Edit(m);
    for (const c of copies(state.sym, m.w, m.h, ...p)) edit.dropSpawn(c.x, c.y);
    change(edit.done(), 'Take a spawn point away');
    return;
  }
  drag = { kind: 'stroke', last: p, erase, empty: e.altKey, first: true, box: null };
  stroke(drag, p);
}
function move(e: PointerEvent) {
  pointer.at = toTiles(e);
  const p = cell(e);
  if (drag?.kind === 'pan') {
    pan(e.clientX - drag.x, e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
  } else if (drag?.kind === 'stroke') {
    /* things stay one at a time */
    if (drag.erase || !BY_ID[state.piece].thing) for (const q of [...(e.getCoalescedEvents?.() ?? []), e]) stroke(drag, cell(q));
  } else if (drag?.kind === 'area') {
    const r = clip(rectOf(drag.from, p));
    if (r) set('picked', r);
  } else if (drag?.kind === 'move') {
    drag.dx = p[0] - drag.from[0];
    drag.dy = p[1] - drag.from[1];
  }
  redraw();
  changed();
}
function up(e: PointerEvent) {
  const d = drag;
  drag = null;
  if (!d) return;
  const p = cell(e);
  if (d.kind === 'shape') {
    const l = shape(d.erase ? 'box' : state.tool, d.from, p),
      room = roomTo(l, d.erase),
      [dx, dy] = room.z ?? [0, 0],
      edit = new Edit(room.m);
    for (const [x, y] of l)
      if (d.erase) wipe(edit, x, y, e.altKey);
      else put(edit, x + dx, y + dy, BY_ID[state.piece]);
    const drawn = changeIn(edit.done(), room, d.erase ? 'Erase' : BY_ID[state.piece].name);
    if (state.pickAfter && !d.erase && (drawn || !room.z))
      set('picked', clip(rectOf([d.from[0] + dx, d.from[1] + dy], [p[0] + dx, p[1] + dy])));
  }
  if (d.kind === 'stroke' && !d.erase) {
    if (BY_ID[state.piece].c && isPortal(BY_ID[state.piece].c)) newPortal(d.last);
    if (state.pickAfter && d.box) set('picked', clip(d.box));
  }
  if (d.kind === 'move' && (d.dx || d.dy)) moveArea(d.r, d.dx, d.dy);
  redraw();
  changed();
}
/* the picked area to another place; its wires and portals go with it */
export function moveArea(r: Rect, dx: number, dy: number) {
  const m = map(),
    all = copies(state.sym, m.w, m.h, r.x, r.y).map((c) => {
      const [x2, y2] = (() => {
        const q = copies(state.sym, m.w, m.h, r.x + r.w - 1, r.y + r.h - 1).find((k) => k.n === c.n);
        return q ? [q.x, q.y] : [c.x, c.y];
      })();
      return { r: rectOf([c.x, c.y], [x2, y2]), dx: c.m[0] * dx + c.m[1] * dy, dy: c.m[2] * dx + c.m[3] * dy };
    });
  /* a part that meets its own twin moves alone */
  const meets = all.some((a, i) =>
    all.some((b, k) => k > i && a.r.x < b.r.x + b.r.w && b.r.x < a.r.x + a.r.w && a.r.y < b.r.y + b.r.h && b.r.y < a.r.y + a.r.h),
  );
  const parts = meets ? all.slice(0, 1) : all,
    room = roomFor(parts.flatMap((q) => filled(cut(m, q.r), q.r.x + q.dx, q.r.y + q.dy))),
    [l, t] = room.z ?? [0, 0],
    e = new Edit(room.m);
  moveParts(
    e,
    parts.map((q) => ({ ...q, r: { ...q.r, x: q.r.x + l, y: q.r.y + t } })),
  );
  if (!changeIn(e.done(), room, 'Move') && room.z) return;
  set('picked', clip({ ...r, x: r.x + dx + l, y: r.y + dy + t }));
}

/* ---------- mouse, pen and fingers ---------- */
const fingers = new Map<number, [number, number]>();
let pinch = 0,
  middle: [number, number] = [0, 0],
  press = 0,
  /* a finger put down beside the map: it draws there only when no second finger follows */
  later: PointerEvent | null = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  closeMenu();
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(e.pointerId);
  pointer.at = toTiles(e);
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    clearTimeout(press);
    if (fingers.size === 2) {
      /* the second finger: what the first one began is dropped, and both move the map */
      const [a, b] = [...fingers.values()];
      drag = later = null;
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return;
    }
    const p = cell(e);
    press = window.setTimeout(() => {
      if (drag && at(map(), ...p) && state.tool === 'pointer') {
        drag = null;
        openTileMenu(p, e);
      }
    }, 550);
  }
  if (e.pointerType === 'touch' && !at(map(), ...cell(e))) later = e;
  else if (fingers.size < 2) down(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (fingers.has(e.pointerId)) {
    const was = fingers.get(e.pointerId)!;
    if (Math.hypot(e.clientX - was[0], e.clientY - was[1]) > 8) clearTimeout(press);
    if (fingers.size === 2) {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      const [a, b] = [...fingers.values()],
        far = Math.hypot(a[0] - b[0], a[1] - b[1]),
        mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        r = canvas.getBoundingClientRect();
      pan(mid[0] - middle[0], mid[1] - middle[1]);
      zoom(far / (pinch || far), mid[0] - r.left, mid[1] - r.top);
      pinch = far;
      middle = mid;
      return;
    }
  }
  if (later) {
    if (Math.hypot(e.clientX - later.clientX, e.clientY - later.clientY) <= 8) return;
    down(later);
    later = null;
  }
  move(e);
});
const lift = (e: PointerEvent) => {
  clearTimeout(press);
  const two = fingers.size > 1;
  fingers.delete(e.pointerId);
  if (later && !two) down(later);
  later = null;
  if (!two) up(e);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', (e) => {
  fingers.delete(e.pointerId);
  drag = later = null;
  redraw();
});
canvas.addEventListener('pointerleave', () => {
  pointer.at = null;
  redraw();
  changed();
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(),
      how = setting('scroll') ?? 'auto';
    /* a trackpad sends small steps, or steps to the side; a mouse wheel sends large ones */
    const pad = e.deltaMode === 0 && (Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) < 40);
    if (!e.ctrlKey && (how === 'move' || (how === 'auto' && pad))) pan(-e.deltaX, -e.deltaY);
    else zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : e.deltaMode ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
  },
  { passive: false },
);

/* ---------- what the tool would do, shown on the map ---------- */
overlay((g, m, s) => {
  const p = hover(),
    one = (q: Piece, x: number, y: number) => {
      g.save();
      g.translate(x, y);
      if (q.thing === 'mars') {
        g.translate(-0.5, -0.5);
        g.scale(2, 2);
      }
      drawPiece(g, q, x, y);
      g.restore();
    };
  const ring = (c: P[], color: string) => {
    g.strokeStyle = color;
    g.lineWidth = 1.6 / s;
    for (const [x, y] of c) g.strokeRect(x, y, 1, 1);
  };
  if (floating.now) return drawFloating(g, floating.now, under());
  if (from) {
    ring(gateGroup(m, ...from), '#ffd23f');
    const q = pointer.at;
    if (q) {
      g.strokeStyle = '#ffd23f';
      g.lineWidth = 2 / s;
      g.setLineDash([0.25, 0.18]);
      g.beginPath();
      g.moveTo(from[0] + 0.5, from[1] + 0.5);
      g.lineTo(...q);
      g.stroke();
      g.setLineDash([]);
    }
  }
  if (drag?.kind === 'move') {
    const r = drag.r;
    g.strokeStyle = '#ffd23f';
    g.lineWidth = 2 / s;
    g.setLineDash([5 / s, 4 / s]);
    g.strokeRect(r.x + drag.dx, r.y + drag.dy, r.w, r.h);
    g.setLineDash([]);
    g.globalAlpha = 0.6;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = pieceAt(m, x, y);
        if (q && q.c !== '.') one(q, x + drag.dx, y + drag.dy);
      }
    return;
  }
  const { tool } = state,
    piece = BY_ID[state.piece],
    /* past the edges too, where the map would grow */
    past = piece.id !== 'empty' && !(drag?.kind === 'shape' && drag.erase);
  if (drag?.kind === 'shape') {
    const here = under();
    if (!here) return;
    g.globalAlpha = 0.65;
    for (const q of shape(drag.erase ? 'box' : tool, drag.from, here))
      for (const c of copies(state.sym, m.w, m.h, ...q, past))
        if (past || at(m, c.x, c.y)) one(drag.erase ? BY_ID.floor : twin(piece.auto ? BY_ID.w7 : piece, c), c.x, c.y);
    return;
  }
  if (drag) return;
  if (tool === 'pointer') {
    if (p) ring([p], 'rgba(255,255,255,.35)');
    return;
  }
  const to = past && tool !== 'erase' && tool !== 'pick' && tool !== 'wire' && tool !== 'fill' ? under() : p;
  if (!to) return;
  if (tool === 'erase') {
    ring(brush(to), '#ff8c9b');
    return;
  }
  if (tool === 'pick' || tool === 'wire') {
    ring([to], '#ffd23f');
    return;
  }
  g.globalAlpha = 0.55;
  for (const q of tool === 'paint' && !piece.thing ? brush(to) : [to])
    for (const c of copies(state.sym, m.w, m.h, ...q, past))
      if (past || at(m, c.x, c.y)) {
        const shown = piece.auto ? BY_C[fitSlant((dx, dy) => isSolid(at(m, q[0] + dx, q[1] + dy)))] : piece;
        one(twin(shown, c), c.x, c.y);
      }
  g.globalAlpha = 1;
  ring([to], 'rgba(255,255,255,.6)');
});
function drawFloating(g: CanvasRenderingContext2D, f: Floating, p: P | null) {
  if (!p) return;
  const [ox, oy] = f.at(p);
  g.globalAlpha = 0.75;
  for (let y = 0; y < f.map.h; y++)
    for (let x = 0; x < f.map.w; x++) {
      const q = pieceAt(f.map, x, y);
      if (q) {
        g.save();
        g.translate(ox + x, oy + y);
        drawPiece(g, q, ox + x, oy + y);
        g.restore();
      }
    }
  g.globalAlpha = 1;
  g.strokeStyle = '#ffd23f';
  g.lineWidth = 2 / view.scale;
  g.strokeRect(ox, oy, f.map.w, f.map.h);
}
