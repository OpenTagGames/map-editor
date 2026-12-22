/* Maps that the first versions of this editor kept in the browser, brought over once. They are only read here: the old
   entries stay where they are. The older format had its own letters for gates and marsballs, and lists of wires,
   portals and spawn circles beside the tiles; the file a map came from lay in it as classicFile. */
import { diff, nothing, Board } from '../map/slots';
import { at, key, unkey, type MapDoc, type PairJson, type Spawn } from '../map/map';
import { isPortal } from '../map/pieces';
import { checked } from './pair';
import { load, rooms, save, setRoom, setTabs, setting, tabs } from './store';

interface Old {
  name: string;
  author?: string;
  tiles: string[];
  gravity?: unknown;
  links?: { button: number[]; targets: number[][] }[];
  portals?: number[][][];
  oneWay?: number[][][];
  spawnZones?: { team: number; x: number; y: number; r: number }[];
  buttonHold?: Record<string, number>;
  portalRest?: Record<string, number>;
  tileTeam?: Record<string, number>;
  classicFile?: { doc: MapDoc; from?: MapDoc['from'] };
}
const GATE: Record<string, string> = { g: 'off', k: 'on', h: 'red', j: 'blue' };

function plain(o: Old): MapDoc {
  const h = o.tiles.length,
    w = Math.max(...o.tiles.map((r) => r.length));
  const fields: PairJson['fields'] = {},
    portals: NonNullable<PairJson['portals']> = {},
    switches: NonNullable<PairJson['switches']> = {},
    marsballs: { x: number; y: number }[] = [];
  let t = '';
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = o.tiles[y][x] ?? ' ',
        k = key(x, y);
      if (GATE[c]) {
        fields[k] = { defaultState: GATE[c] };
        t += 'g';
      } else if (c === 'Q') {
        marsballs.push({ x, y });
        t += '.';
      } else if (c === 'p') {
        const rest = o.portalRest?.[k],
          team = o.tileTeam?.[k];
        portals[k] = rest === undefined ? {} : { cooldown: Math.round(rest * 1000) };
        t += team === 1 ? 'u' : team === 2 ? 'v' : 'p';
      } else t += c;
    }
  for (const l of o.links ?? []) {
    const k = key(l.button[0], l.button[1]),
      hold = o.buttonHold?.[k];
    (switches[k] ??= { toggle: [], ...(hold && { timer: hold }) }).toggle!.push(...l.targets.map(([x, y]) => ({ pos: { x, y } })));
  }
  const lead = (a: number[], b: number[]) => {
    const p = portals[key(a[0], a[1])];
    if (p) p.destination = { x: b[0], y: b[1] };
  };
  for (const [a, b] of [...(o.oneWay ?? [])].reverse()) lead(a, b);
  for (const [a, b] of o.portals ?? []) {
    lead(a, b);
    lead(b, a);
  }
  const circles = (team: number): Spawn[] =>
    (o.spawnZones ?? []).filter((z) => z.team === team).map((z) => ({ x: Math.round(z.x), y: Math.round(z.y), radius: z.r, weight: 1 }));
  const info = { name: o.name, author: o.author ?? '', gameMode: o.gravity ? 'gravity' : 'normal' };
  return { w, h, t, odd: {}, j: { info, switches, fields, portals, spawnPoints: { red: circles(1), blue: circles(2) }, marsballs } };
}

/* What the older format could not hold (potato flags, odd colors, unknown parts of the JSON, how often a spawn point is
   picked) is taken from the file the map came from, wherever the map was not changed there. */
