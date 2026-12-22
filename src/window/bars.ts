/* The bars: tabs, menus and buttons at the top, the options of the tool under them, the tools at the left, the line at
   the bottom, and on a phone the tools at the bottom and four keys for the ball. */
import { SYMS, type Sym } from '../map/symmetry';
import { KEYS } from '../play/engine';
import { go, mode, thumbKeys, toggleRoll } from '../play/ball';
import { test } from '../play/test';
import { together, isShared } from '../share/together';
import { check } from '../check/checks';
import { fit, hover, percent, stage, zoom } from './canvas';
import { btn, drawnFor, fill, h, icon, openMenu, type Items } from './dom';
import { MENUS } from './menus';
import { can, closeTab, goTab, map, name, onChange, openTab, savedText, set, state, undo, type Tool } from './state';
import { rename, newWindow } from './actions';
import { makeSymmetric } from './select';
import { setTool } from './tools';
import { myMaps, newMap, saveWindow, historyWindow } from './windows';
import { nameOf } from '../files/store';
import { blank, type MapDoc } from '../map/map';

export const TOOLS: { id: Tool; name: string; key: string; tip: string; how: string }[] = [
  {
    id: 'pointer',
    name: 'Pointer',
    key: 'V',
    tip: 'Pick pieces, or drag a box and move it',
    how: 'Click to pick, drag a box, drag the box to move it. Right click: more.',
  },
  {
    id: 'paint',
    name: 'Paint',
    key: 'B',
    tip: 'Draw freely',
    how: 'Click or drag: paint. Right click: erase. Space and drag: move the map.',
  },
  { id: 'line', name: 'Line', key: 'L', tip: 'A straight line', how: 'Drag a line. Right drag erases a box.' },
  { id: 'box', name: 'Box', key: 'U', tip: 'A filled box', how: 'Drag a box. Right drag erases one.' },
  { id: 'outline', name: 'Outline', key: 'Shift+U', tip: 'The border of a box', how: 'Drag a box: only its border is drawn.' },
  {
    id: 'fill',
    name: 'Fill',
    key: 'F',
    tip: 'All touching tiles of one kind',
    how: 'Click an area to fill it. Right click empties it to floor.',
  },
  {
    id: 'pick',
    name: 'Eyedropper',
    key: 'I',
    tip: 'Takes the piece under the pointer into your hand',
    how: 'Click a piece to draw with it.',
  },
  {
    id: 'wire',
    name: 'Wire',
    key: 'W',
    tip: 'Buttons to gates and bombs, portals to portals',
    how: 'Click a button, then what it works. Again takes the wire away.',
  },
  {
    id: 'erase',
    name: 'Eraser',
    key: 'Q',
    tip: 'Back to floor; Alt: to empty space',
    how: 'Drag to erase. Shift and drag: a box. Alt: the floor too.',
  },
];
const tip = (text: string, key?: string) => ({ title: key ? `${text} \u00b7 ${key}` : text });
const iconBtn = (i: string, label: string, on: () => void, key?: string) =>
  h('button', { type: 'button', className: 'plain', 'aria-label': label, ...tip(label, key), onclick: on }, icon(i));

