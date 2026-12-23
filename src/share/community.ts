/* Maps from Fortunate Maps, the community's map site: open one by its number, address or name, and bring yours there.
   That site does not let another page read its files, so site/worker.js asks for them. Without it (a plain file server)
   the window says so, and everything else works. */
import { checked, fromPair, jsonText, readPng, toPicture, withNames, writePng } from '../files/pair';
import { links } from '../files/open';
import { based, marked, type MapDoc } from '../map/map';
import { check } from '../check/checks';
import { openTab, outgoing } from '../window/state';
import { btn, closeWindow, copyText, fill, give, h, openWindow, say } from '../window/dom';

const SITE = 'https://fortunatemaps.herokuapp.com';
/* a map number, from the number or any address of a map there */
export function mapNumber(s: string): string | null {
  const t = s.trim();
  if (/^#?\d{1,8}$/.test(t)) return t.replace('#', '');
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  if (u.hostname !== new URL(SITE).hostname) return null;
  return (
    /^\/(?:map|preview|test|png|json)\/(\d{1,8})(?:\.\w+)?\/?$/.exec(u.pathname)?.[1] ??
    /^\d{1,8}$/.exec(u.searchParams.get('mapid') ?? '')?.[0] ??
    null
  );
}
async function get(path: string): Promise<Record<string, unknown>> {
  let r: Response;
  try {
    r = await fetch(`./fm/${path}`);
  } catch {
    throw new Error('There is no connection. Try again, or drop the PNG and JSON of the map here.');
  }
  const v = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok || !v)
    throw new Error(
      String(v?.error ?? 'Opening by number does not work here. Save the PNG and JSON of the map there and drop them on this page.'),
    );
  return v;
}
async function fetchMap(id: string) {
  const v = (await get(`map/${id}`)) as { png: string; json: MapDoc['j'] | null; name: string; author: string };
  const r = fromPair(await readPng(Uint8Array.from(atob(v.png), (c) => c.charCodeAt(0))), v.json, v.name || `Map ${id}`),
    i = r.map.j.info ?? {};
  /* old files have no name inside: the site's page had it */
  const name = String(i.name || v.name || `Map ${id}`),
    author = String(i.author || v.author || '');
  return {
    map: marked(checked({ ...r.map, j: { ...r.map.j, info: { ...i, name, author } } }), { name, author, id: Number(id) }),
    notes: r.notes,
  };
}
async function openNumber(id: string) {
  if (!/^\d{1,8}$/.test(id)) throw new Error('This link has no map number in it.');
  say(`Opening map ${id} from Fortunate Maps.`);
  const { map: m, notes } = await fetchMap(id);
  openTab(m, { kept: false });
  say([`"${m.from!.name}" is open in a new tab.${m.from!.author ? ` It was made by ${m.from!.author}.` : ''}`, ...notes].join(' '));
}
links.f = openNumber;
export function openMaps(files: () => void) {
  const field = h('input', {
    type: 'search',
    placeholder: 'A name, a number or an address',
    'aria-label': 'Name, number or address of a map',
    maxLength: 200,
  });
  const list = h('div', { className: 'found' }),
    says = h('p', { className: 'soft', role: 'status' });
  let run = 0;
  const load = async (id: string) => {
    const mine = ++run;
    says.textContent = `Opening map ${id}.`;
    try {
      await openNumber(id);
      closeWindow();
    } catch (e) {
      if (mine === run) says.textContent = (e as Error).message;
    }
  };
  const find = async (q: string) => {
    const mine = ++run;
    says.textContent = 'Looking on Fortunate Maps.';
    try {
      const l = (await get(`find?q=${encodeURIComponent(q)}`)).maps as { id: number; name: string; author: string }[];
      if (mine !== run) return;
      l.sort((a, b) => Number(b.name.toLowerCase() === q.toLowerCase()) - Number(a.name.toLowerCase() === q.toLowerCase()));
      fill(
        list,
        ...l.map((m) =>
          h(
            'button',
            { type: 'button', onclick: () => void load(String(m.id)) },
            h('b', {}, m.name),
            h('span', { className: 'soft' }, `${m.author ? `by ${m.author}, ` : ''}number ${m.id}`),
          ),
        ),
      );
      says.textContent = l.length
        ? `${l.length} ${l.length === 1 ? 'map' : 'maps'} on Fortunate Maps. Press one to open it in a new tab.`
        : 'No map with this name there.';
    } catch (e) {
      if (mine === run) says.textContent = (e as Error).message;
    }
  };
  const go = () => {
    const n = mapNumber(field.value);
    if (n) void load(n);
    else if (/^https?:/.test(field.value)) says.textContent = 'This is not the address of a map on Fortunate Maps.';
    else if (field.value.trim()) void find(field.value.trim());
  };
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    }
  });
  openWindow(
    'Open a map',
    h(
      'div',
      { className: 'row' },
      btn(
        'Files from this computer',
        () => {
          closeWindow();
          files();
        },
        { className: 'main' },
      ),
      h('span', { className: 'soft' }, 'The PNG and the JSON together. You can also drop both anywhere on the page.'),
    ),
    h('h3', {}, 'From Fortunate Maps'),
    h('p', { className: 'soft' }, 'This part needs the internet: only what you type here is sent.'),
    h('div', { className: 'row' }, field, btn('Open or search', go)),
    says,
    list,
  );
  field.focus();
}
/* The list of maps with pictures: here if it was fetched with "npm run maps", else on its own site. */
export async function findMap() {
  const here = await fetch('./maps/index.html', { method: 'HEAD' }).then(
    (r) => r.ok && !!r.headers.get('content-type')?.includes('html'),
    () => false,
  );
  if (here) {
    location.href = './maps/index.html';
    return;
  }
  openWindow(
    'Find a map',
    h(
      'p',
      {},
      'The map finder shows more than 90,000 maps of the community, by name, maker or idea. It is a page of its own and is not in this copy of the editor.',
    ),
    h('p', { className: 'soft' }, 'To have it here, run "npm run maps" once in the project\'s folder and build again.'),
    h(
      'div',
      { className: 'row' },
      h(
        'a',
        { className: 'button main', href: 'https://opentaggames.github.io/map-finder/', target: '_blank', rel: 'noopener' },
        'Open the map finder',
      ),
    ),
  );
}

