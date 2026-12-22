/* The windows: a new map, my maps, saving to files, the history and the list of keys. */
import { based, blank, type MapDoc } from '../map/map';
import { check } from '../check/checks';
import { fromPair, jsonText, readPng, toPicture, withNames, writePng } from '../files/pair';
import { added, copyLink, pickFiles, saveAll } from '../files/open';
import { zipStore } from '../files/zip';
import * as store from '../files/store';
import { devices } from '../share/devices';
import { fileName, said, savePair, sendOut } from '../share/community';
import { isShared, leave } from '../share/together';
import { mapPicture, Tiles } from '../view/draw';
import { setTemplates, templates } from './actions';
import { btn, closeWindow, copyText, fill, give, h, openWindow, wrong } from './dom';
import { closeTab, map, name, openTab, saveNow, set, state, tab } from './state';

function thumb(m: MapDoc) {
  const c = h('canvas', { width: 420, height: 224 }),
    s = Math.min(420 / m.w, 224 / m.h),
    t = new Tiles().draw(m, Math.max(2, Math.ceil(s)));
  c.getContext('2d')!.drawImage(t, (420 - m.w * s) / 2, (224 - m.h * s) / 2, m.w * s, m.h * s);
  return c;
}
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/* ---------- a new map ---------- */
/* starting maps: the six maps of the test game (public/game/maps), free to change and use */
interface Example {
  file: string;
  name: string;
  maker: string;
  kind: string;
}
export function newMap() {
  const w = h('input', { type: 'number', value: '36', min: '5', max: '200', 'aria-label': 'Width' }),
    hh = h('input', { type: 'number', value: '22', min: '5', max: '200', 'aria-label': 'Height' });
  const side = (f: HTMLInputElement) => Math.max(5, Math.min(200, Math.round(Number(f.value)) || 5));
  const start = (m: MapDoc) => {
    closeWindow();
    openTab({ ...m, j: { ...m.j, info: { ...m.j.info, name: store.freeName(String(m.j.info?.name ?? 'Untitled')) } } });
  };
  const own = h('div', { className: 'cards' }),
    ready = h('div', { className: 'cards' });
  const card = (text: string, m: MapDoc, more: Node | null = null) =>
    h(
      'div',
      { className: 'card' },
      h('button', { type: 'button', className: 'picture', 'aria-label': `Start with ${text}`, onclick: () => start(m) }, thumb(m)),
      h('b', {}, text),
      more,
    );
  const draw = () =>
    fill(
      own,
      ...templates().map((t, i) =>
        card(
          t.name,
          t.map,
          btn('Delete', () => {
            setTemplates(templates().filter((_, k) => k !== i));
            draw();
          }),
        ),
      ),
    );
  draw();
  openWindow(
    'New map',
    h(
      'div',
      { className: 'row' },
      h('label', {}, 'Width ', w),
      h('label', {}, 'Height ', hh),
      btn(
        'Start with an empty map',
        () => {
          const s = store.setting('author') ?? '';
          start(blank(side(w), side(hh), 'Untitled', s));
        },
        { className: 'main' },
      ),
    ),
    templates().length > 0 && h('h3', {}, 'Your templates'),
    own,
    h('h3', {}, 'Start with one of these'),
    ready,
  );
  void (async () => {
    const list = (await (await fetch('./game/maps/list.json')).json()) as Example[];
    for (const e of list) {
      const [png, json] = await Promise.all([
        fetch(`./game/maps/${e.file}.png`).then((r) => r.arrayBuffer()),
        fetch(`./game/maps/${e.file}.json`).then((r) => r.json()),
      ]);
      const m = fromPair(await readPng(new Uint8Array(png)), json, e.name).map;
      ready.append(card(e.name, { ...m, j: { ...m.j, info: { ...m.j.info, name: e.name, author: store.setting('author') ?? '' } } }));
    }
  })().catch(wrong);
}

