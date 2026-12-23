/* Files, links and pasted text: what comes in and what goes out. */
import { at, based, marked, unkey, type MapDoc, type PairJson } from '../map/map';
import { diff, nothing } from '../map/slots';
import { change, map, openTab, outgoing } from '../window/state';
import { closeWindow, copyText, give, h, say, wrong } from '../window/dom';
import { hasCopy, partFrom, pasteIt } from '../window/select';
import { readMapsFile, writeMapsFile } from './maps-file';
import { checked, fromLink, fromPair, jsonText, readPng, toLink, toPicture, withNames, writePng } from './pair';
import * as store from './store';

const stem = (f: string) => f.replace(/\.[^.]*$/, '');
const setName = (m: MapDoc, name: string): MapDoc => ({ ...m, j: { ...m.j, info: { ...m.j.info, name } } });

export async function take(files: File[]) {
  try {
    const zip = files.find((f) => /\.zip$/i.test(f.name));
    if (zip) return await addAll(zip);
    const pngs = files.filter((f) => /\.png$/i.test(f.name) || f.type === 'image/png'),
      jsons: { name: string; j: PairJson }[] = [];
    for (const f of files.filter((q) => !pngs.includes(q))) {
      let v: unknown;
      try {
        v = JSON.parse((await f.text()).replace(/^\ufeff/, ''));
      } catch {
        v = null;
      }
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${f.name} is not a map file. Open a PNG and its JSON.`);
      const whole = v as { editor?: string; doc?: MapDoc };
      if (whole.editor === 'classic-map' && whole.doc) {
        openTab(checked(whole.doc));
        say('The map is open in a new tab.');
        continue;
      }
      jsons.push({ name: stem(f.name), j: v as PairJson });
    }
    if (!pngs.length && jsons.length) {
      /* a JSON on its own goes to the map that is open, when it fits it */
      const m = map(),
        j = jsons[0].j;
      if (
        [...Object.keys(j.switches ?? {}), ...Object.keys(j.fields ?? {}), ...Object.keys(j.portals ?? {})]
          .map(unkey)
          .some((p) => !at(m, ...p))
      )
        throw new Error('This JSON belongs to another map. Open its PNG with it.');
      change(checked({ ...m, j }), 'JSON from a file');
      say('The JSON was added to this map.');
    }
    for (const f of pngs) {
      const name = stem(f.name),
        j = (jsons.find((q) => q.name === name) ?? (pngs.length === 1 ? jsons[0] : undefined))?.j ?? null;
      const { map: m, notes } = fromPair(await readPng(new Uint8Array(await f.arrayBuffer())), j, name === 'image' ? 'Untitled' : name),
        by = String(m.j.info?.author ?? '').trim();
      /* somebody else's map: a changed copy will say so */
      openTab(by && by !== store.setting('author') ? marked(m, { name: String(m.j.info?.name || name), author: by }) : m);
      say(['The map is open in a new tab.', ...notes].join(' '));
    }
  } catch (e) {
    wrong(e);
  }
}
const picker = h('input', {
  type: 'file',
  multiple: true,
  hidden: true,
  accept: '.png,.json,.zip,image/png,application/json,application/zip',
  onchange: () => {
    void take([...(picker.files ?? [])]);
    picker.value = '';
  },
});
document.body.append(picker);
export const pickFiles = () => picker.click();

/* ---------- all maps in one file, and back ---------- */
export async function saveAll() {
  try {
    const l = store.list();
    if (!l.length) return say('There are no maps yet. A map is kept from its first change.');
    const out = await Promise.all(
      l.map(async ({ name, map: m, at: changed }) => {
        const b = based(m);
        return {
          name,
          author: String(m.j.info?.author ?? ''),
          png: await writePng(toPicture(m)),
          json: jsonText(withNames(m.j)),
          changed,
          ...(b && { basedOn: { name: b.name, author: b.author ?? '', ...(b.id && { id: b.id }) } }),
        };
      }),
    );
    give(writeMapsFile(out) as BlobPart, `my-maps-${new Date().toISOString().slice(0, 10)}.zip`, 'application/zip');
    say(`${l.length === 1 ? 'Your map is' : `Your ${l.length} maps are`} in one file, each as its PNG and JSON.`);
  } catch (e) {
    wrong(e);
  }
}
export const added = { tell: () => {} };
async function addAll(file: File) {
  const { maps, left } = await readMapsFile(new Uint8Array(await file.arrayBuffer())),
    bad = [...left],
    here = store.list();
  let came = 0,
    had = 0,
    full = '';
  for (const m of maps) {
    let d: MapDoc;
    try {
      d = fromPair(await readPng(m.png), m.json as PairJson | null, m.name).map;
    } catch {
      bad.push(m.name);
      continue;
    }
    /* the same map is here already: it is not brought in twice, and nothing here is written over */
    if (here.some((q) => q.map.w === d.w && q.map.h === d.h && nothing(diff(q.map, d)))) {
      had++;
      continue;
    }
    if (m.basedOn) d = marked(d, { name: m.basedOn.name, author: m.basedOn.author, ...(m.basedOn.id && { id: m.basedOn.id }) });
    const name = store.freeName(m.name || 'Untitled');
    try {
      store.save(store.newId(), name === m.name ? d : setName(d, name), m.changed || Date.now());
      came++;
    } catch (e) {
      full = (e as Error).message;
      break;
    }
  }
  added.tell();
  say(
    [
      `${came === 1 ? 'One map' : `${came || 'No'} maps`} came in.`,
      had ? `${had} ${had === 1 ? 'was' : 'were'} here already.` : '',
      bad.length ? `${bad.length} could not be read: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ' and more' : ''}.` : '',
      full,
    ]
      .filter(Boolean)
      .join(' '),
  );
}

/* ---------- a map in a link ---------- */
export async function copyLink() {
  const url = `${location.origin}${location.pathname}#m=${await toLink(outgoing())}`;
  if (url.length > 32000) return say('This map is too big for a link. Save the files instead.');
  await copyText(
    url,
    `The link is copied. It holds the whole map in ${url.length.toLocaleString('en-US')} characters.${url.length > 2000 ? ' Some chats cut links over 2,000, so send it as a text file there.' : ''}`,
  );
}
/* What an address can hold after #: m= a whole map, r= a shared map (share/together.ts), k= your maps from another device
   (share/devices.ts), f= a map's number on Fortunate Maps (share/community.ts). Those files put their own part in here. */
export const links: Record<string, (value: string) => Promise<void>> = {
  m: async (value) => {
    let m: MapDoc;
    try {
      m = await fromLink(value);
    } catch {
      throw new Error('This link is cut off or broken, so the map in it can not be opened.');
    }
    openTab(m, { kept: false });
    say('The map from the link is open in a new tab.');
  },
};
export const LINK = /#([mrkf])=([\w-]+)/;
const follow = (kind: string, value: string) => links[kind](value).catch(wrong);
export function readAddress() {
  const m = LINK.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  void follow(m[1], m[2]);
}
addEventListener('hashchange', readAddress);
addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
addEventListener('drop', (e) => {
  const f = [...(e.dataTransfer?.files ?? [])];
  if (!f.length) return;
  e.preventDefault();
  closeWindow();
  void take(f);
});
addEventListener('paste', (e) => {
  if ((e.target as HTMLElement).closest?.('input,textarea')) return;
  const f = [...(e.clipboardData?.files ?? [])],
    t = e.clipboardData?.getData('text/plain').trim() ?? '',
    link = LINK.exec(t);
  if (f.length) void take(f);
  else if (partFrom(t)) {
    /* a part of a map hangs on the pointer now */
  } else if (link) void follow(link[1], link[2]);
  else if (/^\{\s*"(info|switches|fields|portals|spawnPoints|marsballs|editor)"/.test(t)) void take([new File([t], 'pasted.json')]);
  else if (hasCopy()) pasteIt();
  else return;
  e.preventDefault();
});