export const fileName = (m: MapDoc) =>
  String(m.j.info?.name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'map';
export const said = (b: { name: string; author: string }) => `"${b.name}"${b.author ? ` by ${b.author}` : ''}`;
export async function savePair(m: MapDoc) {
  const png = await writePng(toPicture(m)),
    json = jsonText(withNames(m.j)),
    f = fileName(m);
  give(png as BlobPart, `${f}.png`, 'image/png');
  /* two downloads at the same moment are one too many for some browsers */
  setTimeout(() => give(json, `${f}.json`, 'application/json'), 250);
}
export function sendOut() {
  const m = outgoing(),
    from = based(m),
    i = withNames(m.j).info!,
    f = fileName(m),
    bad = check(m).filter((n) => n.level === 'bad');
  /* its own editor remembers the map it was opened with, so a changed copy is listed there as made from it */
  const page = `${SITE}/map_editor/${from?.id ? `?mapid=${from.id}` : ''}`;
  openWindow(
    'Send it to Fortunate Maps',
    bad.length > 0 &&
      h(
        'p',
        { className: 'note' },
        `The check list still has ${bad.length === 1 ? 'a problem' : `${bad.length} problems`}: ${bad[0].text}`,
      ),
    (i.name === 'Untitled' || i.author === 'Unknown') &&
      h('p', { className: 'note' }, 'This map still needs a name and an author. Fill them in under Map on the right.'),
    h('p', {}, 'This saves the two files and opens the map page of Fortunate Maps. Nothing is sent until you press Upload there.'),
    h(
      'ol',
      {},
      h('li', {}, 'There, press Import, then PNG/JSON files.'),
      h('li', {}, `Drop ${f}.png and ${f}.json on their two boxes and press Import.`),
      h('li', {}, 'Press Export, then Fortunate Maps, then Upload.'),
    ),
    h('p', { className: 'soft' }, 'Sites that count played games know a map by its name and author, so give yours both.'),
    h(
      'div',
      { className: 'row' },
      btn(
        'Save the files and open the page',
        () => {
          window.open(page, '_blank', 'noopener,noreferrer');
          void savePair(m);
        },
        { className: 'main' },
      ),
      btn('Only save the files', () => void savePair(m)),
    ),
    from && h('p', {}, `This map is based on ${said(from)}. Say so in its description there.`),
    from &&
      h(
        'div',
        { className: 'row' },
        btn(
          'Copy that line',
          () => void copyText(`Based on ${said(from)}${from.id ? `, ${SITE}/map/${from.id}` : ''}`, 'The line is copied.'),
        ),
      ),
  );
}
