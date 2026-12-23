/* The map on the screen: zoom and place, the picture itself, and what lies over it (grid, wires, picked area, the
   piece under the pointer). The tools are in tools.ts; other parts add a layer with overlay(). */
import { at, exitOf, spawnsOf, targetsOf, unkey, marsOf, type MapDoc, type P } from '../map/map';
import { isPortal } from '../map/pieces';
import { drawThings, EMPTY, Tiles } from '../view/draw';
import { map, onChange, onMoved, state, tab, changed, type Kind } from './state';
import { h } from './dom';

export type G = CanvasRenderingContext2D;
export const canvas = h('canvas', { id: 'map', tabIndex: 0, 'aria-label': 'The map. Pick a piece and drag to draw.' });
export const stage = h('div', { id: 'stage' }, canvas);
const g = canvas.getContext('2d')!,
  tiles = new Tiles();
let width = 0,
  height = 0,
  dots = 1;
export const view = { scale: 20, x: 0, y: 0 };
/* where the pointer is, in tiles; null: not over the canvas */
export const pointer = { at: null as [number, number] | null };
export const hover = (): P | null => {
  const p = pointer.at,
    m = map();
  return p && p[0] >= 0 && p[1] >= 0 && p[0] < m.w && p[1] < m.h ? [Math.floor(p[0]), Math.floor(p[1])] : null;
};
/* the tile under the pointer, also past the edges */
export const under = (): P | null => pointer.at && [Math.floor(pointer.at[0]), Math.floor(pointer.at[1])];
export const size = () => ({ w: width, h: height });
export const toTiles = (e: { clientX: number; clientY: number }): [number, number] => {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left - view.x) / view.scale, (e.clientY - r.top - view.y) / view.scale];
};
export const toScreen = (x: number, y: number): [number, number] => {
  const r = canvas.getBoundingClientRect();
  return [r.left + view.x + x * view.scale, r.top + view.y + y * view.scale];
};

/* ---------- zoom and place ---------- */
const MIN = 2,
  MAX = 80;
export const percent = () => Math.round((view.scale / 40) * 100);
export function zoom(by: number, cx = width / 2, cy = height / 2) {
  const s = Math.max(MIN, Math.min(MAX, view.scale * by)),
    k = s / view.scale;
  view.x = cx - (cx - view.x) * k;
  view.y = cy - (cy - view.y) * k;
  view.scale = s;
  moved();
}
export function fit(area = { x: 0, y: 0, w: map().w, h: map().h }) {
  const room = Math.min(40, width / 10, height / 10);
  view.scale = Math.max(MIN, Math.min(48, (width - room * 2) / area.w, (height - room * 2) / area.h));
  view.x = (width - area.w * view.scale) / 2 - area.x * view.scale;
  view.y = (height - area.h * view.scale) / 2 - area.y * view.scale;
  moved();
}
export function pan(dx: number, dy: number) {
  view.x += dx;
  view.y += dy;
  moved();
}
export function center(x: number, y: number) {
  view.x = width / 2 - (x + 0.5) * view.scale;
  view.y = height / 2 - (y + 0.5) * view.scale;
  moved();
}
/* a part of the map always stays in the window */
function moved() {
  const m = map(),
    k = 60;
  view.x = Math.max(k - m.w * view.scale, Math.min(width - k, view.x));
  view.y = Math.max(k - m.h * view.scale, Math.min(height - k, view.y));
  tab().view = { ...view };
  redraw();
  changed();
}
new ResizeObserver(() => {
  const w = stage.clientWidth,
    hh = stage.clientHeight,
    first = !width;
  if (!w || !hh || (w === width && hh === height && dots === devicePixelRatio)) return;
  view.x += (w - width) / 2;
  view.y += (hh - height) / 2;
  width = w;
  height = hh;
  dots = devicePixelRatio || 1;
  canvas.width = Math.round(w * dots);
  canvas.height = Math.round(hh * dots);
  if (first) fit();
  else paint();
}).observe(stage);

onMoved.push((dx, dy) => {
  if (pointer.at) pointer.at = [pointer.at[0] + dx, pointer.at[1] + dy];
  flashing = flashing.map(([x, y]): P => [x + dx, y + dy]);
  pan(-dx * view.scale, -dy * view.scale);
});

/* other parts can take a press before the tools do (the boost test) */
export const beforeTools: ((p: P) => boolean)[] = [];

/* ---------- layers ---------- */
type Layer = (g: G, m: MapDoc, scale: number) => void;
const over: Layer[] = [];
/* f draws in tiles; scale: pixels for one tile */
export const overlay = (f: Layer) => {
  over.push(f);
};
let due = 0;
export const redraw = () => {
  due ||= requestAnimationFrame(() => {
    due = 0;
    paint();
  });
};

/* places that blink for a moment, to show where something is */
let flashing: P[] = [],
  flashTo = 0;
export function flash(cells: P[]) {
  flashing = cells;
  flashTo = performance.now() + 1600;
  const x = cells.map((c) => c[0]),
    y = cells.map((c) => c[1]),
    [l, t] = [Math.min(...x), Math.min(...y)],
    [r, b] = [Math.max(...x) + 1, Math.max(...y) + 1];
  const out =
    l * view.scale + view.x < 0 || t * view.scale + view.y < 0 || r * view.scale + view.x > width || b * view.scale + view.y > height;
  if (cells.length && out) center((l + r - 1) / 2, (t + b - 1) / 2);
  redraw();
}