/* ---------- tabs ---------- */
export const tabBar = h('nav', { id: 'tabs', 'aria-label': 'Open maps' });
const freshMap = () => openTab(blank(36, 22), { kept: false });
const drawTabs = drawnFor(() => {
  fill(
    tabBar,
    ...state.tabs.map((t, i) => {
      const open = h(
        'button',
        {
          type: 'button',
          className: 'name',
          'aria-current': i === state.at ? 'true' : undefined,
          onclick: () => goTab(i),
          title: nameOf(t.map),
        },
        nameOf(t.map),
      );
      open.addEventListener('auxclick', (e) => {
        if (e.button === 1) closeTab(i);
      });
      open.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        goTab(i);
        openMenu(
          [
            { name: 'Open in new window', go: newWindow },
            { name: 'Close', go: () => closeTab(i) },
            {
              name: 'Close the others',
              off: state.tabs.length < 2,
              go: () => {
                for (let k = state.tabs.length - 1; k >= 0; k--) if (k !== i) closeTab(k, true);
              },
            },
          ],
          { x: e.clientX, y: e.clientY },
        );
      });
      return h(
        'span',
        { className: `tab${i === state.at ? ' on' : ''}` },
        open,
        h(
          'button',
          { type: 'button', className: 'plain x', 'aria-label': `Close ${nameOf(t.map)}`, onclick: () => closeTab(i) },
          icon('close', 13),
        ),
      );
    }),
    iconBtn('plus', 'New tab', freshMap),
    h(
      'button',
      {
        type: 'button',
        className: 'plain',
        'aria-label': 'More maps',
        onclick: (e: Event) =>
          openMenu(
            [
              { name: 'New map\u2026', go: newMap },
              { name: 'My maps\u2026', go: () => myMaps() },
            ],
            e.currentTarget as Element,
          ),
      },
      '\u2304',
    ),
  );
});

/* ---------- menus and buttons ---------- */
const title = h('input', { className: 'title', 'aria-label': 'Name of the map', maxLength: 60, spellcheck: false });
title.addEventListener('change', () => rename(title.value.trim()));
title.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter' || e.key === 'Escape') {
    if (e.key === 'Escape') title.value = name();
    title.blur();
  }
});
const saved = h('span', { className: 'saved soft' }),
  undoB = iconBtn('undo', 'Undo', () => undo(), 'Ctrl+Z'),
  redoB = iconBtn('redo', 'Redo', () => undo(false), 'Ctrl+Shift+Z');
const rollB = btn('Roll', toggleRoll, { ...tip('Your own ball on the map while you draw', 'T') }),
  shareB = btn('Draw together', () => void together(), tip('Everybody with the link draws on this map with you'));
const every = (): Items => Object.entries(MENUS).map(([n, items]) => ({ name: n, more: items() }));
const code = h('a', {
  className: 'button code',
  href: 'https://github.com/OpenTagGames/map-editor',
  target: '_blank',
  rel: 'noopener',
  'aria-label': 'Code on GitHub',
  title: 'Code on GitHub',
});
code.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"/></svg><span>Code on GitHub</span>`;
export const topBar = h(
  'header',
  { id: 'top' },
  h(
    'div',
    { className: 'menus', role: 'menubar' },
    ...Object.entries(MENUS).map(([n, items]) => {
      const b: HTMLButtonElement = h(
        'button',
        {
          type: 'button',
          className: 'plain',
          role: 'menuitem',
          'aria-haspopup': 'menu',
          onclick: () => openMenu(items(), b),
          onpointerenter: () => {
            if (document.querySelector('.menus [aria-expanded=true]') && b.getAttribute('aria-expanded') !== 'true') openMenu(items(), b);
          },
        },
        n,
      );
      return b;
    }),
  ),
  title,
  h(
    'button',
    { type: 'button', className: 'plain all', 'aria-label': 'Menu', onclick: (e: Event) => openMenu(every(), e.currentTarget as Element) },
    icon('more'),
  ),
  saved,
  h('span', { className: 'gap' }),
  h(
    'span',
    { className: 'group sides' },
    iconBtn('left', 'Left panel', () => set('left', !state.left)),
    iconBtn('right', 'Right panel', () => set('right', !state.right), '\\'),
  ),
  h('span', { className: 'group' }, undoB, redoB, iconBtn('clock', 'History', historyWindow)),
  btn('My maps', () => myMaps(), { className: 'wide', title: 'Every map kept in this browser' }),
  rollB,
  shareB,
  btn('Save to files', saveWindow, { className: 'main', title: 'The PNG and JSON that map sites take' }),
  h(
    'button',
    {
      type: 'button',
      className: 'go',
      onclick: () => void test(),
      'aria-label': 'Test',
      ...tip('The whole game with bots on this map', 'Ctrl+Enter'),
    },
    icon('play', 14),
    h('span', {}, 'Test'),
  ),
  code,
);
rollB.classList.add('wide');
shareB.classList.add('wide');

