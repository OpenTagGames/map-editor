/* The right panel: what is picked, the map's own settings, stamps, the check list and the history; under it the
   outliner, a list of everything on the map; and the small map in the corner. */
import {
  at,
  based,
  buttonsOf,
  Edit,
  exitOf,
  gateAt,
  gateGroup,
  key,
  moved,
  pieceAt,
  spawnsOf,
  unkey,
  type MapDoc,
  type P,
  type PairJson,
  type Rect,
} from '../map/map';
import { BY_ID, canWire, GATES, isPortal, isSlant, type Gate } from '../map/pieces';
import { check, symmetryOf, type Note } from '../check/checks';
import { bots, runBots, stopBots } from '../play/tries';
import { notInGame } from '../play/engine';
import { said } from '../share/community';
import * as store from '../files/store';
import { mapPicture, Tiles } from '../view/draw';
import { flash, kindOf, stage, size, thingAt, view, center } from './canvas';
import { btn, drawnFor, fill, h, icon, askText } from './dom';
import { backTo, change, holdSize, map, onChange, set, sizeHeld, state, tab, type Kind } from './state';
import {
  addStamp,
  changeAll,
  dropStamp,
  findLike,
  makeSymmetric,
  resize,
  stamps,
  turn,
  trim,
  useStamp,
  remove,
  duplicate,
  copy,
} from './select';
import { LIST, picture } from './palette';
import { wireFrom } from './tools';

const PANES: [typeof state.pane, string, string][] = [
  ['picked', 'pointer', 'Selected'],
  ['map', 'map', 'Map'],
  ['stamps', 'stamp', 'Stamps'],
  ['checks', 'check', 'Checks'],
  ['history', 'clock', 'History'],
];
const head = h('nav', { className: 'panes', 'aria-label': 'Panels' }),
  body = h('div', { className: 'pane' }),
  outline = h('section', { className: 'outliner', 'aria-label': 'Outliner' });
export const panel = h('aside', { id: 'panel', 'aria-label': 'Settings' }, head, body, outline);

/* ---------- fields ---------- */
const line = (label: string, field: Node, tip = '') => h('label', { className: 'line', title: tip }, h('span', {}, label), field);
function choice(label: string, now: string, l: [string, string][], pick: (v: string) => void, tip = '') {
  return line(
    label,
    h(
      'select',
      { 'aria-label': label, onchange: (e: Event) => pick((e.target as HTMLSelectElement).value) },
      ...l.map(([v, n]) => h('option', { value: v, selected: v === now }, n)),
    ),
    tip,
  );
}
function number(
  label: string,
  now: number | undefined,
  o: { min?: number; max?: number; step?: number; empty?: string },
  give: (v: number | null) => void,
  tip = '',
) {
  const f = h('input', {
    type: 'number',
    min: String(o.min ?? 0),
    max: String(o.max ?? 600),
    step: String(o.step ?? 1),
    value: now === undefined ? '' : String(now),
    placeholder: o.empty ?? '',
    'aria-label': label,
  });
  f.addEventListener('change', () => {
    const v = f.value === '' ? null : Math.max(o.min ?? 0, Math.min(o.max ?? 600, Number(f.value)));
    if (v === null || Number.isFinite(v)) give(v);
  });
  return line(label, f, tip);
}
/* a change of the map's JSON */
const json = (what: string, f: (j: PairJson) => void) => {
  const m = map(),
    j = structuredClone(m.j);
  f(j);
  change({ ...m, j }, what);
};
const edit = (what: string, f: (e: Edit) => void) => {
  const e = new Edit(map());
  f(e);
  change(e.done(), what);
};
const place = (p: P) => btn(`${p[0]}, ${p[1]}`, () => flash([p]), { className: 'link', title: 'Show it on the map' });

/* ---------- picked ---------- */
/* pieces that differ only in their team */
const TEAMS: string[][] = [
  ['flagRed', 'flagBlue', 'flagYellow'],
  ['potatoRed', 'potatoBlue', 'potatoYellow'],
  ['endRed', 'endBlue'],
  ['tileRed', 'tileBlue'],
  ['boost', 'boostRed', 'boostBlue'],
  ['portal', 'portalRed', 'portalBlue'],
  ['teamRed', 'teamBlue', 'teamYellow'],
];
const TEAM = (id: string) =>
  /Red$/.test(id) ? 'Red' : /Blue$/.test(id) ? 'Blue' : /^(flag|potato|team)/.test(id) ? 'Neutral' : 'Everybody';
