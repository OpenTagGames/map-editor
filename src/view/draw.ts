/* The map as this editor draws it: flat, its own shapes. The tiles are kept in one picture and only the changed ones
   are drawn again, so a big map stays quick on a slow computer. */
import { BY_C, isSlant, isSolid, type Piece } from '../map/pieces';
import { at, gateAt, marsOf, spawnsOf, type MapDoc } from '../map/map';

export const RED = '#ff5d73',
  BLUE = '#4aa8ff',
  YEL = '#ffd23f',
  GREEN = '#3ddc84';
const FLOOR = '#262d40',
  FLOOR2 = '#2a3247',
  WALL = '#56648b',
  WALL_EDGE = '#8695c0',
  EMPTY2 = '#0c0e18';
export const EMPTY = '#090b13';
type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

const circle = (g: G, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
};
const HALF: Record<string, [number, number][]> = {
  '7': [
    [0, 0],
    [1, 0],
    [0, 1],
  ],
  '9': [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  '1': [
    [0, 0],
    [1, 1],
    [0, 1],
  ],
  '3': [
    [1, 0],
    [1, 1],
    [0, 1],
  ],
};
const poly = (g: G, p: [number, number][]) => {
  g.beginPath();
  p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
};

export function flag(g: G, color: string, potato = false) {
  g.strokeStyle = '#f2f4ff';
  g.lineWidth = 0.09;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0.28, 0.12);
  g.lineTo(0.28, 0.9);
  g.stroke();
  g.fillStyle = color;
  g.strokeStyle = 'rgba(8,10,20,.65)';
  g.lineWidth = 0.05;
  poly(g, [
    [0.33, 0.13],
    [0.86, 0.2],
    [0.72, 0.36],
    [0.86, 0.54],
    [0.33, 0.58],
  ]);
  g.fill();
  g.stroke();
  if (potato) {
    g.fillStyle = '#6b4a2b';
    g.beginPath();
    g.ellipse(0.53, 0.36, 0.13, 0.1, 0.4, 0, TAU);
    g.fill();
  }
}
function spike(g: G) {
  g.fillStyle = '#c3c9de';
  g.strokeStyle = '#171b2b';
  g.lineWidth = 0.06;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16,
      r = i % 2 ? 0.2 : 0.44;
    g.lineTo(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#7a829f';
  circle(g, 0.5, 0.5, 0.12);
  g.fill();
}
function boost(g: G, color: string) {
  g.fillStyle = 'rgba(8,10,20,.5)';
  circle(g, 0.5, 0.5, 0.42);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 0.07;
  circle(g, 0.5, 0.5, 0.4);
  g.stroke();
  g.lineWidth = 0.11;
  g.lineJoin = g.lineCap = 'round';
  for (const y of [0.42, 0.62]) {
    g.beginPath();
    g.moveTo(0.31, y + 0.06);
    g.lineTo(0.5, y - 0.14);
    g.lineTo(0.69, y + 0.06);
    g.stroke();
  }
}
function portal(g: G, color: string) {
  g.fillStyle = '#0a0c16';
  circle(g, 0.5, 0.5, 0.42);
  g.fill();
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineWidth = 0.09;
  circle(g, 0.5, 0.5, 0.38);
  g.stroke();
  g.lineWidth = 0.06;
  g.beginPath();
  g.arc(0.5, 0.5, 0.23, 0.4, 3.6);
  g.stroke();
  g.beginPath();
  g.arc(0.5, 0.5, 0.11, 3.6, 7);
  g.stroke();
}
function bomb(g: G) {
  g.fillStyle = '#12141f';
  g.strokeStyle = '#ff9a3c';
  g.lineWidth = 0.07;
  circle(g, 0.48, 0.55, 0.32);
  g.fill();
  g.stroke();
  g.strokeStyle = '#ffce8a';
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0.68, 0.3);
  g.quadraticCurveTo(0.76, 0.16, 0.88, 0.2);
  g.stroke();
}
const GATE_C = { off: '#8b93ad', on: GREEN, red: RED, blue: BLUE };
function gate(g: G, s: keyof typeof GATE_C) {
  g.fillStyle = GATE_C[s];
  g.globalAlpha = s === 'off' ? 0.14 : 0.42;
  g.fillRect(0, 0, 1, 1);
  g.globalAlpha = 1;
  g.strokeStyle = GATE_C[s];
  g.lineWidth = 0.08;
  g.lineCap = 'butt';
  g.setLineDash(s === 'off' ? [0.14, 0.1] : []);
  g.beginPath();
  for (const x of [0.2, 0.5, 0.8]) {
    g.moveTo(x, 0.06);
    g.lineTo(x, 0.94);
  }
  g.stroke();
  g.setLineDash([]);
}
function stripes(g: G, color: string) {
  g.fillStyle = color;
  g.globalAlpha = 0.3;
  g.fillRect(0, 0, 1, 1);
  g.globalAlpha = 0.55;
  for (const [x, y] of [
    [0, 0],
    [0.5, 0],
    [0.25, 0.25],
    [0.75, 0.25],
    [0, 0.5],
    [0.5, 0.5],
    [0.25, 0.75],
    [0.75, 0.75],
  ])
    g.fillRect(x, y, 0.25, 0.25);
  g.globalAlpha = 1;
}

