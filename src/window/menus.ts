/* The six menus at the top and the menu of a tile. A new entry is one line here. */
import { at, type P } from '../map/map';
import { SYMS } from '../map/symmetry';
import * as store from '../files/store';
import { copyLink, pickFiles, saveAll } from '../files/open';
import { boost, show, toggleBoostTest, toggleLines } from '../play/tries';
import { go, mode, run } from '../play/ball';
import { test } from '../play/test';
import { devices } from '../share/devices';
import { findMap, openMaps, sendOut } from '../share/community';
import { copyRoomLink, isShared, leave, together } from '../share/together';
import * as act from './actions';
import { flash, redraw } from './canvas';
import { openMenu, say, type Items } from './dom';
import { can, set, state, undo } from './state';
import { tutorial } from './guide';
import * as sel from './select';
import { eyedrop, wireFrom, setTool } from './tools';
import { keysWindow, newMap, historyWindow, myMaps, saveWindow } from './windows';

const mac = /Mac|iP(hone|ad)/.test(navigator.platform),
  ctrl = (k: string) => (mac ? `\u2318${k}` : `Ctrl+${k}`);
const choice = (name: string, now: string, l: [string, string][], pick: (v: string) => void) => ({
  name,
  more: l.map(([v, n]) => ({ name: n, on: now === v, go: () => pick(v) })),
});

