/* Drawing together: joins the open map to a room of the room service (rooms/) through session.ts, and shows who is
   there. Works only where that service runs; see "Drawing together" in the README. */
import { diff, movePatch, nothing, type Patch } from '../map/slots';
import type { MapDoc } from '../map/map';
import { sized } from '../map/auto-size';
import { links } from '../files/open';
import * as store from '../files/store';
import { overlay, pointer, redraw, stage } from '../window/canvas';
import { btn, copyText, fill, h, askText, say, wrong } from '../window/dom';
import { changed, map, movedBy, onChange, openTab, saveNow, shared, show, state, tab } from '../window/state';
import { resizing } from '../window/select';
import { drawing } from '../window/tools';
import { rollingBall } from '../play/ball';
import { COLORS, newRoom, Session, TOMORROW } from './session';

let now: { id: string; room: string; s: Session } | null = null;
/* the shared map as this page last had it; what differs from it is yours and goes out */
let shown: MapDoc | null = null;
export const isShared = () => now?.id === tab().id;
const link = (room: string) => `${location.origin}${location.pathname}#r=${room}`;
export const copyRoomLink = () => {
  if (now) void copyText(link(now.room), 'The link is copied. Send it to the people you want to draw with.');
};

function mine(size?: [number, number, number, number]): Patch | null {
  const m = map();
  if (!now || !shown || m === shown || !isShared()) return null;
  if (m.w !== shown.w || m.h !== shown.h) {
    show(shown);
    say('While you draw together, rows and columns go in and out at the sides only: under Map on the right.');
    return null;
  }
  const p = diff(shown, m);
  shown = m;
  if (nothing(p)) return null;
  const s = now.s.view();
  return size ? movePatch(p, size, s.w, s.h) : p;
}
function send() {
  const p = mine();
  if (p) now!.s.patch(p);
}
/* the room's map after a change; size: rows and columns that came with it */
function heard(size?: [number, number, number, number]) {
  const p = mine(size),
    fresh = !shown;
  /* (patch() calls this again, with nothing left that is yours) */
  if (p) now!.s.patch(p, size);
  if (p) return;
  const m = now!.s.view();
  show(m);
  shown = m;
  if (size) movedBy(size[0], size[1]);
  if (fresh) changed('tab');
}
async function enter(id: string) {
  const room = store.rooms()[id];
  if (!room || now?.id === id) return;
  leave(true);
  const c = room.c ?? `p${store.newId()}${store.newId()}`,
    had = room.c ? map() : null;
  store.setRoom(id, { r: room.r, c });
  shown = had ?? map();
  const s: Session = new Session(
    room.r,
    store.setting('who') || 'Somebody',
    c,
    {
      doc: (_, size) => {
        if (now?.s === s && isShared()) heard(size);
      },
      look: () => {
        if (s.state === 'over' && now?.s === s) leave(false);
        else changed();
      },
      pointers: redraw,
      say: (t) => say(t),
    },
    had,
  );
  now = { id, room: room.r, s };
  shared.undo = (back) => (back ? s.undo() : s.redo());
  shared.can = (back) => (back ? s.canUndo : s.canRedo);
  /* the room and this page get larger together; what is being drawn stays yours until it is finished */
  shared.grow = (z) => {
    if (now?.s !== s || !shown || map().w !== shown.w || map().h !== shown.h || !s.grow(z)) return false;
    shown = sized(shown, z);
    show(sized(map(), z));
    return true;
  };
  resizing.with = (z) => {
    send();
    s.size(z);
  };
  changed();
}
export function leave(comesBack: boolean) {
  if (!now) return;
  const { id, s } = now,
    t = state.tabs.find((q) => q.id === id);
  now = null;
  shown = null;
  shared.undo = shared.can = shared.grow = resizing.with = null;
  s.close(comesBack);
  if (!comesBack) store.setRoom(id, null);
  /* the steps from in there would put a whole older map back */
  if (t) {
    t.undo = [];
    t.redo = [];
  }
  changed();
}
export async function together() {
  if (isShared()) return copyRoomLink();
  const who = await askText(
    'Draw together',
    'Make the link',
    store.setting('who') ?? '',
    'Everybody who has the link draws on this map with you at once, up to 12 people. No account. The shared map is deleted 30 days after its last use, and each of you keeps a copy in My maps. Anybody with the link can change the map.',
    'Your name',
  );
  if (!who) return;
  store.setting('who', who);
  try {
    const t = tab(),
      room = await newRoom(t.map);
    t.kept = true;
    saveNow(t);
    store.setRoom(t.id, { r: room });
    await enter(t.id);
    copyRoomLink();
  } catch (e) {
    wrong(e);
  }
}
links.r = async (room) => {
  const there = Object.entries(store.rooms()).find(([id, v]) => v.r === room && store.load(id));
  if (there) return openTab(store.load(there[0])!.map, { id: there[0] });
  if (!store.setting('who')) {
    const n = await askText(
      'Draw together',
      'Join',
      '',
      'Somebody shares a map with you. What you draw is there for everybody at once.',
      'Your name',
    );
    if (n) store.setting('who', n);
  }
  const id = store.newId(),
    empty: MapDoc = { w: 36, h: 22, t: '.'.repeat(36 * 22), odd: {}, j: { info: { name: 'Shared map', author: '' } } };
  store.setRoom(id, { r: room });
  openTab(empty, { id });
};