/* a piece in a 1 by 1 square: on the map, in the list and under the pointer */
export function drawPiece(g: G, p: Piece, x = 0, y = 0) {
  const c = p.c;
  if (p.thing === 'mars') {
    g.fillStyle = '#d9682f';
    circle(g, 0.5, 0.5, 0.46);
    g.fill();
    g.fillStyle = 'rgba(80,20,10,.4)';
    circle(g, 0.36, 0.38, 0.11);
    g.fill();
    circle(g, 0.65, 0.62, 0.14);
    g.fill();
    return;
  }
  if (p.thing) {
    const k = p.thing === 'spawnRed' ? RED : BLUE;
    g.strokeStyle = k;
    g.lineWidth = 0.08;
    g.setLineDash([0.16, 0.12]);
    circle(g, 0.5, 0.5, 0.42);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = k;
    circle(g, 0.5, 0.5, 0.17);
    g.fill();
    return;
  }
  if (c === ' ') {
    g.fillStyle = (x + y) % 2 ? EMPTY : EMPTY2;
    g.fillRect(0, 0, 1, 1);
    return;
  }
  if (c === '#') {
    g.fillStyle = WALL;
    g.fillRect(0, 0, 1, 1);
    return;
  }
  g.fillStyle = (x + y) % 2 ? FLOOR : FLOOR2;
  g.fillRect(0, 0, 1, 1);
  if (p.auto) {
    /* two small ones, so it reads as "any side" */
    g.fillStyle = WALL;
    poly(g, [
      [0.1, 0.1],
      [0.62, 0.1],
      [0.1, 0.62],
    ]);
    g.fill();
    poly(g, [
      [0.9, 0.9],
      [0.38, 0.9],
      [0.9, 0.38],
    ]);
    g.fill();
    return;
  }
  if (isSlant(c)) {
    g.fillStyle = WALL;
    poly(g, HALF[c]);
    g.fill();
    return;
  }
  switch (c) {
    case 'R':
      flag(g, RED);
      break;
    case 'B':
      flag(g, BLUE);
      break;
    case 'Y':
      flag(g, YEL);
      break;
    case 'S':
      flag(g, RED, true);
      break;
    case 'T':
      flag(g, BLUE, true);
      break;
    case 'U':
      flag(g, YEL, true);
      break;
    case '[':
      stripes(g, RED);
      break;
    case ']':
      stripes(g, BLUE);
      break;
    case '(':
      g.fillStyle = 'rgba(255,93,115,.34)';
      g.fillRect(0, 0, 1, 1);
      break;
    case ')':
      g.fillStyle = 'rgba(74,168,255,.34)';
      g.fillRect(0, 0, 1, 1);
      break;
    case '±':
      g.fillStyle = 'rgba(255,210,63,.32)';
      g.fillRect(0, 0, 1, 1);
      break;
    case 'r':
    case 'b':
      g.strokeStyle = c === 'r' ? RED : BLUE;
      g.lineWidth = 0.09;
      g.strokeRect(0.16, 0.16, 0.68, 0.68);
      g.fillStyle = g.strokeStyle;
      circle(g, 0.5, 0.5, 0.14);
      g.fill();
      break;
    case 'o':
      boost(g, YEL);
      break;
    case 'm':
      boost(g, RED);
      break;
    case 'n':
      boost(g, BLUE);
      break;
    case 'p':
      portal(g, '#b98bff');
      break;
    case 'u':
      portal(g, RED);
      break;
    case 'v':
      portal(g, BLUE);
      break;
    case '%':
      g.fillStyle = 'rgba(8,10,20,.45)';
      circle(g, 0.5, 0.5, 0.4);
      g.fill();
      g.strokeStyle = GREEN;
      g.lineWidth = 0.09;
      circle(g, 0.5, 0.5, 0.36);
      g.stroke();
      g.fillStyle = GREEN;
      poly(g, [
        [0.56, 0.24],
        [0.34, 0.55],
        [0.49, 0.55],
        [0.44, 0.77],
        [0.67, 0.44],
        [0.52, 0.44],
      ]);
      g.fill();
      break;
    case '*':
      spike(g);
      break;
    case '@':
      bomb(g);
      break;
    case 'G': {
      for (const [r, k] of [
        [0.46, '#262b45'],
        [0.33, '#1a1e33'],
        [0.2, '#05060c'],
      ] as const) {
        g.fillStyle = k;
        circle(g, 0.5, 0.5, r);
        g.fill();
      }
      g.strokeStyle = '#7d6bd6';
      g.lineWidth = 0.05;
      circle(g, 0.5, 0.5, 0.42);
      g.stroke();
      break;
    }
    case 'x':
      g.fillStyle = '#d9a06b';
      g.strokeStyle = '#2a1c10';
      g.lineWidth = 0.07;
      circle(g, 0.5, 0.5, 0.24);
      g.fill();
      g.stroke();
      break;
    case 'g':
      gate(g, p.gate ?? 'off');
      break;
  }
}

