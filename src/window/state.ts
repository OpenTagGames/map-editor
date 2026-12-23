/* What the editor holds: the open maps with their steps of undo, the tool, and what is picked. Everything else in
   window/ reads it from here and changes it through the functions here. */
import { blank, type MapDoc, type Rect } from '../map/map';
import { sized, trimBy } from '../map/auto-size';
import type { Size } from '../map/slots';
import type { Sym } from '../map/symmetry';
import * as store from '../files/store';
import { say, wrong } from './dom';

export type Tool = 'pointer' | 'paint' | 'line' | 'box' | 'outline' | 'fill' | 'pick' | 'wire' | 'erase';
export type Kind = 'walls' | 'pieces' | 'flags' | 'wires';
interface Step {
  map: MapDoc;
  name: string;
  at: number;
  /* how many tiles right and down everything moves on the way to this map, when its size is another */
  by?: [number, number];
}
export interface View {
  scale: number;
  x: number;
  y: number;
}
export interface Tab {
  id: string;
  map: MapDoc;
  undo: Step[];
  redo: Step[];
  view: View | null;
  /* a map of somebody else is kept from its first change on */ kept: boolean;
  /* changed since it was opened: only then is empty space round it cut off */ touched?: boolean;
}

export const state = {
  tabs: [] as Tab[],
  at: 0,
  tool: 'paint' as Tool,
  piece: 'wall',
  size: 1,
  sym: 'none' as Sym,
  /* paint only on empty floor; pick what was painted */
  keep: false,
  pickAfter: false,
  picked: null as Rect | null,
  /* what the outliner hides or locks on the map */
  hidden: new Set<Kind>(),
  locked: new Set<Kind>(),
  grid: true,
  smallMap: true,
  left: true,
  right: true,
  pane: 'picked' as 'picked' | 'map' | 'stamps' | 'checks' | 'history',
};

/* ---------- who wants to know ---------- */
type Listener = (what: { map: boolean; tab: boolean }) => void;
const listeners: Listener[] = [];
let due = 0,
  dueMap = false,
  dueTab = false;
export const onChange = (f: Listener) => {
  listeners.push(f);
};
/* tells every part of the window once, before the next picture */
export function changed(what: 'map' | 'tab' | 'view' = 'view') {
  dueMap ||= what !== 'view';
  dueTab ||= what === 'tab';
  due ||= requestAnimationFrame(() => {
    const w = { map: dueMap, tab: dueTab };
    due = 0;
    dueMap = dueTab = false;
    for (const f of listeners) f(w);
  });
}

/* ---------- the open map ---------- */
export const tab = () => state.tabs[state.at];
export const map = () => tab().map;
export const name = () => store.nameOf(map());

/* drawing together takes over undo and hears of every change (share/together.ts) */
export const shared = {
  undo: null as null | ((back: boolean) => void),
  can: null as null | ((back: boolean) => boolean),
  /* makes the shared map larger; false: not now */
  grow: null as null | ((z: Size) => boolean),
};
/* told when everything on the map moved by dx, dy tiles because rows or columns came or went at the left or the top:
   the view goes along, so the picture stays still, and so does whatever remembers a place on the map */
export const onMoved: ((dx: number, dy: number) => void)[] = [];
export function movedBy(dx: number, dy: number) {
  if (!dx && !dy) return;
  const r = state.picked;
  if (r) state.picked = r.x + dx < 0 || r.y + dy < 0 ? null : { ...r, x: r.x + dx, y: r.y + dy };
  for (const f of onMoved) f(dx, dy);
}
/* One change you can undo. same: goes on with the step before it (a slider, a stroke). */
/* by: rows and columns the map got or lost in it */
export function change(next: MapDoc, what: string, same = false, by: Size | null = null) {
  const t = tab();
  if (next === t.map) return;
  if (!same || !t.undo.length) {
    t.undo.push({ map: t.map, name: what, at: Date.now() });
    if (t.undo.length > 300) t.undo.shift();
  }
  t.redo = [];
  t.touched = true;
  if (by) {
    const s = t.undo[t.undo.length - 1],
      [x, y] = s.by ?? [0, 0];
    s.by = [x - by[0], y - by[1]];
  }
  put(t, next);
  if (by) movedBy(by[0], by[1]);
}
/* a change that is not a step of yours: somebody else's, or a stroke that still goes on */
export function show(next: MapDoc, t = tab()) {
  if (next !== t.map) put(t, next);
}
function put(t: Tab, next: MapDoc) {
  t.map = next;
  t.kept = true;
  if (state.picked && (state.picked.x + state.picked.w > next.w || state.picked.y + state.picked.h > next.h)) state.picked = null;
  saveSoon(t);
  changed('map');
}
export function undo(back = true) {
  if (shared.undo) return shared.undo(back);
  const t = tab(),
    from = back ? t.undo : t.redo,
    to = back ? t.redo : t.undo,
    s = from.pop();
  if (!s) return;
  to.push({ map: t.map, name: s.name, at: Date.now(), ...(s.by && { by: [-s.by[0], -s.by[1]] }) });
  if (s.by) state.picked = null;
  put(t, s.map);
  if (s.by) movedBy(...s.by);
}
export const can = (back: boolean) => shared.can?.(back) ?? (back ? tab().undo : tab().redo).length > 0;
/* back to the map before the step with this number */
export function backTo(i: number) {
  for (let n = tab().undo.length - i; n > 0; n--) undo();
}

