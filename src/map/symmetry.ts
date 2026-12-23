/* Symmetry while you draw: the other places a tile goes, and how it is turned there. The other half's red is blue. */
import type { Mat } from './pieces';
export type Sym = 'none' | 'lr' | 'tb' | 'four' | 'half' | 'quarter' | 'down' | 'up';
export const SYMS: { id: Sym; name: string; tip: string }[] = [
  { id: 'none', name: 'No symmetry', tip: 'Draws only where you point.' },
  { id: 'half', name: 'Half turn', tip: 'The map turned upside down is the same map with the teams changed.' },
  { id: 'lr', name: 'Left and right', tip: 'The right half mirrors the left.' },
  { id: 'tb', name: 'Top and bottom', tip: 'The bottom half mirrors the top.' },
  { id: 'four', name: 'All four corners', tip: 'Mirrors left to right and top to bottom.' },
  { id: 'quarter', name: 'Quarter turns', tip: 'Four copies, each a quarter turn on. Best on a square map.' },
  { id: 'down', name: 'Diagonal \\', tip: 'Mirrors across the line from the top left. Best on a square map.' },
  { id: 'up', name: 'Diagonal /', tip: 'Mirrors across the line from the bottom left. Best on a square map.' },
];
/* each copy: its turn, and whether the teams change there */
const I: Mat = [1, 0, 0, 1],
  FX: Mat = [-1, 0, 0, 1],
  FY: Mat = [1, 0, 0, -1],
  R2: Mat = [-1, 0, 0, -1];
const COPIES: Record<Sym, [Mat, boolean][]> = {
  none: [],
  lr: [[FX, true]],
  tb: [[FY, true]],
  half: [[R2, true]],
  four: [
    [FX, true],
    [FY, false],
    [R2, true],
  ],
  quarter: [
    [[0, -1, 1, 0], false],
    [R2, true],
    [[0, 1, -1, 0], true],
  ],
  down: [[[0, 1, 1, 0], true]],
  up: [[[0, -1, -1, 0], true]],
};
export interface Copy {
  x: number;
  y: number;
  m: Mat;
  swap: boolean;
  n: number;
}
/* the tile itself first, then its copies; a tile on the line is its own copy and is left once. past: also the copies
   past the edges, for a map that grows */
export function copies(sym: Sym, w: number, h: number, x: number, y: number, past = false): Copy[] {
  const out: Copy[] = [{ x, y, m: I, swap: false, n: 0 }];
  /* twice the way from the middle, so it stays a whole number */
  const cx = 2 * x - (w - 1),
    cy = 2 * y - (h - 1);
  COPIES[sym].forEach(([m, swap], i) => {
    const X = (m[0] * cx + m[1] * cy + w - 1) / 2,
      Y = (m[2] * cx + m[3] * cy + h - 1) / 2;
    const qx = Math.floor(X),
      qy = Math.floor(Y);
    if ((!past && (qx < 0 || qy < 0 || qx >= w || qy >= h)) || out.some((c) => c.x === qx && c.y === qy)) return;
    out.push({ x: qx, y: qy, m, swap, n: i + 1 });
  });
  return out;
}