/* ---------- my maps ---------- */
export function myMaps(note?: Node) {
  for (const t of state.tabs) saveNow(t);
  const rename = (m: store.Kept, row: HTMLElement) => {
    const f = h('input', { value: m.name, maxLength: 60, 'aria-label': 'New name' });
    const go = () => {
      const n = f.value.trim(),
        t = state.tabs.find((q) => q.id === m.id);
      if (n && n !== m.name) {
        const next = { ...m.map, j: { ...m.map.j, info: { ...m.map.j.info, name: n } } };
        store.save(m.id, next, m.at);
        if (t) {
          t.map = next;
          set('sym', state.sym);
        }
      }
      myMaps();
    };
    f.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      /* or the same press would work the button that gets the focus */
      e.preventDefault();
      go();
    });
    fill(row, f, btn('Save the name', go, { className: 'main' }));
    f.focus();
    f.select();
  };
  const card = (m: store.Kept, gone: boolean) => {
    const row = h('div', { className: 'row' }),
      at = state.tabs.findIndex((t) => t.id === m.id),
      go = () => {
        closeWindow();
        openTab(m.map, { id: m.id });
      };
    if (gone)
      row.append(
        btn('Bring it back', () => {
          store.restore(m.id);
          myMaps();
        }),
      );
    else
      row.append(
        btn('Open', go, { className: 'main' }),
        btn('Rename', () => rename(m, row)),
        btn('Copy', () => {
          const n = store.freeName(m.name);
          store.save(store.newId(), { ...m.map, j: { ...m.map.j, info: { ...m.map.j.info, name: n } } });
          myMaps();
        }),
        btn('Delete', () => {
          try {
            if (tab().id === m.id && isShared()) leave(false);
            store.remove(m.id);
            if (at >= 0) {
              state.tabs[at].kept = false;
              closeTab(at, true);
            }
            myMaps(
              h(
                'p',
                { className: 'note', role: 'status' },
                `"${m.name}" is deleted. `,
                btn('Undo', () => {
                  store.restore(m.id);
                  myMaps();
                }),
              ),
            );
          } catch (e) {
            wrong(e);
          }
        }),
      );
    return h(
      'div',
      { className: 'card', 'data-name': m.name },
      gone
        ? thumb(m.map)
        : h('button', { type: 'button', className: 'picture', 'aria-label': `Open ${m.name}`, onclick: go }, thumb(m.map)),
      h('b', {}, m.name),
      h(
        'span',
        { className: 'soft small' },
        `${m.map.w} by ${m.map.h}, ${gone ? 'deleted' : 'changed'} ${ago(m.at)}${at >= 0 && !gone ? ', open now' : ''}`,
      ),
      row,
    );
  };
  const l = store.list(),
    gone = store.deleted();
  openWindow(
    'My maps',
    h(
      'div',
      { className: 'row' },
      btn('Save all my maps to a file', () => void saveAll(), { className: 'main' }),
      btn('Add maps from a file', pickFiles),
      btn('Follow my maps by a private link', devices),
    ),
    h(
      'p',
      { className: 'soft' },
      'Your maps are kept in this browser. To have them on another device, save them all to a file and add that file there.',
    ),
    note,
    l.length
      ? h('div', { className: 'cards' }, ...l.map((m) => card(m, false)))
      : h('p', {}, 'No maps yet. A map is kept here from its first change.'),
    gone.length > 0 && h('h3', {}, 'Deleted'),
    gone.length > 0 && h('div', { className: 'cards' }, ...gone.map((m) => card(m, true))),
  ).classList.add('wide');
}
added.tell = () => myMaps();

