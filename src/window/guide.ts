/* The card for a first visit and the tutorial: steps that are ticked off by what you do on the map. */
import { spawnsOf, type MapDoc } from '../map/map';
import * as store from '../files/store';
import { mode } from '../play/ball';
import { testing } from '../play/test';
import { stage } from './canvas';
import { btn, fill, h } from './dom';
import { map, onChange, openTab, state } from './state';
import { blank } from '../map/map';
import { pickPiece } from './tools';

interface Task {
  title: string;
  text: string;
  piece?: string;
  done(m: MapDoc, start: MapDoc): boolean;
}
const count = (m: MapDoc, c: string) => [...m.t].filter((q) => c.includes(q)).length;
const TASKS: Task[] = [
  {
    title: 'Draw some walls.',
    text: 'Take Wall, then paint on the map, or drag a box with U. Right click erases.',
    piece: 'wall',
    done: (m, s) => count(m, '#7913') >= count(s, '#7913') + 6,
  },
  {
    title: 'Place both flags.',
    text: 'A red flag on one side and a blue flag on the other. With "Half turn" as the symmetry, one click places both.',
    piece: 'flagRed',
    done: (m) => count(m, 'RS') > 0 && count(m, 'BT') > 0,
  },
  {
    title: 'Say where balls start.',
    text: 'Place a red and a blue spawn point near their flags. Balls come back anywhere clear in the circle.',
    piece: 'spawnRed',
    done: (m) => !!spawnsOf(m, 'red').length && !!spawnsOf(m, 'blue').length,
  },
  {
    title: 'Add a boost and a spike.',
    text: 'A boost throws a ball ahead. A spike pops it. Keys 3 and 4.',
    piece: 'boost',
    done: (m) => count(m, 'omn') > 0 && count(m, '*') > 0,
  },
  {
    title: 'Work a gate.',
    text: 'Place a button (6) and a gate (7). Then press W, click the button and click the gate.',
    piece: 'button',
    done: (m) => Object.values(m.j.switches ?? {}).some((s) => !!s.toggle?.length),
  },
  {
    title: 'Roll on it.',
    text: 'Point at the floor and press E, or press Test for the whole game with bots.',
    done: () => mode !== 'off' || testing(),
  },
];
const SHORT = [0, 1, 3, 5];
const card = h('section', { className: 'guide', hidden: true, 'aria-label': 'First steps' });
stage.append(card);
let steps: number[] = [],
  at = 0,
  start: MapDoc | null = null,
  full = false;
const end = () => {
  card.hidden = true;
  steps = [];
  store.setting('guide', 'done');
};
function draw() {
  const t = TASKS[steps[at]],
    next = () => {
      if (++at < steps.length) {
        if (TASKS[steps[at]].piece) pickPiece(TASKS[steps[at]].piece!);
        start = map();
        draw();
      } else finish();
    };
  card.hidden = false;
  fill(
    card,
    h(
      'p',
      { className: 'small' },
      h('b', {}, full ? 'Tutorial' : 'Quick start'),
      h('span', { className: 'soft' }, `${at + 1} of ${steps.length}`),
    ),
    h('h3', {}, t.title),
    h('p', { className: 'soft' }, t.text),
    h(
      'div',
      { className: 'row' },
      btn('Next', next, { className: 'main' }),
      !full && btn('Full tutorial', tutorial, { className: 'link' }),
      btn('Skip', end, { className: 'link' }),
    ),
  );
}
function finish() {
  steps = [];
  fill(
    card,
    h('h3', {}, 'That is a map.'),
    h(
      'p',
      { className: 'soft' },
      'The check list on the right says what could be better. "Save to files" makes the two files map sites take.',
    ),
    h('div', { className: 'row' }, btn('Done', end, { className: 'main' })),
  );
}
function begin(l: number[], whole: boolean) {
  steps = l;
  at = 0;
  full = whole;
  start = map();
  draw();
}
export function tutorial() {
  openTab(blank(30, 18, store.freeName('My first map')));
  pickPiece('wall');
  begin(
    TASKS.map((_, i) => i),
    true,
  );
}
export const firstVisit = () => {
  if (store.setting('guide') !== 'done') begin(SHORT, false);
};
onChange((w) => {
  /* another map: what is on it already counts for nothing */
  if (w.tab) start = map();
  if (!steps.length || !start || !state.tabs.length || !TASKS[steps[at]].done(map(), start)) return;
  if (++at < steps.length) {
    start = map();
    draw();
  } else finish();
});
