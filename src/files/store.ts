/* What this browser keeps (localStorage), and nothing anywhere else:
     map.<id>        one of your maps: { at, map }; at is the time of the last change
     map.gone.<id>   a deleted map, the last 20 are kept
     map.tabs        the open tabs
     ce.v.<id>       earlier versions of a map: one for each ten minutes of drawing, the last eight
     ce.p.<name>     settings
     ce.rooms        which of your maps are shared, and your place in their rooms */
import { checked } from './pair';
import type { MapDoc } from '../map/map';

export interface Kept {
  id: string;
  name: string;
  at: number;
  map: MapDoc;
}
const MAP = 'map.',
  GONE = 'map.gone.',
  TABS = 'map.tabs';
const FULL = 'This browser has no room left for your maps. Save them to files and delete some.';

export const newId = () => 'm' + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
export const nameOf = (m: MapDoc) => String(m.j.info?.name ?? '').trim() || 'Untitled';
const keys = () => {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
};
function read(key: string, id: string): Kept | null {
  try {
    const v = JSON.parse(localStorage.getItem(key)!) as { at: number; map: MapDoc } | null,
      map = v && checked(v.map);
    return map && { id, name: nameOf(map), at: Number(v.at) || 0, map };
  } catch {
    return null;
  }
}
export function save(id: string, map: MapDoc, at = Date.now()) {
  try {
    localStorage.setItem(MAP + id, JSON.stringify({ at, map }));
  } catch {
    throw new Error(FULL);
  }
}
export const versions = (id: string): { at: number; map: MapDoc }[] => {
  try {
    return (JSON.parse(localStorage.getItem('ce.v.' + id) ?? '[]') as { at: number; map: MapDoc }[]).map((v) => ({
      at: Number(v.at),
      map: checked(v.map),
    }));
  } catch {
    return [];
  }
};
/* when the last one was kept, so that not every save has to read them all */
const lastKept = new Map<string, number>();
export function keepVersion(id: string, map: MapDoc) {
  if (Date.now() - (lastKept.get(id) ?? 0) < 600000) return;
  const l = versions(id),
    last = l.length ? l[l.length - 1].at : 0;
  lastKept.set(id, last || Date.now());
  if (Date.now() - last < 600000) return;
  lastKept.set(id, Date.now());
  try {
    localStorage.setItem('ce.v.' + id, JSON.stringify([...l, { at: Date.now(), map }].slice(-8)));
  } catch {
    /* no room: the map itself is what counts */
  }
}
export const load = (id: string) => read(MAP + id, id);
const all = (prefix: string, but?: string) =>
  keys()
    .filter((k) => k.startsWith(prefix) && k !== TABS && !(but && k.startsWith(but)))
    .map((k) => read(k, k.slice(prefix.length)))
    .filter((k) => !!k)
    .sort((a, b) => b.at - a.at);
export const list = (): Kept[] => all(MAP, GONE);
export const deleted = (): Kept[] => all(GONE);
export function remove(id: string) {
  const m = load(id);
  if (!m) return;
  try {
    localStorage.setItem(GONE + id, JSON.stringify({ at: Date.now(), map: m.map }));
    for (const old of deleted().slice(20)) for (const k of [GONE, 'ce.v.']) localStorage.removeItem(k + old.id);
  } catch {
    throw new Error('This browser has no room left to keep a deleted map. Save your maps to a file first, then delete again.');
  }
  localStorage.removeItem(MAP + id);
}
export function restore(id: string) {
  const m = read(GONE + id, id);
  if (!m) return;
  save(id, m.map);
  localStorage.removeItem(GONE + id);
}
/* a name no other map here has: the same name gets a number */
export function freeName(name: string, taken = new Set(list().map((m) => m.name.toLowerCase()))) {
  if (!taken.has(name.toLowerCase())) return name;
  const stem = name.replace(/ \d+$/, '');
  for (let i = 2; ; i++) if (!taken.has(`${stem} ${i}`.toLowerCase())) return `${stem} ${i}`;
}

export function setting(name: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem('ce.p.' + name, value);
    return localStorage.getItem('ce.p.' + name);
  } catch {
    return null;
  }
}
export interface Tabs {
  open: string[];
  at: string;
}
export const tabs = (): Tabs | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(TABS) ?? localStorage.getItem(TABS) ?? 'null') as Tabs | null;
    return v && Array.isArray(v.open) ? v : null;
  } catch {
    return null;
  }
};
export const setTabs = (t: Tabs) => {
  try {
    for (const s of [sessionStorage, localStorage]) s.setItem(TABS, JSON.stringify(t));
  } catch {
    /* the browser keeps nothing */
  }
};

export type Rooms = Record<string, { r: string; c?: string }>;
export const rooms = (): Rooms => {
  try {
    return (JSON.parse(localStorage.getItem('ce.rooms') ?? '{}') as Rooms) ?? {};
  } catch {
    return {};
  }
};
export function setRoom(id: string, v: { r: string; c?: string } | null) {
  const l = rooms();
  if (v) l[id] = v;
  else delete l[id];
  try {
    localStorage.setItem('ce.rooms', JSON.stringify(l));
  } catch {
    /* the browser keeps nothing */
  }
}
