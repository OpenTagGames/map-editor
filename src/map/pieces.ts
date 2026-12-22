/* The pieces a map is made of. Each has one character (used inside the editor) and one exact color (used in the PNG file).
   To add a piece: a line in PIECES below, its picture in view/draw.ts, and its place in the lists of window/palette.ts.
   See "Add a piece" in the README. */
export type Gate = 'off' | 'on' | 'red' | 'blue';
export interface Piece {
  id: string;
  c: string;
  name: string;
  tip: string;
  group: string;
  rgb: readonly [number, number, number];
  gate?: Gate;
  /* in the file format, not offered as a brush */
  hidden?: true;
  /* picks its side from the walls beside it */
  auto?: true;
  /* not a tile: kept in the JSON */
  thing?: 'spawnRed' | 'spawnBlue' | 'mars';
}
const P = (
  id: string,
  c: string,
  group: string,
  name: string,
  tip: string,
  rgb: [number, number, number],
  more: Partial<Piece> = {},
): Piece => ({ id, c, group, name, tip, rgb, ...more });
export const GROUPS = ['Floor and walls', 'Flags and bases', 'Moving', 'Dangers', 'Buttons and gates', 'Team floor'] as const;
export const PIECES: Piece[] = [
  P('floor', '.', GROUPS[0], 'Floor', 'Plain floor to roll on.', [212, 212, 212]),
  P('wall', '#', GROUPS[0], 'Wall', 'Stops a ball. Balls bounce off it a little.', [120, 120, 120]),
  P(
    'slant',
    '7',
    GROUPS[0],
    'Slanted wall',
    'A wall cut at 45 degrees. It turns itself to fit the walls beside it. R picks the side yourself.',
    [64, 128, 80],
    { auto: true },
  ),
  P('w7', '7', GROUPS[0], 'Corner, top left', 'A wall cut at 45 degrees, solid in this corner. Press R to turn it.', [64, 128, 80]),
  P('w9', '9', GROUPS[0], 'Corner, top right', 'A wall cut at 45 degrees, solid in this corner. Press R to turn it.', [64, 80, 128]),
  P('w3', '3', GROUPS[0], 'Corner, bottom right', 'A wall cut at 45 degrees, solid in this corner. Press R to turn it.', [128, 64, 112]),
  P('w1', '1', GROUPS[0], 'Corner, bottom left', 'A wall cut at 45 degrees, solid in this corner. Press R to turn it.', [128, 112, 64]),
  P('empty', ' ', GROUPS[0], 'Empty space', 'Outside the map. A ball can roll on it, so close the map with walls.', [0, 0, 0]),
  P('floorWhite', ',', GROUPS[0], 'Floor (white)', 'Floor, as some map tools write it.', [255, 255, 255], { hidden: true }),

  P('flagRed', 'R', GROUPS[1], 'Red flag', 'Blue takes it. Red scores here.', [255, 0, 0]),
  P('flagBlue', 'B', GROUPS[1], 'Blue flag', 'Red takes it. Blue scores here.', [0, 0, 255]),
  P('flagYellow', 'Y', GROUPS[1], 'Neutral flag', 'Both teams go for it and carry it to their own end zone.', [128, 128, 0]),
  P(
    'potatoRed',
    'S',
    GROUPS[1],
    'Red potato flag',
    'A red flag that pops who holds it too long. The test game plays it as a normal flag.',
    [255, 128, 128],
  ),
  P(
    'potatoBlue',
    'T',
    GROUPS[1],
    'Blue potato flag',
    'A blue flag that pops who holds it too long. The test game plays it as a normal flag.',
    [128, 128, 255],
  ),
  P(
    'potatoYellow',
    'U',
    GROUPS[1],
    'Neutral potato flag',
    'A neutral flag that pops who holds it too long. The test game plays it as a normal flag.',
    [101, 101, 0],
  ),
  P('endRed', '[', GROUPS[1], 'Red end zone', 'Red carries the neutral flag here.', [185, 0, 0]),
  P('endBlue', ']', GROUPS[1], 'Blue end zone', 'Blue carries the neutral flag here.', [25, 0, 148]),
  P('spawnRed', '', GROUPS[1], 'Red spawn point', 'Red balls start and come back anywhere clear inside its circle.', [0, 0, 0], {
    thing: 'spawnRed',
  }),
  P('spawnBlue', '', GROUPS[1], 'Blue spawn point', 'Blue balls start and come back anywhere clear inside its circle.', [0, 0, 0], {
    thing: 'spawnBlue',
  }),
  P('tileRed', 'r', GROUPS[1], 'Red spawn tile', 'The older way: red balls start on this tile.', [155, 0, 0]),
  P('tileBlue', 'b', GROUPS[1], 'Blue spawn tile', 'The older way: blue balls start on this tile.', [0, 0, 155]),

  P('boost', 'o', GROUPS[2], 'Boost', 'Throws a ball on the way it was rolling. Back after 10 seconds.', [255, 255, 0]),
  P('boostRed', 'm', GROUPS[2], 'Red boost', 'Only red balls can use it.', [255, 115, 115]),
  P('boostBlue', 'n', GROUPS[2], 'Blue boost', 'Only blue balls can use it.', [115, 115, 255]),
  P('portal', 'p', GROUPS[2], 'Portal', 'Two portals placed one after the other lead to each other.', [202, 192, 0]),
  P('portalRed', 'u', GROUPS[2], 'Red portal', 'Only red balls can use it.', [204, 51, 0]),
  P('portalBlue', 'v', GROUPS[2], 'Blue portal', 'Only blue balls can use it.', [0, 102, 204]),
  P('power', '%', GROUPS[2], 'Power-up', 'Gives a random power-up. Back after a minute.', [0, 255, 0]),
  P('mars', '', GROUPS[2], 'Marsball', 'A big heavy ball that anyone can push.', [0, 0, 0], { thing: 'mars' }),

  P('spike', '*', GROUPS[3], 'Spike', 'Pops a ball that touches it.', [55, 55, 55]),
  P('bomb', '@', GROUPS[3], 'Bomb', 'Throws every ball near it away. Back after 30 seconds.', [255, 128, 0]),
  P('well', 'G', GROUPS[3], 'Gravity well', 'Pulls balls in.', [32, 32, 32]),

  P('button', 'x', GROUPS[4], 'Button', 'Held down by a ball, it changes the gates and sets off the bombs wired to it.', [185, 122, 87]),
  P('gateOff', 'g', GROUPS[4], 'Gate, open', 'Open until its button is held. Then it takes the color of who holds it.', [0, 117, 0], {
    gate: 'off',
  }),
  P('gateOn', 'g', GROUPS[4], 'Gate, green', 'Pops everyone until its button is held.', [0, 117, 0], { gate: 'on' }),
  P('gateRed', 'g', GROUPS[4], 'Gate, red', 'Lets red through and pops blue.', [0, 117, 0], { gate: 'red' }),
  P('gateBlue', 'g', GROUPS[4], 'Gate, blue', 'Lets blue through and pops red.', [0, 117, 0], { gate: 'blue' }),

  P('teamRed', '(', GROUPS[5], 'Red team tile', 'Red balls without a flag roll faster on it.', [220, 186, 186]),
  P('teamBlue', ')', GROUPS[5], 'Blue team tile', 'Blue balls without a flag roll faster on it.', [187, 184, 221]),
  P('teamYellow', '±', GROUPS[5], 'Yellow team tile', 'Every ball without a flag rolls faster on it.', [220, 220, 186]),
];
export const BY_ID: Record<string, Piece> = Object.fromEntries(PIECES.map((p) => [p.id, p]));
/* by tile character (a gate: any of the four, its state is in the JSON) */
export const BY_C: Record<string, Piece> = {};
for (const p of PIECES) if (p.c && !p.auto) BY_C[p.c] ??= p;
export const GATES: Record<Gate, Piece> = { off: BY_ID.gateOff, on: BY_ID.gateOn, red: BY_ID.gateRed, blue: BY_ID.gateBlue };