function one(m: MapDoc, p: P): (Node | null | false)[] {
  const thing = thingAt(m, ...p),
    q = pieceAt(m, ...p)!,
    k = key(...p),
    out: (Node | null | false)[] = [];
  if (thing === 'red' || thing === 'blue') {
    const s = spawnsOf(m, thing).find((c) => c.x === p[0] && c.y === p[1])!;
    const put = (team: 'red' | 'blue', r: number, w: number) =>
      edit('Spawn point', (e) => {
        e.dropSpawn(...p);
        e.spawn(team, p[0], p[1], r, w);
      });
    out.push(
      h('h3', {}, picture(thing === 'red' ? 'spawnRed' : 'spawnBlue'), `${thing === 'red' ? 'Red' : 'Blue'} spawn point`),
      choice(
        'Team',
        thing,
        [
          ['red', 'Red'],
          ['blue', 'Blue'],
        ],
        (v) => put(v as 'red', s.radius, s.weight ?? 1),
      ),
      number(
        'Radius',
        s.radius,
        { max: 60 },
        (v) => put(thing, v ?? 0, s.weight ?? 1),
        'Balls come back anywhere clear within this many tiles',
      ),
      number(
        'Weight',
        s.weight ?? 1,
        { max: 100 },
        (v) => put(thing, s.radius, v ?? 1),
        "How often this one is picked against the team's others: 2 is twice as often",
      ),
      btn('Take it away', () => edit('Take a spawn point away', (e) => e.dropSpawn(...p))),
    );
  }
  if (thing === 'mars')
    out.push(
      h('h3', {}, picture('mars'), 'Marsball'),
      btn('Take it away', () => edit('Take a marsball away', (e) => e.dropMars(...p))),
    );
  out.push(h('h3', {}, picture(q.id), q.name), h('p', { className: 'soft small' }, q.tip));
  const team = TEAMS.find((l) => l.includes(q.id));
  if (team)
    out.push(
      choice(
        'Team',
        q.id,
        team.map((id) => [id, TEAM(id)]),
        (v) => edit('Team', (e) => e.set(...p, BY_ID[v])),
      ),
    );
  if (isSlant(q.c))
    out.push(
      choice(
        'Solid corner',
        q.id,
        [
          ['w7', 'Top left'],
          ['w9', 'Top right'],
          ['w3', 'Bottom right'],
          ['w1', 'Bottom left'],
        ],
        (v) => edit('Turn', (e) => e.set(...p, BY_ID[v])),
      ),
    );
  if (q.c === 'g') {
    const g = gateGroup(m, ...p);
    out.push(
      choice(
        'Starts',
        gateAt(m, ...p),
        [
          ['off', 'Open'],
          ['on', 'Green, pops everybody'],
          ['red', 'Red'],
          ['blue', 'Blue'],
        ],
        (v) =>
          edit('Gate', (e) => {
            for (const c of g) e.set(...c, GATES[v as Gate]);
          }),
        'All touching gates of this kind change together',
      ),
    );
  }
  if (canWire(q.c)) {
    const l = buttonsOf(m, ...p);
    out.push(
      h('p', {}, l.length ? 'Worked by ' : 'No button works it.', ...l.flatMap((b, i) => [i ? ', ' : '', place(unkey(b))])),
      btn('Wire a button to it', () => wireFrom(p)),
    );
  }
  if (q.c === 'x') {
    const s = m.j.switches?.[k],
      l = (s?.toggle ?? []).filter((t) => t.pos).map((t): P => [t.pos!.x, t.pos!.y]);
    out.push(
      h(
        'p',
        {},
        l.length ? `Works ${l.length} ${l.length === 1 ? 'tile' : 'tiles'}: ` : 'It works nothing yet.',
        ...l.slice(0, 12).flatMap((t, i) => [i ? ', ' : '', place(t)]),
        l.length > 12 ? ' and more' : '',
      ),
      number(
        'Stays pressed',
        Number(s?.timer) || 0,
        { min: -1, step: 0.5 },
        (v) =>
          json('Button', (j) => {
            if (j.switches?.[k]) j.switches[k].timer = v ?? 0;
          }),
        'Seconds the button stays down after the last ball leaves it. Needs a wire first. The test game lets go at once.',
      ),
      btn('Wire it', () => wireFrom(p)),
      l.length > 0 &&
        btn('Take its wires away', () =>
          edit('Take wires away', (e) => {
            for (const t of l) e.wire(p, t, false);
          }),
        ),
    );
  }
  if (isPortal(q.c)) {
    const to = exitOf(m, k);
    out.push(
      h('p', {}, to ? 'Goes to ' : 'It leads nowhere yet.', to && place(to)),
      number(
        'Rest',
        (m.j.portals?.[k]?.cooldown ?? 0) / 1000,
        { step: 0.5 },
        (v) =>
          json('Portal', (j) => {
            ((j.portals ??= {})[k] ??= {}).cooldown = Math.round((v ?? 0) * 1000);
          }),
        'Seconds until it works again after a trip',
      ),
      btn('Join it to another', () => wireFrom(p)),
      to && btn('Take its exit away', () => edit('Portal', (e) => e.unlink(p))),
    );
  }
  const like = findLike(p);
  if (q.c !== '.' && q.c !== ' ')
    out.push(
      h(
        'p',
        { className: 'soft small' },
        `${like.length} on this map. `,
        btn('Show them', () => flash(like), { className: 'link' }),
      ),
      choice(
        'Change all to',
        '',
        [['', 'Pick a piece'], ...LIST.filter((z) => !z.thing && !z.auto && z.id !== q.id).map((z): [string, string] => [z.id, z.name])],
        (v) => {
          if (v) changeAll(q.id, v);
        },
      ),
    );
  return out;
}
function many(m: MapDoc, r: Rect): (Node | null | false)[] {
  const n = new Map<string, number>();
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      const q = pieceAt(m, x, y);
      if (q) n.set(q.id, (n.get(q.id) ?? 0) + 1);
    }
  return [
    h('h3', {}, `${r.w} by ${r.h} tiles`),
    h(
      'ul',
      { className: 'counts' },
      ...[...n]
        .sort((a, b) => b[1] - a[1])
        .map(([id, c]) => h('li', {}, picture(id, 18), BY_ID[id].name, h('span', { className: 'soft' }, String(c)))),
    ),
    h(
      'div',
      { className: 'row' },
      btn('Copy', () => void copy()),
      btn('Duplicate', duplicate),
      btn('Delete', () => remove()),
    ),
    h(
      'div',
      { className: 'row' },
      btn('Turn', () => turn('cw')),
      btn('Mirror', () => turn('fx')),
      btn('Flip', () => turn('fy')),
    ),
    btn('Keep it as a stamp', () => void newStamp()),
    btn('Cut the map to this size', () => {
      const c = { ...r };
      change(
        moved(m, c.w, c.h, (x, y) => [x - c.x, y - c.y]),
        'Cut to size',
      );
      set('picked', null);
    }),
  ];
}
const newStamp = async () => {
  const n = await askText('Keep as a stamp', 'Keep it', 'Stamp');
  if (n) {
    addStamp(n);
    set('pane', 'stamps');
  }
};