/* ---------- saving to files ---------- */
export function saveWindow() {
  const m = map(),
    from = based(m),
    f = fileName(m),
    bad = check(m).filter((n) => n.level === 'bad');
  const png = async () => (await writePng(toPicture(m))) as BlobPart,
    json = () => jsonText(withNames(m.j));
  openWindow(
    'Save map to files',
    from &&
      h(
        'p',
        { className: 'note' },
        `Based on ${said(from)}. Keep saying so when you share it${name() === from.name ? ', and give your version its own name' : ''}.`,
      ),
    bad.length > 0 &&
      h(
        'p',
        { className: 'note' },
        `The check list still has ${bad.length === 1 ? 'a problem' : `${bad.length} problems`}: ${bad[0].text}`,
      ),
    h('p', {}, 'Map sites take two files: a PNG with one pixel for each tile and a JSON with the same name.'),
    h(
      'div',
      { className: 'row' },
      btn('Save PNG and JSON', () => void savePair(m), { className: 'main' }),
      btn('Only the PNG', async () => give(await png(), `${f}.png`, 'image/png')),
      btn('Only the JSON', () => give(json(), `${f}.json`, 'application/json')),
      btn('Both in a zip', async () =>
        give(
          zipStore([
            { name: `${f}.png`, data: await writePng(toPicture(m)) },
            { name: `${f}.json`, data: new TextEncoder().encode(json()) },
          ]) as BlobPart,
          `${f}.zip`,
          'application/zip',
        ),
      ),
    ),
    h('h3', {}, 'Send it out'),
    h(
      'div',
      { className: 'row' },
      btn('Fortunate Maps', sendOut),
      btn('Copy a link', () => void copyLink()),
    ),
    h('h3', {}, 'Other ways'),
    h(
      'div',
      { className: 'row' },
      btn('Copy the JSON', () => void copyText(json(), 'The JSON is copied.')),
      btn('A picture to show', async () => give(await mapPicture(m), `${f}-picture.png`, 'image/png')),
      btn('One file with everything', () => give(JSON.stringify({ editor: 'classic-map', doc: m }), `${f}.map.json`, 'application/json')),
    ),
  );
}
export const historyWindow = () => {
  set('right', true);
  set('pane', 'history');
  document.body.dataset.sheet = 'panels';
};

/* ---------- keys ---------- */
const KEYS: [string, [string, string][]][] = [
  [
    'Your ball',
    [
      ['E', 'Play from the pointer, and back'],
      ['Shift E', 'Play from the red start'],
      ['T', 'Roll your ball while you draw, and stop'],
      ['Shift T', 'Put the ball where you point'],
      ['W A S D or arrows', 'Roll'],
      ['Shift K', 'Boost test'],
      ['Ctrl Enter', 'Test: the whole game with bots'],
    ],
  ],
  [
    'Tools',
    [
      ['V', 'Pointer'],
      ['B', 'Paint'],
      ['L', 'Line'],
      ['U', 'Box'],
      ['Shift U', 'Outline'],
      ['F', 'Fill'],
      ['I', 'Eyedropper; over a tile it takes that piece'],
      ['W', 'Wire'],
      ['Q', 'Eraser; Shift drags a box, Alt takes the floor too'],
      ['Alt [ and Alt ]', 'Size of the brush'],
      ['M', 'Next symmetry'],
      ['O', 'Keep existing'],
    ],
  ],
  [
    'Pieces',
    [
      ['1 to 9', 'The pieces marked in the list'],
      ['[ and ]', 'Next piece'],
      ['Ctrl F', 'Search pieces'],
      ['Alt click', 'Take the piece under the pointer'],
      ['Right click', 'Erase; with the Pointer: the menu of the tile'],
    ],
  ],
  [
    'Picked area',
    [
      ['Ctrl C, X, V, D', 'Copy, cut, paste, duplicate'],
      ['Shift click', 'Make the area larger'],
      ['Delete', 'Delete; Shift: to empty space'],
      ['R and Shift R', 'Turn'],
      ['H and Y', 'Mirror'],
      ['Arrows', 'Move it one tile; Shift: five'],
      ['Ctrl A', 'Pick all'],
      ['Esc', 'Let go'],
    ],
  ],
  [
    'View',
    [
      ['Wheel or pinch', 'Zoom'],
      ['Space and drag', 'Move the map; the middle button too'],
      ['+ and -', 'Zoom'],
      ['0', 'Fit to screen'],
      ['Ctrl 0', 'Zoom 100%'],
      ['G', 'Grid'],
      ['\\', 'Right panel'],
      ['Tab', 'Hide or show both panels'],
    ],
  ],
  [
    'Map',
    [
      ['Ctrl Z', 'Undo'],
      ['Ctrl Shift Z or Ctrl Y', 'Redo'],
      ['Ctrl O', 'Open a map'],
      ['Ctrl S', 'Save now'],
      ['F2', 'Rename'],
      ['?', 'This list'],
    ],
  ],
];
export const keysWindow = () =>
  openWindow(
    'Keyboard shortcuts',
    h('p', { className: 'soft' }, 'On a Mac, use \u2318 for Ctrl.'),
    h(
      'div',
      { className: 'keys' },
      ...KEYS.map(([g, l]) =>
        h('section', {}, h('h3', {}, g), h('dl', {}, ...l.flatMap(([k, t]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, t)]))),
      ),
    ),
  ).classList.add('wide');
