/* Everything the menus, buttons and keys can do, each once. menus.ts and keys.ts only point here. */
import { blank, type MapDoc } from '../map/map';
import { SYMS } from '../map/symmetry';
import * as store from '../files/store';
import { togglePlay, toggleRoll } from '../play/ball';
import { fit, view, zoom } from './canvas';
import { askText, say } from './dom';
import { change, closeTab, map, name, openTab, saveNow, set, state, tab, trimNow } from './state';

export function rename(to: string) {
  const m = map(),
    was = String(m.j.info?.name ?? '');
  if (to && to !== was) change({ ...m, j: { ...m.j, info: { ...m.j.info, name: to } } }, 'Rename');
}
export async function askName() {
  const n = await askText('Rename map', 'Save the name', name());
  if (n) rename(n);
}
export function duplicateMap() {
  const m = map(),
    n = store.freeName(name());
  openTab({ ...m, j: { ...m.j, info: { ...m.j.info, name: n } } });
  say(`"${n}" is open in a new tab.`);
}
export function save() {
  trimNow();
  tab().kept = true;
  saveNow();
  say('Saved in this browser. Save it to files to keep it for good.');
}
export function deleteMap() {
  const t = tab(),
    n = name(),
    i = state.at;
  saveNow(t);
  store.remove(t.id);
  t.kept = false;
  closeTab(i, true);
  say(`"${n}" is deleted.`, {
    act: {
      name: 'Undo',
      go: () => {
        store.restore(t.id);
        const m = store.load(t.id);
        if (m) openTab(m.map, { id: m.id });
      },
    },
  });
}
export function clearMap() {
  const m = map(),
    b = blank(m.w, m.h);
  change({ ...b, j: { ...b.j, info: m.j.info } }, 'Clear the map');
  say('The map is empty. Undo brings it back.');
}
export function newWindow() {
  saveNow();
  window.open(`${location.pathname}#o=${tab().id}`, '_blank', 'noopener');
}
export function nextSymmetry() {
  const i = SYMS.findIndex((s) => s.id === state.sym);
  const s = SYMS[(i + 1) % SYMS.length];
  set('sym', s.id);
  say(`${s.name}. ${s.tip}`);
}
export const zoom100 = () => zoom(40 / view.scale);
export { fit, togglePlay, toggleRoll };
/* a setting on the page itself, for the styles: density and size of the text */
export function look(kind: 'density' | 'text', value: string) {
  store.setting(kind, value);
  document.documentElement.dataset[kind] = value;
  dispatchEvent(new Event('resize'));
}
for (const k of ['density', 'text']) {
  const v = store.setting(k);
  if (v) document.documentElement.dataset[k] = v;
}

/* ---------- your own starting maps ---------- */
export interface Start {
  name: string;
  about: string;
  map(): MapDoc;
}
export const templates = (): { name: string; map: MapDoc }[] => {
  try {
    return JSON.parse(store.setting('templates') ?? '[]') as { name: string; map: MapDoc }[];
  } catch {
    return [];
  }
};
export const setTemplates = (l: { name: string; map: MapDoc }[]) => store.setting('templates', JSON.stringify(l));
export async function saveTemplate() {
  const n = await askText('Save as template', 'Save', name(), 'A template is a starting map of your own. You find it under New map.');
  if (!n) return;
  setTemplates([...templates(), { name: n, map: map() }]);
  say('The template is saved.');
}