/* ---------- the map ---------- */
function mapPane(m: MapDoc): (Node | null | false)[] {
  const text = (label: string, k: 'name' | 'author', tip: string) => {
    const f = h('input', { value: String(m.j.info?.[k] ?? ''), maxLength: 60, 'aria-label': label });
    f.addEventListener('change', () => {
      if (k === 'author') store.setting('author', f.value.trim());
      json(label, (j) => {
        j.info = { ...j.info, [k]: f.value.trim() };
      });
    });
    return line(label, f, tip);
  };
  const from = based(m),
    side = (n: string, l: number, t: number, r: number, b: number) =>
      h(
        'div',
        { className: 'line' },
        h('span', {}, n),
        btn('+', () => resize(l, t, r, b), { 'aria-label': `One more, ${n.toLowerCase()}` }),
        btn('\u2212', () => resize(-l, -t, -r, -b), { 'aria-label': `One less, ${n.toLowerCase()}` }),
      );
  const w = h('input', { type: 'number', value: String(m.w), min: '5', max: '200', 'aria-label': 'Width' }),
    hh = h('input', { type: 'number', value: String(m.h), min: '5', max: '200', 'aria-label': 'Height' });
  const go = () => {
    const dw = Math.round(Number(w.value)) - m.w,
      dh = Math.round(Number(hh.value)) - m.h,
      l = Math.trunc(dw / 2),
      t = Math.trunc(dh / 2);
    if (dw || dh) resize(l, t, dw - l, dh - t);
  };
  const less = notInGame(m);
  return [
    text('Name', 'name', 'The name map sites show'),
    text('Made by', 'author', "The name map sites show as the map's maker"),
    h(
      'label',
      { className: 'line', title: "Balls fall down, as in the game's gravity mode" },
      h('span', {}, 'Gravity map'),
      h('input', {
        type: 'checkbox',
        checked: /grav/i.test(String(m.j.info?.gameMode ?? '')),
        onchange: (e: Event) => {
          const on = (e.target as HTMLInputElement).checked;
          json('Gravity', (j) => {
            j.info = { ...j.info, gameMode: on ? 'gravity' : 'normal' };
          });
        },
      }),
    ),
    !!less && h('p', { className: 'note small' }, less),
    from && h('p', { className: 'soft small' }, `Based on ${said(from)}.`),
    h('h3', {}, 'Size'),
    h(
      'label',
      { className: 'line', title: 'Off: the size you set by hand stays, and the map only grows' },
      h('span', {}, 'Cut off empty edges'),
      h('input', { type: 'checkbox', checked: !sizeHeld(), onchange: () => holdSize(!sizeHeld()) }),
    ),
    h('p', { className: 'soft small' }, `${m.w} by ${m.h} tiles. Draw past an edge and the map grows.${sizeHeld() ? '' : ' Empty edges go when you test, play or save.'}`),
    h('div', { className: 'row' }, w, h('span', {}, '\u00d7'), hh, btn('Change', go)),
    side('At the left', 1, 0, 0, 0),
    side('At the top', 0, 1, 0, 0),
    side('At the right', 0, 0, 1, 0),
    side('At the bottom', 0, 0, 0, 1),
    btn('Trim empty space', trim),
    h('h3', {}, 'What balls may roll on'),
    h(
      'p',
      { className: 'soft small' },
      `${m.t.replace(/[ #]/g, '').length} tiles of floor, ${m.t.replace(/[^#7913]/g, '').length} of wall.`,
    ),
  ];
}

