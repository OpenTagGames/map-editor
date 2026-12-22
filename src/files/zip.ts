/* A tiny store-only zip writer (no compression): local file headers, CRC32, central directory. Also the CRC32 that
   PNG chunks use, and a small reader (zipList, zipRead: stored and deflated entries, through DecompressionStream).
   Runs in the browser and in Node. */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/* DOS date and time for the headers */
function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function zipStore(entries: ZipEntry[], when = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dosTime(when);
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const local = new Uint8Array(30 + name.length);
    const v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true); /* local file header */
    v.setUint16(4, 20, true); /* version needed: 2.0 */
    v.setUint16(6, 0x0800, true); /* flags: names are UTF-8 */
    v.setUint16(8, 0, true); /* method: stored */
    v.setUint16(10, time, true);
    v.setUint16(12, date, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, e.data.length, true);
    v.setUint32(22, e.data.length, true);
    v.setUint16(26, name.length, true);
    local.set(name, 30);
    const dir = new Uint8Array(46 + name.length);
    const w = new DataView(dir.buffer);
    w.setUint32(0, 0x02014b50, true); /* central directory header */
    w.setUint16(4, 20, true); /* made by */
    w.setUint16(6, 20, true);
    w.setUint16(8, 0x0800, true);
    w.setUint16(10, 0, true);
    w.setUint16(12, time, true);
    w.setUint16(14, date, true);
    w.setUint32(16, crc, true);
    w.setUint32(20, e.data.length, true);
    w.setUint32(24, e.data.length, true);
    w.setUint16(28, name.length, true);
    w.setUint32(42, offset, true); /* where its local header starts */
    dir.set(name, 46);
    parts.push(local, e.data);
    central.push(dir);
    offset += local.length + e.data.length;
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const z = new DataView(end.buffer);
  z.setUint32(0, 0x06054b50, true); /* end of central directory */
  z.setUint16(8, entries.length, true);
  z.setUint16(10, entries.length, true);
  z.setUint32(12, dirSize, true);
  z.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

/* ---------- reading ---------- */

export interface ZipItem {
  /* the path as the archive names it (UTF-8, or Latin-1 for old archives without the UTF-8 flag) */
  name: string;
  size: number;
  csize: number;
  method: number;
  crc: number;
  /* where its local header starts */
  at: number;
  dir: boolean;
  encrypted: boolean;
  symlink: boolean;
}

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
function nameOf(b: Uint8Array, utf8: boolean) {
  if (utf8) return new TextDecoder().decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return latin1(b);
  }
}

/* The archive's entries from its central directory, at most `max` of them (more: true when it has others). Throws
   when it isn't a zip it can read. */
export function zipList(buf: Uint8Array, max: number): { items: ZipItem[]; more: boolean } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let end = -1;
  for (let p = buf.length - 22; p >= Math.max(0, buf.length - 22 - 65_535); p--) {
    if (dv.getUint32(p, true) === 0x06054b50) {
      end = p;
      break;
    }
  }
  if (end < 0) throw new Error('That is not a zip file.');
  const count = dv.getUint16(end + 10, true),
    dirSize = dv.getUint32(end + 12, true),
    dirAt = dv.getUint32(end + 16, true);
  if (count === 0xffff || dirAt === 0xffffffff || dirSize === 0xffffffff)
    throw new Error('Zip64 archives are not supported. Zip it again with fewer or smaller files.');
  if (dirAt + dirSize > end) throw new Error('The zip file is damaged.');
  const items: ZipItem[] = [];
  let p = dirAt;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('The zip file is damaged.');
    if (items.length >= max) return { items, more: true };
    const madeBy = dv.getUint16(p + 4, true),
      flags = dv.getUint16(p + 8, true),
      method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true),
      csize = dv.getUint32(p + 20, true),
      size = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true),
      xlen = dv.getUint16(p + 30, true),
      clen = dv.getUint16(p + 32, true);
    const attr = dv.getUint32(p + 38, true),
      at = dv.getUint32(p + 42, true);
    const name = nameOf(buf.subarray(p + 46, p + 46 + nlen), !!(flags & 0x800));
    /* (unix archives keep the file mode in the top half of the attributes: a symbolic link is 0o120000) */
    const symlink = madeBy >> 8 === 3 && ((attr >>> 16) & 0o170000) === 0o120000;
    items.push({ name, size, csize, method, crc, at, dir: name.endsWith('/') || name.endsWith('\\'), encrypted: !!(flags & 1), symlink });
    p += 46 + nlen + xlen + clen;
  }
  return { items, more: false };
}

/* At most `max` bytes out of a deflate stream; past that it stops and throws (a zip bomb ends there). */
async function inflateRaw(data: Uint8Array, max: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  const writing = (async () => {
    await w.write(data as Uint8Array<ArrayBuffer>);
    await w.close();
  })().catch(() => {});
  const parts: Uint8Array[] = [];
  let n = 0;
  const r = ds.readable.getReader();
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      n += value.length;
      if (n > max) throw new Error('too big');
      parts.push(value);
    }
  } finally {
    void r.cancel().catch(() => {});
    await writing;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const q of parts) {
    out.set(q, o);
    o += q.length;
  }
  return out;
}

/* One entry's bytes, at most `max` (whatever its header says), checked against its CRC. */
export async function zipRead(buf: Uint8Array, it: ZipItem, max: number): Promise<Uint8Array> {
  if (it.encrypted) throw new Error('it is password protected');
  if (it.size > max) throw new Error('too big');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (it.at + 30 > buf.length || dv.getUint32(it.at, true) !== 0x04034b50) throw new Error('damaged');
  const start = it.at + 30 + dv.getUint16(it.at + 26, true) + dv.getUint16(it.at + 28, true);
  if (start + it.csize > buf.length) throw new Error('damaged');
  const raw = buf.subarray(start, start + it.csize);
  let out: Uint8Array;
  if (it.method === 0) out = raw;
  else if (it.method === 8) {
    try {
      out = await inflateRaw(raw, Math.min(max, it.size));
    } catch (e) {
      throw new Error((e as Error).message === 'too big' ? 'too big' : 'damaged');
    }
  } else throw new Error('its compression is not supported');
  if (out.length !== it.size || crc32(out) !== it.crc) throw new Error('damaged');
  return out;
}