export const MENUS: Record<string, () => Items> = {
  File: () => [
    { name: 'New map\u2026', go: newMap },
    { name: 'Open a map\u2026', keys: ctrl('O'), go: () => openMaps(pickFiles) },
    { name: 'Find a map\u2026', go: () => void findMap(), tip: 'By its name, its maker or an idea' },
    { name: 'My maps\u2026', go: () => myMaps() },
    '-',
    { name: 'Rename map\u2026', keys: 'F2', go: () => void act.askName() },
    { name: 'Duplicate', go: act.duplicateMap },
    { name: 'Open in new window', go: act.newWindow },
    { name: 'Save as template\u2026', go: () => void act.saveTemplate() },
    '-',
    { name: 'Save', keys: ctrl('S'), go: act.save, tip: 'Maps are saved by themselves; this does it at once' },
    { name: 'Save to files\u2026', go: saveWindow },
    {
      name: 'Saved maps',
      more: [
        { name: 'Save all my maps to a file', go: () => void saveAll() },
        { name: 'Add maps from a file\u2026', go: pickFiles },
        { name: 'My maps on other devices\u2026', go: devices },
      ],
    },
    '-',
    { name: 'Clear map', go: act.clearMap },
    { name: 'Delete map', go: act.deleteMap },
  ],
  Edit: () => {
    const none = !state.picked;
    return [
      { name: 'Undo', keys: ctrl('Z'), off: !can(true), go: () => undo() },
      { name: 'Redo', keys: ctrl('Shift+Z'), off: !can(false), go: () => undo(false) },
      { name: 'History\u2026', go: historyWindow },
      '-',
      { name: 'Cut', keys: ctrl('X'), off: none, go: sel.cutIt },
      { name: 'Copy', keys: ctrl('C'), off: none, go: () => void sel.copy() },
      { name: 'Paste', keys: ctrl('V'), off: !sel.hasCopy(), go: sel.pasteIt },
      { name: 'Duplicate', keys: ctrl('D'), off: none, go: sel.duplicate },
      { name: 'Delete', keys: 'Del', off: none, go: () => sel.remove() },
      { name: 'Clear to empty', keys: 'Shift+Del', off: none, go: () => sel.remove(true, 'Clear') },
      { name: 'Fill with the piece in hand', off: none, go: sel.fillPicked },
      '-',
      {
        name: 'Turn',
        more: [
          { name: 'To the right', keys: 'R', go: () => sel.turn('cw') },
          { name: 'To the left', keys: 'Shift+R', go: () => sel.turn('ccw') },
          { name: 'Mirror left and right', keys: 'H', go: () => sel.turn('fx') },
          { name: 'Mirror top and bottom', keys: 'Y', go: () => sel.turn('fy') },
        ],
      },
      { name: 'Select all', keys: ctrl('A'), go: sel.pickAll },
      {
        name: 'Show walls',
        more: [
          { name: 'Outer walls', go: () => sel.showWalls('outer') },
          { name: 'Inner walls', go: () => sel.showWalls('inner') },
          { name: 'All walls', go: () => sel.showWalls('all') },
        ],
      },
      { name: 'Rows and columns', more: rows() },
      { name: 'Make symmetric', more: SYMS.slice(1).map((s) => ({ name: s.name, tip: s.tip, go: () => sel.makeSymmetric(s.id) })) },
      '-',
      { name: 'Keep existing (paint only on floor)', keys: 'O', on: state.keep, go: () => set('keep', !state.keep) },
    ];
  },
  View: () => [
    { name: 'Left panel', on: state.left, go: () => set('left', !state.left) },
    { name: 'Right panel', keys: '\\', on: state.right, go: () => set('right', !state.right) },
    { name: 'Hide or show both', keys: 'Tab', go: panels },
    '-',
    { name: 'Grid', keys: 'G', on: state.grid, go: () => set('grid', !state.grid) },
    { name: 'Small map', on: state.smallMap, go: () => set('smallMap', !state.smallMap) },
    '-',
    { name: 'Lanes', on: show.lanes, tip: 'The shortest ways from flag to flag', go: () => toggleLines('lanes') },
    {
      name: 'Chase lines',
      on: show.chases,
      tip: 'Where a ball that comes back at its spawn cuts off a runner who just took the flag',
      go: () => toggleLines('chases'),
    },
    {
      name: 'Boost paths',
      on: show.boosts,
      tip: 'Boosts with a long free straight to another boost, a flag or a slanted wall',
      go: () => toggleLines('boosts'),
    },
    {
      name: 'Last run path',
      on: run.shown,
      tip: 'The way you took the last time you played with E',
      go: () => {
        run.shown = !run.shown;
        redraw();
      },
    },
    '-',
    { name: 'Fit to screen', keys: '0', go: () => act.fit() },
    { name: 'Zoom 100%', keys: ctrl('0'), go: act.zoom100 },
    choice(
      'Scrolling',
      store.setting('scroll') ?? 'auto',
      [
        ['auto', 'By itself: a wheel zooms, a trackpad moves'],
        ['zoom', 'Zooms'],
        ['move', 'Moves the map'],
      ],
      (v) => store.setting('scroll', v),
    ),
    choice(
      'Density',
      store.setting('density') ?? 'dense',
      [
        ['dense', 'Dense'],
        ['roomy', 'Roomy'],
      ],
      (v) => act.look('density', v),
    ),
    choice(
      'Text size',
      store.setting('text') ?? 'normal',
      [
        ['small', 'Small'],
        ['normal', 'Normal'],
        ['large', 'Large'],
      ],
      (v) => act.look('text', v),
    ),
  ],
  Play: () => [
    { name: 'Test with bots', keys: 'Ctrl+Enter', go: () => void test() },
    '-',
    { name: 'Play from the pointer', keys: 'E', go: act.togglePlay },
    { name: 'Play from the last spot', go: () => go('play', 'last') },
    { name: 'Play from the red start', keys: 'Shift+E', go: () => go('play', 'red') },
    { name: 'Play from the blue start', go: () => go('play', 'blue') },
    { name: 'Roll while you draw', keys: 'T', on: mode === 'roll', go: act.toggleRoll },
    '-',
    { name: 'Boost test', keys: 'Shift+K', on: boost.on, go: toggleBoostTest },
    { name: 'Ten quick games by bots', go: checks },
    { name: 'Check the map', go: checks },
  ],
  Share: () => [
    {
      name: isShared() ? 'Copy the link to draw together' : 'Draw together\u2026',
      go: () => (isShared() ? copyRoomLink() : void together()),
    },
    ...(isShared() ? [{ name: 'Leave the shared map', go: () => leave(false) }] : []),
    { name: 'Copy a link to this map', tip: 'The link holds the whole map. Whoever opens it gets a copy', go: () => void copyLink() },
    { name: 'Send it to Fortunate Maps\u2026', go: sendOut },
    { name: 'My maps on other devices\u2026', go: devices },
  ],
  Help: () => [
    { name: 'Tutorial', go: tutorial },
    { name: 'Keyboard shortcuts', keys: '?', go: keysWindow },
    { name: 'About this editor', go: () => window.open('./about.html', '_blank', 'noopener') },
  ],
};
const checks = () => {
  set('right', true);
  set('pane', 'checks');
};
export function panels() {
  const on = !(state.left || state.right);
  set('left', on);
  set('right', on);
}
function rows(p?: P): Items {
  const r = state.picked,
    [x, y] = p ?? (r ? [r.x, r.y] : [0, 0]),
    n = { w: p ? 1 : (r?.w ?? 1), h: p ? 1 : (r?.h ?? 1) },
    off = !r && !p;
  return [
    { name: 'Row above', off, go: () => sel.insertLine(true, y) },
    { name: 'Row below', off, go: () => sel.insertLine(true, y + n.h) },
    { name: 'Column to the left', off, go: () => sel.insertLine(false, x) },
    { name: 'Column to the right', off, go: () => sel.insertLine(false, x + n.w) },
    '-',
    { name: n.h > 1 ? `Take these ${n.h} rows away` : 'Take this row away', off, go: () => sel.removeLine(true, y, n.h) },
    { name: n.w > 1 ? `Take these ${n.w} columns away` : 'Take this column away', off, go: () => sel.removeLine(false, x, n.w) },
    '-',
    { name: 'Trim empty space', go: sel.trim },
  ];
}
export function openTileMenu(p: P, e: { clientX: number; clientY: number }) {
  const c = at(state.tabs[state.at].map, ...p),
    joins = 'xgpuv@'.includes(c);
  openMenu(
    [
      { name: 'Draw with this piece', go: () => eyedrop(p) },
      ...(joins
        ? [
            {
              name: c === 'x' ? 'Wire it' : 'Join it',
              go: () => {
                setTool('wire');
                wireFrom(p);
              },
            },
          ]
        : []),
      {
        name: 'Show all like this',
        go: () => {
          set('picked', { x: p[0], y: p[1], w: 1, h: 1 });
          set('pane', 'picked');
          const l = sel.findLike(p);
          say(`${l.length} on this map.`);
          flash(l);
        },
      },
      '-' as const,
      { name: 'Cut', go: sel.cutIt },
      { name: 'Copy', go: () => void sel.copy() },
      { name: 'Duplicate', go: sel.duplicate },
      { name: 'Delete', go: () => sel.remove() },
      { name: 'Clear to empty', go: () => sel.remove(true, 'Clear') },
      { name: 'Rows and columns', more: rows(state.picked && state.picked.w * state.picked.h > 1 ? undefined : p) },
      '-',
      { name: 'Play from here', go: () => go('play', { x: p[0] + 0.5, y: p[1] + 0.5 }) },
      { name: 'Roll from here', go: () => go('roll', { x: p[0] + 0.5, y: p[1] + 0.5 }) },
    ],
    { x: e.clientX, y: e.clientY },
  );
}