/* ---------- stamps ---------- */
function small(m: MapDoc, w: number, hh: number) {
  const c = h('canvas', { width: w, height: hh }),
    s = Math.min(w / m.w, hh / m.h),
    t = new Tiles().draw(m, Math.max(2, Math.ceil(s)));
  c.getContext('2d')!.drawImage(t, (w - m.w * s) / 2, (hh - m.h * s) / 2, m.w * s, m.h * s);
  return c;
}
export { small as thumbnail, mapPicture };
const stampPane = (): (Node | null | false)[] => {
  const l = stamps();
  return [
    h('p', { className: 'soft small' }, 'A stamp is a part of a map you keep, for this map and all others. Pick an area first.'),
    btn('Keep the picked area', () => void newStamp(), { disabled: !state.picked }),
    h(
      'div',
      { className: 'stamps' },
      ...l.map((s, i) =>
        h(
          'div',
          {},
          h(
            'button',
            { type: 'button', title: `Put "${s.name}" on the map`, onclick: () => useStamp(s) },
            small(s.map, 110, 80),
            h('span', {}, s.name),
          ),
          h(
            'button',
            { type: 'button', className: 'plain x', 'aria-label': `Delete the stamp ${s.name}`, onclick: () => dropStamp(i) },
            icon('close', 13),
          ),
        ),
      ),
    ),
  ];
};