onChange((w) => {
  if (w.tab) {
    if (now && !isShared()) leave(true);
    void enter(tab().id);
  }
  /* a stroke goes out when it is finished, so that it is one step of undo */
  if (isShared() && !drawing()) send();
  people();
});
setInterval(() => {
  if (now && isShared()) now.s.tell(pointer.at, rollingBall());
}, 120);
overlay((g, _, s) => {
  if (now && isShared() && now.s.draw(g, s)) redraw();
});

/* ---------- who is there, and the chat ---------- */
const box = h('section', { className: 'people', hidden: true, 'aria-label': 'Drawing together' }),
  top = h('div'),
  lines = h('div', { className: 'chat', role: 'log', 'aria-label': 'Chat' });
const field = h('input', { placeholder: 'Say something', 'aria-label': 'Say something', maxLength: 200 });
field.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    now?.s.say(field.value);
    field.value = '';
  } else if (e.key === 'Escape') field.blur();
});
box.append(
  top,
  lines,
  field,
  h(
    'div',
    { className: 'row' },
    btn('Copy the link', copyRoomLink),
    btn('Leave', () => {
      leave(false);
      say('You draw on your own copy again. The others go on.');
    }),
  ),
);
stage.append(box);
let last = '';
function people() {
  box.hidden = !isShared();
  if (!now || box.hidden) return;
  const { s } = now,
    key = JSON.stringify([s.state, s.people, s.chat, s.you]);
  if (key === last) return;
  last = key;
  const text =
    s.state === 'on'
      ? s.people.length < 2
        ? 'Nobody else is here yet. Send them the link.'
        : `${s.people.length} people draw on this map`
      : s.state === 'joining'
        ? 'Opening the shared map.'
        : s.state === 'rest'
          ? TOMORROW
          : 'The connection is gone. Go on drawing. What you draw is sent when it is back.';
  const rename = async () => {
    const n = await askText('Your name', 'Change it', store.setting('who') ?? '');
    if (n) {
      store.setting('who', n);
      s.rename(n);
    }
  };
  fill(
    top,
    h('p', {}, text),
    h(
      'div',
      { className: 'folk' },
      ...s.people.map((p) =>
        h(
          'span',
          {},
          h('i', { style: `background:${COLORS[p.color % 12]}` }),
          p.id === s.you ? btn(`${p.name} (you)`, () => void rename(), { className: 'link', title: 'Change your name' }) : p.name,
        ),
      ),
    ),
  );
  fill(lines, ...s.chat.map((l) => h('div', {}, h('b', { style: `color:${COLORS[l.c % 12]}` }, l.n), ` ${l.s}`)));
  lines.scrollTop = 1e6;
}