/* ---------- the options of the tool ---------- */
const DRAW: Tool[] = ['paint', 'line', 'box', 'outline', 'fill'];
export const optionBar = h('div', { id: 'options', role: 'toolbar', 'aria-label': 'Options of the tool' });
const tick = (label: string, key: 'keep' | 'pickAfter', about: string) =>
  h(
    'button',
    { type: 'button', className: 'tick', 'aria-pressed': String(state[key]), title: about, onclick: () => set(key, !state[key]) },
    label,
  );
const drawOptions = drawnFor(() => {
  const t = TOOLS.find((q) => q.id === state.tool)!;
  fill(
    optionBar,
    h('b', {}, icon(t.id, 16), t.name),
    DRAW.includes(state.tool) &&
      h(
        'span',
        { className: 'group' },
        ...DRAW.map((id) => {
          const q = TOOLS.find((z) => z.id === id)!;
          const b = iconBtn(id, q.name, () => setTool(id), q.key);
          b.setAttribute('aria-pressed', String(id === state.tool));
          return b;
        }),
      ),
    (state.tool === 'paint' || state.tool === 'erase') &&
      h(
        'label',
        {},
        'Size',
        h(
          'select',
          {
            'aria-label': 'Size of the brush',
            title: 'Alt+[ and Alt+]',
            onchange: (e: Event) => set('size', Number((e.target as HTMLSelectElement).value)),
          },
          ...[1, 2, 3].map((n) => h('option', { value: String(n), selected: n === state.size }, String(n))),
        ),
      ),
    h(
      'label',
      {},
      'Symmetry',
      h(
        'select',
        {
          'aria-label': 'Symmetry while you draw',
          title: 'M goes through them',
          onchange: (e: Event) => set('sym', (e.target as HTMLSelectElement).value as Sym),
        },
        ...SYMS.map((s) => h('option', { value: s.id, selected: s.id === state.sym, title: s.tip }, s.name)),
      ),
    ),
    h(
      'button',
      {
        type: 'button',
        onclick: (e: Event) =>
          openMenu(
            SYMS.slice(1).map((s) => ({ name: s.name, tip: s.tip, go: () => makeSymmetric(s.id) })),
            e.currentTarget as Element,
          ),
        title: 'Copies the finished half over the other, once',
      },
      'Make symmetric \u2304',
    ),
    DRAW.includes(state.tool) && tick('Keep existing', 'keep', 'Paints only on empty floor \u00b7 O'),
    DRAW.includes(state.tool) && tick('Select after painting', 'pickAfter', 'What you painted is picked at once, to move or turn it'),
  );
});

/* ---------- tools at the left, and at the bottom of a phone ---------- */
const toolBtn = (t: (typeof TOOLS)[number]) => {
  const b = iconBtn(t.id, t.name, () => setTool(t.id), t.key);
  b.dataset.tool = t.id;
  b.title = `${t.name}: ${t.tip} \u00b7 ${t.key}`;
  return b;
};
export const toolBar = h('nav', { id: 'tools', 'aria-label': 'Tools' }, ...TOOLS.map(toolBtn));
export const phoneBar = h(
  'nav',
  { id: 'phone', 'aria-label': 'Tools' },
  iconBtn('pieces', 'Pieces', () => {
    const on = document.body.dataset.sheet !== 'pieces';
    sheet(on ? 'pieces' : '');
  }),
  ...TOOLS.filter((t) => ['pointer', 'paint', 'erase', 'wire'].includes(t.id)).map(toolBtn),
  iconBtn('list', 'Panels', () => sheet(document.body.dataset.sheet === 'panels' ? '' : 'panels')),
  h(
    'button',
    {
      type: 'button',
      className: 'plain',
      'aria-label': 'More tools',
      onclick: (e: Event) =>
        openMenu(
          [
            ...TOOLS.filter((t) => !['pointer', 'paint', 'erase', 'wire'].includes(t.id)).map((t) => ({
              name: t.name,
              go: () => setTool(t.id),
              on: state.tool === t.id,
            })),
            '-',
            ...SYMS.map((s) => ({ name: s.name, on: state.sym === s.id, go: () => set('sym', s.id) })),
            '-',
            { name: 'Roll a ball', go: toggleRoll },
            { name: 'Play from the red start', go: () => go('play', 'red') },
          ],
          e.currentTarget as Element,
        ),
    },
    icon('more'),
  ),
);
export function sheet(which: '' | 'pieces' | 'panels') {
  document.body.dataset.sheet = which;
}
const PAD: [string, string, number][] = [
  ['up', '\u2191', KEYS.up],
  ['left', '\u2190', KEYS.left],
  ['down', '\u2193', KEYS.down],
  ['right', '\u2192', KEYS.right],
];
const pad = h(
  'div',
  { className: 'pad', 'aria-label': 'Keys of the ball' },
  ...PAD.map(([n, t, k]) =>
    h(
      'button',
      {
        type: 'button',
        className: n,
        'aria-label': n,
        onpointerdown: (e: Event) => {
          e.preventDefault();
          thumbKeys(k);
        },
        onpointerup: () => thumbKeys(0),
        onpointercancel: () => thumbKeys(0),
        onpointerleave: () => thumbKeys(0),
      },
      t,
    ),
  ),
);
stage.append(pad);