/* ---------- checks and bots ---------- */
const SIDES: Record<string, string> = { tb: 'Copy the top half down', down: 'Copy the upper right over', up: 'Copy the upper left over' };
function mend(n: Note) {
  const m = map();
  if (n.fix!.id === 'wire') {
    flash(n.cells);
    wireFrom(n.cells[0]);
  }
  if (n.fix!.id === 'gates')
    edit('Wire the rest', (e) => {
      for (const p of n.cells) for (const q of gateGroup(m, ...p)) for (const b of buttonsOf(m, ...q)) e.wire(unkey(b), p, true);
    });
  if (n.fix!.id === 'mirror') {
    const s = symmetryOf(m);
    if (s) makeSymmetric(s.sym);
  }
}
function checkPane(m: MapDoc): (Node | null | false)[] {
  const l = check(m),
    bad = l.some((n) => n.level === 'bad'),
    n = bots.results.length,
    sum = (f: (r: (typeof bots.results)[0]) => number) => bots.results.reduce((a, r) => a + f(r), 0),
    per = (v: number) => (v / n).toFixed(1);
  const [red, blue, pops] = [sum((r) => r.red), sum((r) => r.blue), sum((r) => r.pops.length)],
    less = notInGame(m),
    rows: [string, string][] = n
      ? [
          ['Captures a game', per(red + blue)],
          ['Red, blue', `${per(red)}, ${per(blue)}`],
          ['Flags taken a game', per(sum((r) => r.grabs))],
          ['Pops a game', per(pops)],
        ]
      : [];
  const cold: P[] =
    n && !bots.left && bots.of === m
      ? bots.results[0].heat.flatMap((_, i): P[] =>
          '.,'.includes(m.t[i]) && !sum((r) => r.heat[i]) ? [[i % m.w, Math.floor(i / m.w)]] : [],
        )
      : [];
  return [
    h(
      'p',
      { className: bad ? 'note' : 'note good' },
      bad ? 'Mend the red ones first.' : l.length ? 'It can be played. These are hints.' : 'Nothing to mend. It can be played.',
    ),
    h(
      'ul',
      { className: 'checks' },
      ...l.map((q) =>
        h(
          'li',
          { className: q.level },
          h(
            'button',
            {
              type: 'button',
              className: 'link',
              disabled: !q.cells.length,
              title: q.cells.length ? 'Show it on the map' : '',
              onclick: () => flash(q.cells),
            },
            q.text,
          ),
          q.fix && btn(q.fix.id === 'mirror' ? (SIDES[symmetryOf(m)?.sym ?? ''] ?? 'Copy the left half over') : q.fix.name, () => mend(q)),
        ),
      ),
    ),
    h('h3', {}, 'Ten quick games by bots'),
    !!less && h('p', { className: 'note small' }, less),
    h(
      'div',
      { className: 'row' },
      h(
        'select',
        {
          'aria-label': 'Players on a side',
          onchange: (e: Event) => {
            bots.size = Number((e.target as HTMLSelectElement).value);
          },
        },
        ...[1, 2, 3, 4].map((v) => h('option', { value: String(v), selected: v === bots.size }, `${v} on a side`)),
      ),
      btn(bots.left ? 'Stop' : n ? 'Play ten more' : 'Play', () => (bots.left ? stopBots() : runBots())),
    ),
    h('p', { className: 'soft small' }, 'The bots of this game are simple and all play equally well.'),
    bots.left > 0 && h('p', {}, `${n} of 10 games done.`),
    n > 0 && h('table', {}, ...rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))),
    n >= 10 && !red && !blue && h('p', {}, 'Nobody scored. The way home may be too long or too guarded, or a flag can not be reached.'),
    n >= 10 &&
      Math.max(red, blue) > 6 &&
      Math.max(red, blue) > 2.2 * Math.max(1, Math.min(red, blue)) &&
      h('p', {}, `${red > blue ? 'Red' : 'Blue'} scored much more, so the sides may not be fair.`),
    cold.length > 25 && btn(`Bots never rolled over ${cold.length} floor tiles. Show them.`, () => flash(cold), { className: 'link' }),
    n > 0 && bots.of !== m && h('p', { className: 'soft small' }, 'You changed the map after these games.'),
    !!bots.trouble && h('p', { className: 'note' }, bots.trouble),
  ];
}
const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60
    ? 'just now'
    : s < 3600
      ? `${Math.round(s / 60)} min ago`
      : s < 86400
        ? `${Math.round(s / 3600)} h ago`
        : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const historyPane = (): (Node | null | false)[] => [
  h('p', { className: 'soft small' }, 'Press a step to go back to the map before it. Redo brings the steps again.'),
  h(
    'ol',
    { className: 'steps', reversed: true },
    ...tab()
      .undo.map((s, i) =>
        h(
          'li',
          {},
          btn(`Before "${s.name}"`, () => backTo(i), { className: 'link' }),
          h('span', { className: 'soft small' }, ` ${ago(s.at)}`),
        ),
      )
      .reverse()
      .slice(0, 100),
  ),
  !tab().undo.length && h('p', { className: 'soft' }, 'No steps yet.'),
  h('h3', {}, 'Earlier versions'),
  h(
    'p',
    { className: 'soft small' },
    'One for each ten minutes of drawing, also from earlier visits. An earlier version opens as one step you can undo.',
  ),
  h(
    'div',
    { className: 'stamps' },
    ...store
      .versions(tab().id)
      .reverse()
      .map((v) =>
        h(
          'div',
          {},
          h(
            'button',
            { type: 'button', title: 'Go back to this version', onclick: () => change(v.map, 'Earlier version') },
            small(v.map, 110, 80),
            h('span', {}, ago(v.at)),
          ),
        ),
      ),
  ),
];

