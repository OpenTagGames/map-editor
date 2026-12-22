/* The classic pair: a PNG with one pixel a tile and a JSON. Read and written here without the browser's own pictures,
   so a color never changes by a shade. */
import { crc32 } from './zip';
import { BY_C, PIECES } from '../map/pieces';
import { SIDE_MAX, type MapDoc, type From, type PairJson } from '../map/map';

const RGB_OF = new Map<string, string>();
for (const p of PIECES) if (p.c) RGB_OF.set(p.rgb.join(), p.c);
/* a hand painted picture: a color a few shades off is that tile */
function near(r: number, g: number, b: number): string | null {
  let best: string | null = null,
    d0 = 25;
  for (const p of PIECES) {
    if (!p.c) continue;
    const d = Math.abs(r - p.rgb[0]) + Math.abs(g - p.rgb[1]) + Math.abs(b - p.rgb[2]);
    if (d < d0) {
      d0 = d;
      best = p.c;
    }
  }
  return best;
}
export interface Picture {
  w: number;
  h: number;
  rgba: Uint8Array;
}

export function fromPair(pic: Picture, j: PairJson | null, name = 'Untitled'): { map: MapDoc; notes: string[] } {
  const notes: string[] = [],
    odd: Record<number, readonly number[]> = {},
    strange = new Set<string>();
  let t = '',
    off = 0;
  for (let i = 0; i < pic.w * pic.h; i++) {
    const [r, g, b, a] = pic.rgba.subarray(i * 4, i * 4 + 4);
    const known = a === 255 ? RGB_OF.get(`${r},${g},${b}`) : undefined;
    if (known) {
      t += known;
      continue;
    }
    odd[i] = [r, g, b, a];
    const n = a < 128 ? ' ' : near(r, g, b);
    if (n) off++;
    else strange.add(`${r},${g},${b}`);
    t += n ?? '#';
  }
  if (off) notes.push(`${off} ${off === 1 ? 'pixel was' : 'pixels were'} a shade off a known color and read as the nearest piece.`);
  if (strange.size)
    notes.push(
      `The picture has ${strange.size} unknown ${strange.size === 1 ? 'color' : 'colors'}, shown here as wall. They stay as they were in the file until you draw over them.`,
    );
  if (!j)
    notes.push('No JSON came with the picture, so gates, buttons and portals have no settings yet. Drop the JSON on the page to add them.');
  return {
    map: {
      w: pic.w,
      h: pic.h,
      t,
      odd,
      j: j ?? { info: { name, author: '' }, switches: {}, fields: {}, portals: {}, spawnPoints: { red: [], blue: [] }, marsballs: [] },
    },
    notes,
  };
}
export function toPicture(d: MapDoc): Picture {
  const rgba = new Uint8Array(d.w * d.h * 4);
  for (let i = 0; i < d.t.length; i++) {
    const o = d.odd[i];
    rgba.set(o ?? [...(BY_C[d.t[i]] ?? BY_C['#']).rgb, 255], i * 4);
  }
  return { w: d.w, h: d.h, rgba };
}
export const jsonText = (j: PairJson) => JSON.stringify(j, null, 4) + '\n';
/* what the map sites ask for: a name and an author are never missing */
export function withNames(j: PairJson): PairJson {
  const name = String(j.info?.name ?? '').trim(),
    author = String(j.info?.author ?? '').trim();
  return name && author ? j : { ...j, info: { ...j.info, name: name || 'Untitled', author: author || 'Unknown' } };
}

/* ---------- PNG ---------- */
const pipe = async (data: Uint8Array, s: { readable: ReadableStream; writable: WritableStream }) =>
  new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(s as ReadableWritablePair)).arrayBuffer());
export const deflate = (d: Uint8Array, kind: CompressionFormat = 'deflate') => pipe(d, new CompressionStream(kind));
export const inflate = (d: Uint8Array, kind: CompressionFormat = 'deflate') => pipe(d, new DecompressionStream(kind));

export async function writePng(p: Picture): Promise<Uint8Array> {
  let clear = false;
  for (let i = 3; i < p.rgba.length; i += 4) if (p.rgba[i] !== 255) clear = true;
  const ch = clear ? 4 : 3,
    raw = new Uint8Array(p.h * (p.w * ch + 1));
  for (let y = 0, o = 0; y < p.h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < p.w; x++) for (let k = 0; k < ch; k++) raw[o++] = p.rgba[(y * p.w + x) * 4 + k];
  }
  const head = new Uint8Array(13),
    hv = new DataView(head.buffer);
  hv.setUint32(0, p.w);
  hv.setUint32(4, p.h);
  head[8] = 8;
  head[9] = clear ? 6 : 2;
  const chunk = (type: string, data: Uint8Array) => {
    const c = new Uint8Array(12 + data.length),
      v = new DataView(c.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
    c.set(data, 8);
    v.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length)));
    return c;
  };
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', await deflate(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, q) => n + q.length, 0));
  parts.reduce((n, q) => (out.set(q, n), n + q.length), 0);
  return out;
}