/* what each tile looks like, as one string to compare: a gate by its state */
const GATE_LOOK = { off: 'g', on: '\u0001', red: '\u0002', blue: '\u0003' } as const;
function looks(d: MapDoc): string {
  if (!d.j.fields || !d.t.includes('g')) return d.t;
  const out = [...d.t];
  for (let i = 0; i < out.length; i++) if (out[i] === 'g') out[i] = GATE_LOOK[gateAt(d, i % d.w, (i / d.w) | 0)];
  return out.join('');
}
const pieceOfLook = (d: MapDoc, x: number, y: number): Piece => {
  const c = at(d, x, y),
    p = BY_C[c];
  return c === 'g' ? { ...p, gate: gateAt(d, x, y) } : (p ?? BY_C['#']);
};

function tile(g: G, d: MapDoc, x: number, y: number, S: number) {
  const c = at(d, x, y);
  g.setTransform(S, 0, 0, S, x * S, y * S);
  g.save();
  g.beginPath();
  g.rect(0, 0, 1, 1);
  g.clip();
  /* a slanted wall's open half is what lies beside it */
  if (isSlant(c)) {
    const [ox, oy] = { '7': [1, 1], '9': [-1, 1], '1': [1, -1], '3': [-1, -1] }[c]!;
    const open =
      [at(d, x + ox, y), at(d, x, y + oy)].every((q) => q === '' || q === ' ' || isSolid(q) || isSlant(q)) &&
      [at(d, x + ox, y), at(d, x, y + oy)].some((q) => q === '' || q === ' ');
    g.fillStyle = open ? ((x + y) % 2 ? EMPTY : EMPTY2) : (x + y) % 2 ? FLOOR : FLOOR2;
    g.fillRect(0, 0, 1, 1);
    g.fillStyle = WALL;
    poly(g, HALF[c]);
    g.fill();
    g.strokeStyle = WALL_EDGE;
    g.lineWidth = 0.1;
    g.beginPath();
    if (c === '7' || c === '3') {
      g.moveTo(1, 0);
      g.lineTo(0, 1);
    } else {
      g.moveTo(0, 0);
      g.lineTo(1, 1);
    }
    g.stroke();
  } else drawPiece(g, pieceOfLook(d, x, y), x, y);
  /* a wall's edge where it meets the open */
  if (c === '#') {
    g.fillStyle = WALL_EDGE;
    const open = (X: number, Y: number) => {
      const q = at(d, X, Y);
      return q !== '' && !isSolid(q) && !isSlant(q);
    };
    const e = 0.09;
    if (open(x, y - 1)) g.fillRect(0, 0, 1, e);
    if (open(x, y + 1)) g.fillRect(0, 1 - e, 1, e);
    if (open(x - 1, y)) g.fillRect(0, 0, e, 1);
    if (open(x + 1, y)) g.fillRect(1 - e, 0, e, 1);
  }
  g.restore();
}