export function fromOlder(o: Old): MapDoc {
  const now = checked(plain(o)),
    file = o.classicFile?.doc && checked(o.classicFile.doc),
    from = o.classicFile?.from ? { from: o.classicFile.from } : {};
  if (!file || file.w !== now.w || file.h !== now.h) return { ...now, ...from };
  const t = [...now.t].map((c, i) => ({ S: 'R', T: 'B', U: 'Y', ',': '.' })[file.t[i]] === c ? file.t[i] : c).join('');
  const odd = Object.fromEntries(Object.entries(file.odd).filter(([i]) => t[Number(i)] === file.t[Number(i)]));
  const { info, switches: _s, fields: _f, portals: _p, spawnPoints: _q, marsballs: _m, ...rest } = file.j;
  const j: PairJson = {
    ...rest,
    ...now.j,
    info: { ...info, ...now.j.info, gameMode: o.gravity ? 'gravity' : /grav/i.test(String(info?.gameMode)) ? 'normal' : info?.gameMode },
  };
  if (j.info!.gameMode === undefined) delete j.info!.gameMode;
  /* an open gate needs no entry, and many files have none */
  for (const [k, f] of Object.entries(j.fields ?? {}))
    if (f.defaultState === 'off' && at(file, ...unkey(k)) === 'g' && !file.j.fields?.[k]) delete j.fields![k];
  /* the old format cut names at 40 letters */
  for (const k of ['name', 'author'] as const) {
    const whole = String(info?.[k] ?? ''),
      short = whole.trim().slice(0, 40).trim();
    if (short && short === j.info![k]) j.info![k] = whole;
  }
  /* entries of the file for places without a button, a gate or a portal: the old format left them out */
  const kept = (k: string, piece: (c: string) => boolean) =>
    at(file, ...unkey(k)) === at(now, ...unkey(k)) && !piece(at(file, ...unkey(k)));
  for (const [k, v] of Object.entries(file.j.switches ?? {})) if (kept(k, (c) => c === 'x')) (j.switches ??= {})[k] = v;
  for (const [k, v] of Object.entries(file.j.fields ?? {})) if (kept(k, (c) => c === 'g')) (j.fields ??= {})[k] = v;
  for (const [k, v] of Object.entries(file.j.portals ?? {})) if (kept(k, isPortal)) (j.portals ??= {})[k] = v;
  for (const [k, v] of Object.entries(j.portals ?? {})) if (!Object.keys(v).length && !file.j.portals?.[k]) delete j.portals![k];
  for (const team of ['red', 'blue'] as const)
    for (const s of j.spawnPoints?.[team] ?? []) {
      const old = file.j.spawnPoints?.[team]?.find((q) => q.x === s.x && q.y === s.y);
      if (old && old.weight !== undefined) s.weight = old.weight;
      else if (old) delete s.weight;
    }
  for (const [k, s] of Object.entries(j.switches ?? {})) {
    const old = file.j.switches?.[k];
    if (old?.timer !== undefined && s.timer === undefined) s.timer = old.timer;
  }
  const map = { ...now, t, odd, j };
  /* nothing was changed: exactly the file */
  return nothing(diff(Board.of(file).doc(), Board.of(map).doc())) ? { ...file, ...from } : { ...map, ...from };
}

export function bringOver() {
  try {
    if (setting('brought') === '1') return;
    const every = Object.keys(localStorage),
      read = (k: string) => JSON.parse(localStorage.getItem(k) ?? 'null') as Record<string, never> | null;
    let whole = true;
    const take = (id: string, f: () => { map: MapDoc; at: number }) => {
      if (load(id)) return;
      try {
        const { map, at } = f();
        save(id, map, at);
      } catch {
        whole = false;
      }
    };
    for (const k of every) {
      if (k.startsWith('tb.edoc.l'))
        take(k.slice(9), () => {
          const v = read(k)!;
          return { map: fromOlder(v.def), at: Number(v.at) || Date.now() };
        });
      if (k.startsWith('ce.d.'))
        take(k.slice(5), () => {
          const v = read(k)!;
          return { map: checked(v.doc), at: Number(v.at) || Date.now() };
        });
    }
    for (const k of every)
      if (k.startsWith('ce.t.'))
        try {
          const v = read(k)!,
            map = v.def ? fromOlder(v.def) : checked(v.doc);
          if (!localStorage.getItem('map.gone.' + k.slice(5)))
            localStorage.setItem('map.gone.' + k.slice(5), JSON.stringify({ at: Number(v.at) || Date.now(), map }));
        } catch {
          /* a deleted map that can not be read stays deleted */
        }
    /* the rooms of shared maps had one more letter in front of the map's name */
    for (const [k, v] of Object.entries(rooms()))
      if (/^l/.test(k) && load(k.slice(1))) {
        setRoom(k.slice(1), v);
        setRoom(k, null);
      }
    const t = JSON.parse(sessionStorage.getItem('tb.etabs') ?? 'null') as { tabs?: { tid: string; k?: string }[]; active?: string } | null;
    const open = (t?.tabs ?? []).filter((q) => q.k && load(q.k.slice(1)));
    if (open.length && !tabs())
      setTabs({ open: open.map((q) => q.k!.slice(1)), at: (open.find((q) => q.tid === t!.active) ?? open[0]).k!.slice(1) });
    if (whole) setting('brought', '1');
  } catch {
    /* the browser keeps nothing: there is nothing to bring */
  }
}
