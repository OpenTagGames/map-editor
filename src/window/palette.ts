/* The left panel: the piece in your hand, the quick rows with their number keys, and the list of all pieces with search. */
import { BY_ID, GROUPS, PIECES, type Piece } from '../map/pieces';
import { drawPiece } from '../view/draw';
import * as store from '../files/store';
import { drawnFor, fill, h, openMenu } from './dom';
import { changed, onChange, state } from './state';
import { pickPiece, setTool } from './tools';

/* the quick rows; the number keys 1 to 9 pick the first of each */
export const ROWS: { name: string; key: string; pieces: string[] }[] = [
  { name: 'Walls', key: '1', pieces: ['wall', 'slant'] },
  { name: 'Floor', key: '2', pieces: ['floor', 'empty'] },
  { name: 'Boosts', key: '3', pieces: ['boost', 'boostRed', 'boostBlue'] },
  { name: 'Spikes', key: '4', pieces: ['spike', 'well'] },
  { name: 'Bombs', key: '5', pieces: ['bomb'] },
  { name: 'Buttons', key: '6', pieces: ['button'] },
  { name: 'Gates', key: '7', pieces: ['gateOff', 'gateOn', 'gateRed', 'gateBlue'] },
  { name: 'Portals', key: '8', pieces: ['portal', 'portalRed', 'portalBlue'] },
  { name: 'Power-ups', key: '9', pieces: ['power'] },
  { name: 'Flags', key: '', pieces: ['flagRed', 'flagBlue', 'flagYellow'] },
  { name: 'Spawns', key: '', pieces: ['spawnRed', 'spawnBlue'] },
  { name: 'Team tiles', key: '', pieces: ['teamRed', 'teamBlue', 'teamYellow'] },
];
export const LIST = PIECES.filter((p) => !p.hidden);
const pictures = new Map<string, string>();
/* a piece as a small picture */
export function picture(id: string, size = 22): HTMLElement {
  let src = pictures.get(id);
  if (!src) {
    const c = h('canvas', { width: 48, height: 48 }),
      g = c.getContext('2d')!;
    g.scale(48, 48);
    drawPiece(g, BY_ID[id]);
    pictures.set(id, (src = c.toDataURL()));
  }
  return h('img', { src, width: size, height: size, alt: '', draggable: false });
}
/* pieces you pinned get a row of their own */
const pinned = () => (store.setting('pinned') ?? '').split(' ').filter((id) => BY_ID[id]);
function pinMenu(e: MouseEvent, id: string) {
  e.preventDefault();
  const l = pinned(),
    has = l.includes(id);
  openMenu(
    [
      {
        name: has ? 'Take it out of your row' : 'Pin it to a row of your own',
        go: () => {
          store.setting('pinned', (has ? l.filter((q) => q !== id) : [...l, id]).join(' '));
          changed();
        },
      },
    ],
    { x: e.clientX, y: e.clientY },
  );
}
function pieceButton(p: Piece, text: boolean, key = '') {
  const about = `${p.name}: ${p.tip}`,
    on = state.piece === p.id;
  return h(
    'button',
    {
      type: 'button',
      className: text ? 'piece' : 'quick',
      'data-piece': p.id,
      'aria-pressed': String(on),
      'aria-label': p.name,
      title: about,
      onclick: () => pickPiece(p.id),
      oncontextmenu: (e: Event) => pinMenu(e as MouseEvent, p.id),
    },
    picture(p.id),
    text && h('span', {}, p.name),
    key && h('kbd', {}, key),
  );
}

const hand = h('div', { className: 'hand' }),
  quick = h('div', { className: 'quicks' }),
  list = h('div', { className: 'pieces' });
const search = h('input', { type: 'search', placeholder: 'Search pieces', 'aria-label': 'Search pieces' });
const group = h(
  'select',
  { 'aria-label': 'Kind of piece' },
  h('option', { value: '' }, 'All'),
  ...GROUPS.map((g) => h('option', { value: g }, g)),
);
export const findPiece = () => {
  search.focus();
  search.select();
};
search.addEventListener('input', () => drawList());
search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const b = list.querySelector<HTMLButtonElement>('button');
    b?.click();
    search.blur();
  } else if (e.key === 'Escape') {
    search.value = '';
    drawList();
    search.blur();
  }
});
group.addEventListener('change', () => drawList());
export const palette = h(
  'aside',
  { id: 'pieces', 'aria-label': 'Pieces' },
  hand,
  quick,
  h('p', { className: 'soft small' }, 'The number keys pick the pieces marked. Right click a piece to pin it.'),
  h('div', { className: 'row' }, search, group),
  list,
);

function drawList() {
  const words = search.value.trim().toLowerCase();
  const found = LIST.filter((p) => (!group.value || p.group === group.value) && `${p.name} ${p.tip}`.toLowerCase().includes(words));
  fill(
    list,
    ...GROUPS.flatMap((g) => {
      const l = found.filter((p) => p.group === g);
      return l.length ? [h('h3', {}, g), h('div', { className: 'two' }, ...l.map((p) => pieceButton(p, true)))] : [];
    }),
    !found.length && h('p', { className: 'soft' }, 'No piece has that name.'),
  );
}
const drawAll = drawnFor(() => {
  const p = BY_ID[state.piece],
    mine = pinned();
  fill(
    hand,
    picture(p.id, 40),
    h(
      'div',
      {},
      h('b', {}, p.name),
      h('p', { className: 'soft small' }, p.tip),
      h(
        'p',
        { className: 'small' },
        h('kbd', {}, '['),
        ' ',
        h('kbd', {}, ']'),
        ' next piece ',
        h('button', { type: 'button', className: 'link', onclick: () => setTool('erase') }, 'Eraser'),
        ' ',
        h('kbd', {}, 'Q'),
      ),
    ),
  );
  fill(
    quick,
    ...[...(mine.length ? [{ name: 'Yours', key: '', pieces: mine }] : []), ...ROWS].map((r) =>
      h('div', { className: 'line' }, h('span', {}, r.name), ...r.pieces.map((id, i) => pieceButton(BY_ID[id], false, i ? '' : r.key))),
    ),
  );
  drawList();
});
onChange(() => drawAll(state.piece, store.setting('pinned')));