/* ---------- the outliner ---------- */
const KINDS: [Kind, string][] = [
  ['walls', 'Walls'],
  ['pieces', 'Pieces'],
  ['flags', 'Flags and spawns'],
  ['wires', 'Wires'],
];
const opened = new Set<string>(['pieces']);
const filter = h('input', { type: 'search', placeholder: 'Filter', 'aria-label': 'Filter the outliner' }),
  tree = h('div', { className: 'tree' });
outline.append(h('div', { className: 'row' }, h('b', {}, 'Outliner'), filter), tree);
filter.addEventListener('input', () => drawTree());
function drawTree() {
  const m = map(),
    by = new Map<Kind, Map<string, P[]>>(KINDS.map(([k]) => [k, new Map()])),
    words = filter.value.trim().toLowerCase();
  const add = (k: Kind, name: string, p: P) => {
    const l = by.get(k)!;
    if (!l.has(name)) l.set(name, []);
    l.get(name)!.push(p);
  };
  for (let i = 0; i < m.t.length; i++) {
    const k = kindOf(m.t[i]),
      p: P = [i % m.w, Math.floor(i / m.w)];
    if (k) add(k, pieceAt(m, ...p)?.name ?? 'Unknown', p);
  }
  for (const t of ['red', 'blue'] as const)
    for (const s of spawnsOf(m, t)) add('flags', BY_ID[t === 'red' ? 'spawnRed' : 'spawnBlue'].name, [s.x, s.y]);
  for (const b of m.j.marsballs ?? []) add('pieces', 'Marsball', [b.x, b.y]);
  for (const k of Object.keys(m.j.switches ?? {})) if (at(m, ...unkey(k)) === 'x') add('wires', 'Button with wires', unkey(k));
  const flip = (s: Set<Kind>, k: Kind, name: 'hidden' | 'locked') => () => {
    const n = new Set(s);
    if (!n.delete(k)) n.add(k);
    set(name, n);
  };
  fill(
    tree,
    ...KINDS.flatMap(([k, name]) => {
      const l = [...by.get(k)!].filter(([n]) => !words || n.toLowerCase().includes(words)).sort((a, b) => a[0].localeCompare(b[0])),
        hid = state.hidden.has(k),
        shut = state.locked.has(k),
        all = l.reduce((a, [, p]) => a + p.length, 0),
        open = opened.has(k) || !!words;
      return [
        h(
          'div',
          { className: 'kind' },
          h(
            'button',
            {
              type: 'button',
              className: 'plain grow',
              'aria-expanded': String(open),
              onclick: () => {
                if (!opened.delete(k)) opened.add(k);
                drawTree();
              },
            },
            open ? '\u25be ' : '\u25b8 ',
            name,
          ),
          h('span', { className: 'soft' }, String(all)),
          h(
            'button',
            {
              type: 'button',
              className: 'plain',
              'aria-pressed': String(hid),
              'aria-label': `${hid ? 'Show' : 'Hide'} ${name.toLowerCase()}`,
              title: hid ? 'Show' : 'Hide while you draw',
              onclick: flip(state.hidden, k, 'hidden'),
            },
            icon(hid ? 'shut' : 'eye', 15),
          ),
          k !== 'wires' &&
            h(
              'button',
              {
                type: 'button',
                className: 'plain',
                'aria-pressed': String(shut),
                'aria-label': `${shut ? 'Unlock' : 'Lock'} ${name.toLowerCase()}`,
                title: shut ? 'Unlock' : 'Lock: the tools leave them alone',
                onclick: flip(state.locked, k, 'locked'),
              },
              icon(shut ? 'lock' : 'open', 15),
            ),
        ),
        ...(open
          ? l.map(([n, p]) =>
              h(
                'button',
                {
                  type: 'button',
                  className: 'plain leaf',
                  title: 'Show them on the map',
                  onclick: () => {
                    flash(p);
                    if (p.length === 1) {
                      set('picked', { x: p[0][0], y: p[0][1], w: 1, h: 1 });
                      set('pane', 'picked');
                    }
                  },
                },
                h('span', {}, n),
                h('span', { className: 'soft' }, String(p.length)),
              ),
            )
          : []),
      ];
    }),
  );
}

