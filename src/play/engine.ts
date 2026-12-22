/* The game that "Test", "Play here", "Roll", the boost test and the bots' games run on: public/game/game.wasm, the
   open game "Rolling flags in Rust" (https://github.com/OpenTagGames/rolling-flags-rs). Its functions take and give JSON.
   One Room here is one running game. */
import type { MapDoc } from '../map/map';

interface Wasm {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  input(length: number): number;
  output(): number;
  output_length(): number;
  room_new(seed: number, guess: boolean): number;
  room_free(room: number): void;
  room_step(room: number, me: number, keys: number, bots: boolean): void;
  room_state(room: number): void;
  room_load(room: number): void;
}
/* id, team, name, keys, alive, back at, flag, shield, power-ups, portal, pops, then x, y, speed x, speed y, angle, spin */
export type Ball = [
  number,
  number,
  string,
  number,
  boolean,
  number,
  number | null,
  number,
  number[],
  number,
  number,
  [number, number, number, number, number, number],
];
export interface State {
  tick: number;
  endsAt: number;
  phase: 'play' | 'overtime' | 'over';
  score: number[];
  seed: number;
  rests: [number, number][];
  gates: [number, number][];
  offers: number[];
  balls: Ball[];
}
export interface Event {
  kind: string;
  x: number;
  y: number;
  ball: number | null;
  team: number;
}
export interface Piece {
  kind: string;
  team: number;
  x: number;
  y: number;
  to: number | null;
}
export interface GameFile {
  name: string;
  width: number;
  height: number;
  tiles: string;
  json: unknown;
}
export const KEYS = { up: 1, down: 2, left: 4, right: 8 } as const;

let wasm: Wasm;
export async function load(address: string) {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error('The game did not load. Load the page again.');
  const module = await WebAssembly.compile(await answer.arrayBuffer());
  /* its C library asks for files and a clock; there are none here, and 8 is its number for "no such thing" */
  const imports: Record<string, Record<string, () => number>> = {};
  for (const i of WebAssembly.Module.imports(module)) (imports[i.module] ??= {})[i.name] = () => 8;
  wasm = (await WebAssembly.instantiate(module, imports)).exports as unknown as Wasm;
  wasm._initialize?.();
}
function write(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value)),
    at = wasm.input(bytes.length);
  new Uint8Array(wasm.memory.buffer).set(bytes, at);
}
function answer<T>(): T {
  const v = JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), wasm.output_length()))) as T & {
    error?: string;
  };
  if (v.error) throw new Error(v.error);
  return v;
}

/* The map as the game takes it. It knows neither potato flags (they are plain flags there) nor marsballs nor gravity. */
const GAME_TILE: Record<string, string> = { S: 'R', T: 'B', U: 'Y', ',': '.', '\u00b1': '=' };
export const forGame = (m: MapDoc): GameFile => ({
  name: String(m.j.info?.name || 'Untitled').slice(0, 60),
  width: m.w,
  height: m.h,
  tiles: m.t.replace(/[STU,\u00b1]/g, (c) => GAME_TILE[c]),
  json: m.j,
});
/* what is on this map and does not work in the test game, as one sentence; empty: all of it works */
export function notInGame(m: MapDoc): string {
  const l = [
    (m.j.marsballs?.length ?? 0) > 0 && 'marsballs',
    /[STU]/.test(m.t) && 'potato flags (they are plain flags there)',
    /grav/i.test(String(m.j.info?.gameMode ?? '')) && 'gravity',
    Object.values(m.j.switches ?? {}).some((s) => Number(s?.timer) > 0) && 'buttons that stay pressed',
  ].filter(Boolean) as string[];
  return l.length ? `The test game does not know ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0]}.` : '';
}

export class Room {
  private id: number;
  readonly pieces: Piece[];
  constructor(file: GameFile, seed = 7) {
    write(file);
    this.id = wasm.room_new(seed, false);
    this.pieces = answer<Piece[]>();
  }
  read(): [State, Event[]] {
    wasm.room_state(this.id);
    return answer();
  }
  put(state: State) {
    write(state);
    wasm.room_load(this.id);
  }
  /* one tick, a 60th of a second; me: the ball these keys are for, -1: none */
  step(me = -1, keys = 0, bots = false) {
    wasm.room_step(this.id, me, keys, bots);
  }
  free() {
    wasm.room_free(this.id);
  }
}
export const newBall = (id: number, team: number, name: string, x: number, y: number, vx = 0, vy = 0): Ball => [
  id,
  team,
  name,
  0,
  true,
  0,
  null,
  0,
  [0, 0, 0],
  0,
  0,
  [x, y, vx, vy, 0, 0],
];
/* a ball that the game itself puts at one of its team's starting places */
export const waitingBall = (id: number, team: number, name: string): Ball => [
  id,
  team,
  name,
  0,
  false,
  1,
  null,
  0,
  [0, 0, 0],
  0,
  0,
  [0, 0, 0, 0, 0, 0],
];