/* ---------- the size: by itself (map/auto-size.ts) ---------- */
/* maps whose size somebody set by hand: they still grow, but nothing is cut off */
const heldMaps = (): string[] => {
  try {
    const l = JSON.parse(store.setting('sizeHeld') ?? '[]') as unknown;
    return Array.isArray(l) ? l.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
};
export const sizeHeld = () => heldMaps().includes(tab().id);
export function holdSize(on: boolean) {
  const rest = heldMaps().filter((k) => k !== tab().id);
  store.setting('sizeHeld', JSON.stringify((on ? [...rest, tab().id] : rest).slice(-300)));
  changed();
}
const cutAway = (keep: [number, number] | null = null): Size | null =>
  tab().touched && !sizeHeld() ? trimBy(map(), state.sym, keep) : null;
/* the empty outside goes, before a test, a game or a save; part of the last step of undo. Not while others draw on this
   map: they may be about to use that space. keep: a tile that stays. Says how far everything moved. */
export function trimNow(keep: [number, number] | null = null): [number, number] {
  const z = shared.undo || tab().redo.length ? null : cutAway(keep);
  if (!z) return [0, 0];
  change(sized(map(), z), 'Size', true, z);
  return [z[0], z[1]];
}
/* the map as it goes out to files, links and the test */
export const outgoing = (): MapDoc => {
  trimNow();
  return sized(map(), cutAway());
};

/* ---------- saving: by itself, a moment after each change ---------- */
const waiting = new Map<Tab, number>();
let since = '';
export const savedText = () => since;
function saveSoon(t: Tab) {
  if (waiting.has(t)) return;
  waiting.set(
    t,
    window.setTimeout(() => saveNow(t), 400),
  );
}
export function saveNow(t = tab()) {
  clearTimeout(waiting.get(t));
  waiting.delete(t);
  if (!t.kept) return;
  try {
    store.save(t.id, t.map);
    store.keepVersion(t.id, t.map);
    since = 'Saved in this browser';
  } catch (e) {
    since = 'Not saved';
    wrong(e);
  }
  changed();
}
addEventListener('pagehide', () => {
  for (const t of [...waiting.keys()]) saveNow(t);
});

/* ---------- tabs ---------- */
function noteTabs() {
  store.setTabs({ open: state.tabs.map((t) => t.id), at: tab()?.id ?? '' });
}
export function openTab(m: MapDoc, o: { id?: string; kept?: boolean } = {}) {
  const there = o.id ? state.tabs.findIndex((t) => t.id === o.id) : -1;
  if (there >= 0) return goTab(there);
  const t: Tab = { id: o.id ?? store.newId(), map: m, undo: [], redo: [], view: null, kept: o.kept ?? true };
  state.tabs.push(t);
  if (t.kept && !o.id) saveSoon(t);
  goTab(state.tabs.length - 1);
}
export function goTab(i: number) {
  state.at = Math.max(0, Math.min(i, state.tabs.length - 1));
  state.picked = null;
  noteTabs();
  changed('tab');
}
export function closeTab(i: number, quiet = false) {
  const t = state.tabs[i];
  if (waiting.has(t)) saveNow(t);
  state.tabs.splice(i, 1);
  if (!state.tabs.length) {
    openTab(blank(36, 22), { kept: false });
    return;
  }
  goTab(state.at > i || state.at >= state.tabs.length ? state.at - 1 : state.at);
  if (!quiet && t.kept)
    say(`"${store.nameOf(t.map)}" is closed. It is in My maps.`, {
      act: {
        name: 'Open it again',
        go: () => {
          const m = store.load(t.id);
          if (m) openTab(m.map, { id: m.id });
        },
      },
    });
}
export function startTabs() {
  const was = store.tabs(),
    l = (was?.open ?? []).map((id) => store.load(id)).filter((m) => !!m);
  if (!l.length) {
    const last = was ? null : store.list()[0];
    openTab(last?.map ?? blank(36, 22), last ? { id: last.id } : { kept: false });
    return;
  }
  state.tabs = l.map((m) => ({ id: m.id, map: m.map, undo: [], redo: [], view: null, kept: true }));
  goTab(l.findIndex((m) => m.id === was!.at));
}
/* the same map open in another tab or window of the browser: this one follows what is saved there */
addEventListener('storage', (e) => {
  const t = state.tabs.find((q) => e.key === `map.${q.id}`),
    m = t && !waiting.has(t) && store.load(t.id);
  if (t && m && !shared.undo) show2(t, m.map);
});
function show2(t: Tab, m: MapDoc) {
  if (JSON.stringify(m) === JSON.stringify(t.map)) return;
  t.map = m;
  changed('map');
}

/* ---------- settings that are kept ---------- */
const SETTINGS = ['grid', 'smallMap', 'left', 'right', 'keep', 'pickAfter'] as const;
export function set<K extends keyof typeof state>(key: K, value: (typeof state)[K]) {
  state[key] = value;
  if ((SETTINGS as readonly string[]).includes(key)) store.setting(key, value ? '1' : '0');
  changed();
}
for (const k of SETTINGS) {
  const v = store.setting(k);
  if (v !== null) state[k] = v === '1';
}