/* ---------- the small map ---------- */
const corner = h('canvas', { className: 'small-map', width: 170, height: 100, title: 'Click to go there' });
stage.append(corner);
const tiles = new Tiles();
const spot = () => {
  const m = map(),
    s = Math.min(corner.width / m.w, corner.height / m.h);
  return { s, x: (corner.width - m.w * s) / 2, y: (corner.height - m.h * s) / 2 };
};
corner.addEventListener('pointerdown', (e) => {
  const r = corner.getBoundingClientRect(),
    o = spot();
  center((((e.clientX - r.left) / r.width) * corner.width - o.x) / o.s, (((e.clientY - r.top) / r.height) * corner.height - o.y) / o.s);
});
function drawCorner() {
  const m = map(),
    v = size(),
    whole = view.x >= 0 && view.y >= 0 && view.x + m.w * view.scale <= v.w && view.y + m.h * view.scale <= v.h;
  corner.hidden = !state.smallMap || whole;
  if (corner.hidden) return;
  const g = corner.getContext('2d')!,
    o = spot();
  g.clearRect(0, 0, corner.width, corner.height);
  g.drawImage(tiles.draw(m, 4), o.x, o.y, m.w * o.s, m.h * o.s);
  g.strokeStyle = '#ffd23f';
  g.lineWidth = 1.5;
  g.strokeRect(o.x + (-view.x / view.scale) * o.s, o.y + (-view.y / view.scale) * o.s, (v.w / view.scale) * o.s, (v.h / view.scale) * o.s);
}

/* ---------- drawing them again ---------- */
/* maps by number, so that a pane knows whether the map is another one */
const ids = new WeakMap<MapDoc, number>();
let last = 0,
  treeOf: MapDoc | null = null;
const idOf = (m: MapDoc) => ids.get(m) ?? (ids.set(m, ++last), last);
const drawHead = drawnFor(() =>
  fill(
    head,
    ...PANES.map(([id, i, name]) =>
      h(
        'button',
        {
          type: 'button',
          className: 'plain',
          'aria-pressed': String(state.pane === id),
          'aria-label': name,
          title: name,
          onclick: () => set('pane', id),
        },
        icon(i),
      ),
    ),
  ),
);
const drawBody = drawnFor(() => {
  const m = map(),
    r = state.picked,
    name = PANES.find((p) => p[0] === state.pane)![2],
    where = body.scrollTop;
  const kids =
    state.pane === 'map'
      ? mapPane(m)
      : state.pane === 'stamps'
        ? stampPane()
        : state.pane === 'checks'
          ? checkPane(m)
          : state.pane === 'history'
            ? historyPane()
            : !r
              ? [
                  h(
                    'p',
                    { className: 'soft' },
                    'Nothing is picked. Take the Pointer and click something on the map: a gate shows its button here, a portal its exit.',
                  ),
                ]
              : r.w * r.h === 1
                ? one(m, [r.x, r.y])
                : many(m, r);
  fill(body, h('h2', {}, name), ...kids);
  body.scrollTop = where;
});
let lateBody = 0;
onChange((w) => {
  drawHead(state.pane);
  const show = () =>
    drawBody(state.pane, state.picked, sizeHeld(), idOf(map()), bots.results.length, bots.left, bots.trouble, store.setting('stamps')?.length);
  /* in the middle of a stroke the lists wait a moment, so drawing stays quick */
  clearTimeout(lateBody);
  if (w.map && !w.tab) lateBody = window.setTimeout(show, 120);
  else show();
  if (map() !== treeOf || !w.map) {
    const m = map();
    if (m !== treeOf) {
      treeOf = m;
      setTimeout(() => {
        if (map() === m) drawTree();
      }, 150);
    }
  }
  drawLocks([...state.hidden], [...state.locked]);
  drawCorner();
});
const drawLocks = drawnFor(() => drawTree());
