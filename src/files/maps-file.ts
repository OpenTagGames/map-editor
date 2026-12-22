/* All of somebody's maps in one file ("Save all my maps to a file", "Add maps from a file"): a plain zip with each map as
   a PNG with one pixel for each tile and a JSON of the same name, and one small index.json. Any site or program can read
   or write it.

     index.json   { "format": "classic-maps", "version": 1, "saved": "2026-12-22T16:00:00Z", "maps": [
                    { "file": "maps/001-my-map", "name": "My map", "author": "Me", "folder": "Ideas",
                      "changed": "2026-12-21T10:00:00Z", "basedOn": { "name": "Old", "author": "Ann", "id": 77 } } ] }
     maps/001-my-map.png, maps/001-my-map.json

   A file from outside is not trusted: how big it is, how many maps, every name and every size is checked before it is
   used, and one bad map is left out and named, without the others. A zip without an index is read by its pairs. */
import { zipList, zipRead, zipStore } from './zip';

export const MAPS_FILE = {
  zip: 64 * 1024 * 1024,
  maps: 1000,
  one: 1024 * 1024,
  all: 128 * 1024 * 1024,
  index: 2 * 1024 * 1024,
  text: 150,
} as const;
export interface BasedOn {
  name: string;
  author: string;
  id?: number;
}
export interface OutMap {
  name: string;
  author: string;
  png: Uint8Array;
  json: string;
  folder?: string;
  changed?: number;
  basedOn?: BasedOn;
}
export interface InMap {
  name: string;
  author: string;
  png: Uint8Array;
  json: Record<string, unknown> | null;
  folder: string;
  changed: number;
  basedOn: BasedOn | null;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'map';
export function writeMapsFile(maps: OutMap[], now = Date.now()): Uint8Array {
  const files: { name: string; data: Uint8Array }[] = [],
    enc = new TextEncoder();
  const list = maps.map((m, i) => {
    const file = `maps/${String(i + 1).padStart(3, '0')}-${slug(m.name)}`;
    files.push({ name: `${file}.png`, data: m.png }, { name: `${file}.json`, data: enc.encode(m.json) });
    return {
      file,
      name: m.name,
      author: m.author,
      ...(m.folder && { folder: m.folder }),
      ...(m.changed && { changed: new Date(m.changed).toISOString() }),
      ...(m.basedOn && { basedOn: m.basedOn }),
    };
  });
  return zipStore([
    {
      name: 'index.json',
      data: enc.encode(
        `${JSON.stringify({ format: 'classic-maps', version: 1, saved: new Date(now).toISOString(), maps: list }, null, 2)}\n`,
      ),
    },
    ...files,
  ]);
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
/* a name from outside: plain text on one line, not endless */
export const oneLine = (v: unknown, max: number = MAPS_FILE.text) =>
  typeof v === 'string' || typeof v === 'number'
    ? String(v)
        .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ')
        .trim()
        .slice(0, max)
    : '';
const parse = (b: Uint8Array): Record<string, unknown> | null => {
  try {
    return obj(JSON.parse(new TextDecoder().decode(b).replace(/^\ufeff/, '')));
  } catch {
    return null;
  }
};

export async function readMapsFile(buf: Uint8Array): Promise<{ maps: InMap[]; left: string[] }> {
  if (buf.length > MAPS_FILE.zip) throw new Error('This file is too big. A file of saved maps has at most 64 MB.');
  let items;
  try {
    items = zipList(buf, MAPS_FILE.maps * 2 + 20).items;
  } catch {
    throw new Error('This file is broken or is not a zip of maps.');
  }
  const at = new Map(items.filter((it) => !it.name.endsWith('/')).map((it) => [it.name, it] as const)),
    left: string[] = [];
  const idx = at.get('index.json'),
    index = idx ? parse(await zipRead(buf, idx, MAPS_FILE.index).catch(() => new Uint8Array())) : null;
  if (index && index.format === 'classic-maps' && Number(index.version) > 1)
    throw new Error('This file was saved by a newer editor. Load this page again and try once more.');
  const known = index?.format === 'classic-maps' && Array.isArray(index.maps) ? index.maps.map(obj) : null;
  /* without our index: every PNG is a map, by its own name */
  const rows =
    known ??
    [...at.keys()]
      .filter((n) => /\.png$/i.test(n) && !/(^|\/)(\.|__MACOSX)/.test(n))
      .map((n) => ({ file: n.replace(/\.png$/i, '') }) as Record<string, unknown>);
  if (!rows.length) throw new Error('There are no maps in this file.');
  if (rows.length > MAPS_FILE.maps) throw new Error('There are more than 1,000 maps in this file.');
  const maps: InMap[] = [],
    had = new Set<string>();
  let sum = 0;
  for (const r of rows) {
    const file = typeof r?.file === 'string' ? r.file : '',
      png = at.get(`${file}.png`) ?? at.get(`${file}.PNG`),
      js = at.get(`${file}.json`) ?? at.get(`${file}.JSON`),
      says = oneLine(r?.name) || oneLine(file.split('/').pop()) || 'A map';
    if (!png || had.has(file)) {
      left.push(says);
      continue;
    }
    had.add(file);
    try {
      const p = await zipRead(buf, png, MAPS_FILE.one),
        json = js ? parse(await zipRead(buf, js, MAPS_FILE.one)) : null;
      if ((sum += p.length + (js?.size ?? 0)) > MAPS_FILE.all)
        throw new RangeError('This file holds too much. Split it into smaller files.');
      const info = obj(json?.info),
        b = obj(r!.basedOn),
        t = Date.parse(String(r!.changed ?? ''));
      maps.push({
        name: oneLine(r!.name) || oneLine(info?.name) || says,
        author: oneLine(r!.author) || oneLine(info?.author),
        png: p,
        json,
        folder: oneLine(r!.folder, 60),
        changed: Number.isFinite(t) && t > 0 && t < 4e12 ? t : 0,
        basedOn:
          b && oneLine(b.name)
            ? {
                name: oneLine(b.name),
                author: oneLine(b.author),
                ...(Number.isInteger(b.id) && (b.id as number) > 0 && (b.id as number) < 1e9 && { id: b.id as number }),
              }
            : null,
      });
    } catch (e) {
      if (e instanceof RangeError) throw e;
      left.push(says);
    }
  }
  return { maps, left };
}
