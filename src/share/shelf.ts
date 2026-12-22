/* "My maps on other devices": the drafts of this browser kept the same as those behind a private link. The newer one
   of a map stands; one that was changed on two devices is kept twice. */
import { checked } from '../files/pair';
import { diff, nothing } from '../map/slots';
import * as store from '../files/store';
import type { MapDoc } from '../map/map';

export const key = () => store.setting('shelf') || null;
export const setKey = (k: string | null) => {
  store.setting('shelf', k ?? '');
  store.setting('shelfAt', '{}');
};
export const address = () => `${location.origin}${location.pathname}#k=${key()}`;
const had = (): Record<string, number> => {
  try {
    return JSON.parse(store.setting('shelfAt') || '{}') as Record<string, number>;
  } catch {
    return {};
  }
};
const note = (id: string, at: number) => store.setting('shelfAt', JSON.stringify({ ...had(), [id]: at }));
async function ask(method: string, id?: string, body?: unknown): Promise<Record<string, unknown>> {
  let r: Response;
  try {
    r = await fetch(`/shelf${method === 'POST' ? '' : `/${key()}${id ? `?m=${id}` : ''}`}`, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    });
  } catch {
    throw new Error('There is no connection. Your maps are kept in this browser.');
  }
  const v = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (v?.tomorrow) throw new Error('Your other devices can be reached again tomorrow; until then your maps are kept in this browser.');
  if (!r.ok || !v)
    throw new Error(String(v?.error ?? 'Your other devices can not be reached right now. Your maps are kept in this browser.'));
  return v;
}
export async function make() {
  const v = await ask('POST');
  setKey(String(v.shelf));
}
let busy: Promise<string[]> | null = null;
/* both ways; gives the drafts that changed here */
export const sync = (): Promise<string[]> =>
  (busy ??= go().finally(() => {
    busy = null;
  }));
/* asked for by hand: one that is under way may have missed the newest stroke, so another follows it */
export const syncAll = async () => [...(busy ? await busy.catch(() => []) : []), ...(await sync())];
async function go(): Promise<string[]> {
  if (!key()) return [];
  const there = (await ask('GET')).maps as Record<string, { at: number; gone?: 1 }>,
    mine = new Map(store.list().map((d) => [d.id, d])),
    was = had(),
    changed: string[] = [];
  for (const [id, r] of Object.entries(there)) {
    const d = mine.get(id),
      last = was[id] ?? 0;
    if (r.gone) {
      if (d && d.at <= Math.max(last, r.at)) {
        store.remove(id);
        changed.push(id);
      }
      note(id, r.at);
      mine.delete(id);
      continue;
    }
    if (r.at === last && (d || store.deleted().some((q) => q.id === id))) continue;
    if (d && d.at === r.at) {
      note(id, r.at);
      continue;
    }
    if (d && r.at === last) continue;
    const v = (await ask('GET', id)) as unknown as { at: number; doc: MapDoc },
      doc = checked(v.doc),
      name = String(doc.j.info?.name ?? '') || 'Untitled';
    if (d && d.at !== last) {
      /* changed on both: the other one comes in beside this one, this one goes out */
      const n = `${name} (other device)`;
      if (doc.w !== d.map.w || doc.h !== d.map.h || !nothing(diff(doc, d.map))) {
        const c = store.newId();
        store.save(c, { ...doc, j: { ...doc.j, info: { ...doc.j.info, name: n } } });
        changed.push(c);
      }
      continue;
    }
    store.save(id, doc, v.at);
    note(id, v.at);
    mine.delete(id);
    changed.push(id);
  }
  const now = had();
  for (const d of store.list())
    if (d.at !== now[d.id]) {
      const v = await ask('PUT', d.id, { at: d.at, doc: d.map });
      note(d.id, Number(v.at));
      if (v.at !== d.at) store.save(d.id, d.map, Number(v.at));
    }
  const left = new Set(store.list().map((d) => d.id));
  for (const d of store.deleted())
    if (there[d.id] && !there[d.id].gone && !left.has(d.id)) {
      const at = Date.now();
      await ask('PUT', d.id, { at, gone: true });
      note(d.id, at);
    }
  return changed;
}