export async function readPng(b: Uint8Array): Promise<Picture> {
  if (b[0] !== 137 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) throw new Error('This is not a PNG picture.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8,
    w = 0,
    h = 0,
    depth = 0,
    type = 0,
    lace = 0,
    plte: Uint8Array | null = null,
    trns: Uint8Array | null = null;
  const parts: Uint8Array[] = [];
  while (p + 8 <= b.length) {
    const n = v.getUint32(p),
      kind = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]),
      d = b.subarray(p + 8, p + 8 + n);
    if (kind === 'IHDR') {
      w = v.getUint32(p + 8);
      h = v.getUint32(p + 12);
      depth = d[8];
      type = d[9];
      lace = d[12];
    } else if (kind === 'PLTE') plte = d;
    else if (kind === 'tRNS') trns = d;
    else if (kind === 'IDAT') parts.push(d);
    else if (kind === 'IEND') break;
    p += 12 + n;
  }
  if (!w || !h || !parts.length) throw new Error('This PNG is broken.');
  if (w > SIDE_MAX || h > SIDE_MAX)
    throw new Error(
      `This picture is ${w} by ${h}. A map has one pixel a tile and is at most ${SIDE_MAX} by ${SIDE_MAX}, so this looks like a picture of a map, not the map file.`,
    );
  if (lace) throw new Error('This PNG is interlaced. Save it again without interlacing.');
  const all = new Uint8Array(parts.reduce((n, q) => n + q.length, 0));
  parts.reduce((n, q) => (all.set(q, n), n + q.length), 0);
  const raw = await inflate(all);
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  const bpp = Math.max(1, (ch * depth) / 8),
    stride = Math.ceil((w * ch * depth) / 8),
    px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[y * stride + i - bpp] : 0,
        u = y ? px[(y - 1) * stride + i] : 0,
        c = y && i >= bpp ? px[(y - 1) * stride + i - bpp] : 0;
      let s = raw[y * (stride + 1) + 1 + i];
      if (f === 1) s += a;
      else if (f === 2) s += u;
      else if (f === 3) s += (a + u) >> 1;
      else if (f === 4) {
        const q = a + u - c,
          pa = Math.abs(q - a),
          pb = Math.abs(q - u),
          pc = Math.abs(q - c);
        s += pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      px[y * stride + i] = s;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  const sample = (y: number, i: number) => {
    if (depth === 8) return px[y * stride + i];
    if (depth === 16) return px[y * stride + i * 2];
    const bit = i * depth;
    return (px[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  const scale = depth < 8 && type !== 3 ? 255 / ((1 << depth) - 1) : 1;
  /* one color of a picture without alpha can stand for "clear" */
  const key16 = trns && type !== 3 ? new DataView(trns.buffer, trns.byteOffset, trns.byteLength) : null;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (type === 3) {
        const k = sample(y, x);
        rgba[o] = plte![k * 3];
        rgba[o + 1] = plte![k * 3 + 1];
        rgba[o + 2] = plte![k * 3 + 2];
        rgba[o + 3] = trns && k < trns.length ? trns[k] : 255;
        continue;
      }
      const s = (k: number) => Math.round(sample(y, x * ch + k) * scale);
      if (type === 0 || type === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = s(0);
        rgba[o + 3] = type === 4 ? s(1) : 255;
      } else {
        rgba[o] = s(0);
        rgba[o + 1] = s(1);
        rgba[o + 2] = s(2);
        rgba[o + 3] = type === 6 ? s(3) : 255;
      }
      if (
        key16 &&
        depth <= 8 &&
        (type === 0
          ? sample(y, x) === key16.getUint16(0)
          : type === 2 && s(0) === key16.getUint16(0) && s(1) === key16.getUint16(2) && s(2) === key16.getUint16(4))
      )
        rgba[o + 3] = 0;
    }
  return { w, h, rgba };
}

/* ---------- the whole map in a link ---------- */
export const b64 = (b: Uint8Array) => {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function toLink(d: MapDoc): Promise<string> {
  return (
    '1' +
    b64(await deflate(new TextEncoder().encode(JSON.stringify([d.w, d.h, d.t, d.odd, d.j, ...(d.from ? [d.from] : [])])), 'deflate-raw'))
  );
}
export async function fromLink(s: string): Promise<MapDoc> {
  if (s[0] !== '1') throw new Error('This link was made by a newer editor.');
  const [w, h, t, odd, j, from] = JSON.parse(new TextDecoder().decode(await inflate(unb64(s.slice(1)), 'deflate-raw'))) as [
    number,
    number,
    string,
    MapDoc['odd'],
    PairJson,
    From?,
  ];
  return checked({ w, h, t, odd, j, from });
}
/* a map from outside (a link, a stored draft) has the shape of one */
export function checked(d: MapDoc): MapDoc {
  const ok =
    d &&
    Number.isInteger(d.w) &&
    Number.isInteger(d.h) &&
    d.w > 0 &&
    d.h > 0 &&
    d.w <= SIDE_MAX &&
    d.h <= SIDE_MAX &&
    typeof d.t === 'string' &&
    d.t.length === d.w * d.h &&
    d.j &&
    typeof d.j === 'object' &&
    !Array.isArray(d.j);
  if (!ok) throw new Error('This does not hold a whole map.');
  const f = d.from,
    from =
      f && typeof f === 'object' && typeof f.mark === 'string'
        ? {
            name: String(f.name).slice(0, 150),
            author: String(f.author ?? '').slice(0, 150),
            ...(Number.isInteger(f.id) && { id: f.id }),
            mark: f.mark.slice(0, 12),
          }
        : null;
  /* a character no piece has becomes floor */
  const t = [...d.t].map((c) => (BY_C[c] ? c : '.')).join('');
  return { w: d.w, h: d.h, t, odd: d.odd ?? {}, j: d.j, ...(from && { from }) };
}