/* ---------- over the map and under it ---------- */
const pct = h('button', { type: 'button', className: 'plain', title: 'Fit to screen \u00b7 0', onclick: () => fit() });
stage.append(
  h(
    'div',
    { className: 'corner' },
    iconBtn('line', 'Zoom out', () => zoom(1 / 1.25), '-'),
    pct,
    iconBtn('plus', 'Zoom in', () => zoom(1.25), '+'),
    iconBtn('grid', 'Grid', () => set('grid', !state.grid), 'G'),
  ),
);
stage.querySelector('.corner button')!.replaceChildren('\u2212');
const how = h('span', { className: 'how' }),
  where = h('span', { className: 'where' }),
  wide = btn(
    '',
    () => {
      set('right', true);
      set('pane', 'map');
      sheet('panels');
    },
    { className: 'pill', title: 'The size of the map' },
  ),
  faults = btn(
    '',
    () => {
      set('right', true);
      set('pane', 'checks');
      sheet('panels');
    },
    { className: 'pill' },
  );
export const statusBar = h('footer', { id: 'status' }, how, h('span', { className: 'gap' }), where, wide, faults);

let checkedMap: MapDoc | null = null,
  timer = 0;
onChange(() => {
  drawTabs(
    state.at,
    state.tabs.map((t) => [t.id, nameOf(t.map)]),
  );
  const m = map(),
    p = hover();
  if (document.activeElement !== title) title.value = name();
  saved.textContent = savedText();
  undoB.disabled = !can(true);
  redoB.disabled = !can(false);
  rollB.textContent = mode === 'off' ? 'Roll' : 'Stop';
  rollB.setAttribute('aria-pressed', String(mode !== 'off'));
  shareB.setAttribute('aria-pressed', String(isShared()));
  drawOptions(state.tool, state.size, state.sym, state.keep, state.pickAfter);
  for (const b of document.querySelectorAll<HTMLElement>('[data-tool]'))
    b.setAttribute('aria-pressed', String(b.dataset.tool === state.tool));
  pct.textContent = `${percent()}%`;
  how.textContent = mode === 'off' ? TOOLS.find((t) => t.id === state.tool)!.how : 'W A S D or the arrow keys roll the ball.';
  where.textContent = p ? `${p[0]}, ${p[1]}` : '';
  wide.textContent = `${m.w} \u00d7 ${m.h}`;
  document.body.classList.toggle('no-left', !state.left);
  document.body.classList.toggle('no-right', !state.right);
  document.body.classList.toggle('rolling', mode !== 'off');
  if (m === checkedMap) return;
  checkedMap = m;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const n = check(m).filter((q) => q.level !== 'info').length;
    faults.textContent = n ? `${n} ${n === 1 ? 'thing' : 'things'} to look at` : 'Ready to play';
    faults.classList.toggle('good', !n);
  }, 300);
});