export const isPortal = (c: string) => c === 'p' || c === 'u' || c === 'v';
/* what a button can work */
export const canWire = (c: string) => c === 'g' || c === '@';
/* solid all over; a slanted wall is solid by half */
export const isSolid = (c: string) => c === '#';
/* the slanted wall that fits a place: its two solid sides against walls, its open sides free. `is` says whether the tile
   that way is wall; the one asked for wins a tie */
export function fitSlant(is: (dx: number, dy: number) => boolean, first = '7'): string {
  let best = first,
    top = -9;
  for (const c of [first, '7', '9', '3', '1']) {
    const [x, y] = CORNER[c],
      n = (is(x, 0) ? 1 : 0) + (is(0, y) ? 1 : 0) - (is(-x, 0) ? 1 : 0) - (is(0, -y) ? 1 : 0);
    if (n > top) {
      top = n;
      best = c;
    }
  }
  return best;
}
export const isSlant = (c: string) => c === '7' || c === '9' || c === '1' || c === '3';

/* ---------- turning: a tile under a turn or a mirror, given as the 2 by 2 matrix [a b c d]: x' = ax + by, y' = cx + dy ---------- */
export type Mat = readonly [number, number, number, number];
const CORNER: Record<string, [number, number]> = { '7': [-1, -1], '9': [1, -1], '1': [-1, 1], '3': [1, 1] };
export function turnTile(c: string, m: Mat): string {
  const k = CORNER[c];
  if (k) {
    const x = m[0] * k[0] + m[1] * k[1],
      y = m[2] * k[0] + m[3] * k[1];
    return y < 0 ? (x < 0 ? '7' : '9') : x < 0 ? '1' : '3';
  }
  return c;
}
const SWAP: Record<string, string> = {};
for (const p of ['RB', 'rb', 'mn', '()', '[]', 'uv', 'ST']) {
  SWAP[p[0]] = p[1];
  SWAP[p[1]] = p[0];
}
export const swapTile = (c: string) => SWAP[c] ?? c;
export const swapGate = (g: Gate): Gate => (g === 'red' ? 'blue' : g === 'blue' ? 'red' : g);