/* the tiles as a picture at S pixels a tile, drawn again only where they changed */
export class Tiles {
  readonly el = document.createElement('canvas');
  private g = this.el.getContext('2d')!;
  private seen = '';
  private S = 0;
  private w = 0;
  private h = 0;
  draw(d: MapDoc, S: number) {
    const now = looks(d);
    if (S !== this.S || d.w !== this.w || d.h !== this.h) {
      this.S = S;
      this.w = d.w;
      this.h = d.h;
      this.el.width = d.w * S;
      this.el.height = d.h * S;
      this.seen = '';
    }
    if (now === this.seen) return this.el;
    const old = this.seen,
      dirty = new Set<number>();
    for (let i = 0; i < now.length; i++) {
      if (old && old[i] === now[i]) continue;
      if (!old) {
        dirty.add(i);
        continue;
      }
      const x = i % d.w,
        y = (i / d.w) | 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        if (x + dx >= 0 && y + dy >= 0 && x + dx < d.w && y + dy < d.h) dirty.add((y + dy) * d.w + x + dx);
    }
    for (const i of dirty) tile(this.g, d, i % d.w, (i / d.w) | 0, S);
    this.seen = now;
    return this.el;
  }
}

/* what lies on the tiles: spawn points and marsballs (g is in tiles) */
export function drawThings(g: G, d: MapDoc) {
  for (const team of ['red', 'blue'] as const)
    for (const s of spawnsOf(d, team)) {
      const k = team === 'red' ? RED : BLUE;
      g.strokeStyle = k;
      g.fillStyle = k;
      g.lineWidth = 0.07;
      g.globalAlpha = 0.1;
      circle(g, s.x + 0.5, s.y + 0.5, (s.radius || 0) + 0.5);
      g.fill();
      g.globalAlpha = 0.85;
      g.setLineDash([0.3, 0.2]);
      g.stroke();
      g.setLineDash([]);
      circle(g, s.x + 0.5, s.y + 0.5, 0.2);
      g.fill();
      g.globalAlpha = 1;
    }
  for (const m of marsOf(d)) {
    g.save();
    g.translate(m.x - 0.5, m.y - 0.5);
    g.scale(2, 2);
    drawPiece(g, { thing: 'mars', c: '' } as Piece);
    g.restore();
  }
}

/* the whole map as a picture to show around */
export async function mapPicture(d: MapDoc): Promise<Blob> {
  const S = Math.max(4, Math.min(24, Math.floor(3000 / Math.max(d.w, d.h))));
  const t = new Tiles().draw(d, S),
    g = t.getContext('2d')!;
  g.setTransform(S, 0, 0, S, 0, 0);
  drawThings(g, d);
  return new Promise((ok, no) => t.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'));
}