/* what a tile belongs to in the outliner, by its character */
export const kindOf = (c: string): Kind | null =>
  c === '.' || c === ' ' || c === ',' ? null : '#7913'.includes(c) ? 'walls' : 'RBYSTU[]rb()\u00b1'.includes(c) ? 'flags' : 'pieces';
let shownFor: MapDoc | null = null,
  shownAs = '',
  shownMap: MapDoc | null = null;
/* the map without what is hidden */
function visible(m: MapDoc): MapDoc {
  if (!state.hidden.size) return m;
  const key = [...state.hidden].join();
  if (shownFor === m && shownAs === key) return shownMap!;
  shownFor = m;
  shownAs = key;
  const t = [...m.t]
    .map((c) => {
      const k = kindOf(c);
      return k && state.hidden.has(k) ? '.' : c;
    })
    .join('');
  const j = state.hidden.has('flags') ? { ...m.j, spawnPoints: {} } : m.j;
  return (shownMap = { ...m, t, j: state.hidden.has('pieces') ? { ...j, marsballs: [] } : j });
}

function wires(m: MapDoc) {
  const line = (a: P, b: P, color: string, dash: number[], arrow = false) => {
    const [x1, y1, x2, y2] = [a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5];
    g.strokeStyle = color;
    g.lineWidth = Math.max(0.05, 1.3 / view.scale);
    g.setLineDash(dash);
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    g.setLineDash([]);
    if (!arrow) return;
    const t = Math.atan2(y2 - y1, x2 - x1);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - Math.cos(t - 0.45) * 0.45, y2 - Math.sin(t - 0.45) * 0.45);
    g.lineTo(x2 - Math.cos(t + 0.45) * 0.45, y2 - Math.sin(t + 0.45) * 0.45);
    g.fill();
  };
  g.globalAlpha = 0.75;
  for (const k of Object.keys(m.j.switches ?? {}))
    if (at(m, ...unkey(k)) === 'x') for (const t of targetsOf(m, k)) line(unkey(k), t, '#e2c069', [0.25, 0.18]);
  for (const k of Object.keys(m.j.portals ?? {})) {
    const a = unkey(k),
      b = exitOf(m, k);
    if (!b || !isPortal(at(m, ...a))) continue;
    const back = exitOf(m, `${b[0]},${b[1]}`),
      both = !!back && back[0] === a[0] && back[1] === a[1];
    if (!both || a[1] * m.w + a[0] < b[1] * m.w + b[0]) line(a, b, '#b98bff', [0.12, 0.2], !both);
  }
  g.globalAlpha = 1;
}

function paint() {
  if (!width || !state.tabs.length) return;
  const m = map(),
    seen = visible(m),
    s = view.scale,
    px = Math.max(4, Math.min(64, Math.ceil(s * dots)));
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = EMPTY;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(dots, 0, 0, dots, view.x * dots, view.y * dots);
  /* very big maps get a smaller picture, for browsers refuse huge ones */
  const pic = tiles.draw(seen, Math.min(px, Math.floor(4000 / Math.max(m.w, m.h)) || 4));
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'medium';
  g.drawImage(pic, 0, 0, m.w * s, m.h * s);
  if (state.grid && s >= 9) {
    g.strokeStyle = 'rgba(255,255,255,.055)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= m.w; x++) {
      g.moveTo(x * s, 0);
      g.lineTo(x * s, m.h * s);
    }
    for (let y = 0; y <= m.h; y++) {
      g.moveTo(0, y * s);
      g.lineTo(m.w * s, y * s);
    }
    g.stroke();
  }
  g.strokeStyle = 'rgba(201,210,239,.35)';
  g.lineWidth = 1;
  g.strokeRect(-0.5, -0.5, m.w * s + 1, m.h * s + 1);
  g.scale(s, s);
  drawThings(g, seen);
  if (!state.hidden.has('wires')) wires(seen);
  for (const f of over) {
    g.save();
    f(g, m, s);
    g.restore();
  }
  if (state.picked) {
    const r = state.picked;
    g.fillStyle = 'rgba(74,168,255,.13)';
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = '#7cc0ff';
    g.lineWidth = 1.6 / s;
    g.setLineDash([5 / s, 4 / s]);
    g.strokeRect(r.x, r.y, r.w, r.h);
    g.setLineDash([]);
  }
  const left = flashTo - performance.now();
  if (left > 0) {
    g.globalAlpha = 0.35 + 0.35 * Math.sin(left / 90);
    g.fillStyle = '#ffd23f';
    for (const [x, y] of flashing) g.fillRect(x - 0.1, y - 0.1, 1.2, 1.2);
    g.globalAlpha = 1;
    redraw();
  }
}
export const flashingNow = () => flashTo > performance.now();
export const thingAt = (m: MapDoc, x: number, y: number) =>
  (['red', 'blue'] as const).find((t) => spawnsOf(m, t).some((q) => q.x === x && q.y === y)) ??
  (marsOf(m).some((q) => q.x === x && q.y === y) ? 'mars' : null);

onChange((what) => {
  if (what.tab) {
    const v = tab().view;
    if (v) Object.assign(view, v);
    else if (width) fit();
  }
  redraw();
});
