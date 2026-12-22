/* Small helpers for the page: elements, windows, menus, messages. */
type Kid = Node | string | null | false | undefined;
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && k !== 'list' && k !== 'role') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
  return e;
}
export const btn = (text: string, on: () => void, more: Record<string, unknown> = {}) =>
  h('button', { type: 'button', onclick: on, ...more }, text);
/* only what changed is written, so a field you type in keeps its cursor */
export const fill = (box: Element, ...kids: Kid[]) => box.replaceChildren(...kids.filter((k): k is Node | string => !!k));

/* ---------- icons: drawn lines in a 24 by 24 square ---------- */
const ICONS: Record<string, string> = {
  pointer: 'M5 3l14 8-6 2-3 6z',
  paint: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  line: 'M5 19L19 5',
  box: 'M4 6h16v12H4z',
  outline: 'M4 6h16v12H4zM8 10h8v4H8z',
  fill: 'M4 12l8-8 7 7-8 8zM20 15c2 3 2 5 0 5s-2-2 0-5',
  pick: 'M4 20l2-6 8-8 4 4-8 8zM13 5l6 6',
  wire: 'M9 15l6-6M8 11l-3 3a4 4 0 006 6l2-2M16 13l3-3a4 4 0 00-6-6l-2 2',
  erase: 'M4 15l9-10 7 7-7 8H8zM9 10l7 7',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 010 8',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 000 8',
  clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  play: 'M7 4l13 8-13 8z',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
  stamp: 'M8 13l1-5a3 3 0 116 0l1 5M5 13h14v4H5zM6 20h12',
  check: 'M5 12l5 5 9-10',
  list: 'M5 7h14M5 12h14M5 17h14',
  eye: 'M3 12c5-8 13-8 18 0-5 8-13 8-18 0zM12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
  shut: 'M3 12c5 5 13 5 18 0M6 15l-2 3M12 16v3M18 15l2 3',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
  open: 'M6 11h12v9H6zM9 11V8a3 3 0 015-2',
  grid: 'M4 4h16v16H4zM4 9h16M4 15h16M9 4v16M15 4v16',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M4 5h16v14H4zM9 5v14',
  right: 'M4 5h16v14H4zM15 5v14',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  pieces: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
};
export function icon(name: string, size = 18): HTMLElement {
  const s = h('span', { className: 'icon', 'aria-hidden': 'true' });
  s.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name]}"/></svg>`;
  return s;
}

/* ---------- a message over the map ---------- */
let shown: HTMLElement | null = null,
  sayTimer = 0;
export function say(text: string, o: { bad?: boolean; act?: { name: string; go: () => void } } = {}) {
  shown?.remove();
  clearTimeout(sayTimer);
  shown = h(
    'div',
    { className: `say${o.bad ? ' bad' : ''}`, role: 'status' },
    text,
    o.act &&
      btn(o.act.name, () => {
        hush();
        o.act!.go();
      }),
  );
  document.body.append(shown);
  sayTimer = window.setTimeout(hush, 3500 + text.length * 45);
}
const hush = () => {
  shown?.remove();
  shown = null;
};
export const wrong = (e: unknown) => say((e as Error)?.message || 'That did not work.', { bad: true });

/* ---------- windows ---------- */
let shut: (() => void) | null = null;
export const windowOpen = () => !!shut;
export const closeWindow = () => shut?.();
export function openWindow(title: string, ...kids: Kid[]) {
  shut?.();
  closeMenu();
  const was = document.activeElement as HTMLElement | null;
  const x = h('button', { type: 'button', className: 'close', 'aria-label': 'Close', onclick: closeWindow }, icon('close'));
  const box = h(
    'div',
    { className: 'window', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabIndex: -1 },
    x,
    h('h2', {}, title),
    ...kids,
  );
  const back = h(
    'div',
    {
      className: 'behind',
      onpointerdown: (e: Event) => {
        if (e.target === back) shut?.();
      },
    },
    box,
  );
  back.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      shut?.();
      return;
    }
    if (e.key !== 'Tab') return;
    /* the Tab key stays inside the window */
    const f = [...box.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href]')].filter((q) => q.offsetParent),
      i = f.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? i <= 0 : i === f.length - 1) {
      e.preventDefault();
      f[e.shiftKey ? f.length - 1 : 0]?.focus();
    }
  });
  document.body.append(back);
  shut = () => {
    shut = null;
    back.remove();
    was?.focus?.();
  };
  box.focus();
  return box;
}
/* a yes or no */
export const ask = (title: string, text: string, yes: string) =>
  new Promise<boolean>((ok) => {
    let said = false;
    const end = (v: boolean) => {
      said = true;
      closeWindow();
      ok(v);
    };
    openWindow(
      title,
      h('p', {}, text),
      h(
        'div',
        { className: 'row' },
        btn(yes, () => end(true), { className: 'main' }),
        btn('Cancel', () => end(false)),
      ),
    );
    const s = shut!;
    shut = () => {
      s();
      if (!said) ok(false);
    };
  });
/* one line of text; null: closed without an answer */
export const askText = (title: string, yes: string, value = '', about = '', label = title) =>
  new Promise<string | null>((ok) => {
    let said: string | null = null;
    const field = h('input', { value, maxLength: 60, 'aria-label': label }),
      go = () => {
        said = field.value.trim() || null;
        closeWindow();
      };
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      /* or the same press would work the button that gets the focus */
      e.preventDefault();
      go();
    });
    openWindow(title, about && h('p', {}, about), h('div', { className: 'row' }, field, btn(yes, go, { className: 'main' })));
    const s = shut!;
    shut = () => {
      s();
      ok(said);
    };
    field.focus();
    field.select();
  });

/* ---------- menus ---------- */
export interface Item {
  name: string;
  go?: () => void;
  keys?: string;
  tip?: string;
  on?: boolean;
  off?: boolean;
  more?: Items;
}
export type Items = (Item | '-')[];
let menu: HTMLElement | null = null,
  menuFrom: Element | null = null;
export const menuOpen = () => !!menu;
export function closeMenu() {
  menu?.remove();
  menu = null;
  menuFrom?.setAttribute('aria-expanded', 'false');
  menuFrom = null;
}
function list(items: Items): HTMLElement {
  const box = h('div', { className: 'menu', role: 'menu' });
  for (const i of items) {
    if (i === '-') {
      box.append(h('hr'));
      continue;
    }
    const row = h(
      'button',
      {
        type: 'button',
        role: i.on === undefined ? 'menuitem' : 'menuitemcheckbox',
        'aria-checked': i.on === undefined ? undefined : String(i.on),
        disabled: i.off,
        title: i.tip ?? '',
      },
      h('i', {}, i.on ? '\u2713' : ''),
      h('span', {}, i.name),
      i.more ? h('kbd', {}, '\u203a') : i.keys && h('kbd', {}, i.keys),
    );
    if (i.more) {
      const side = h('div', { className: 'side' }, row, list(i.more));
      row.onclick = () => side.classList.toggle('open');
      box.append(side);
    } else {
      row.onclick = () => {
        closeMenu();
        i.go?.();
      };
      box.append(row);
    }
  }
  return box;
}
export function openMenu(items: Items, at: { x: number; y: number } | Element) {
  const again = at instanceof Element && at === menuFrom;
  closeMenu();
  if (again) return;
  const r = at instanceof Element ? at.getBoundingClientRect() : null;
  menu = list(items);
  document.body.append(menu);
  const x = r ? r.left : (at as { x: number }).x,
    y = r ? r.bottom + 4 : (at as { y: number }).y;
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
  if (innerWidth - menu.getBoundingClientRect().right < 260) menu.classList.add('flip');
  if (at instanceof Element) {
    menuFrom = at;
    at.setAttribute('aria-expanded', 'true');
  }
}
addEventListener(
  'pointerdown',
  (e) => {
    if (menu && !menu.contains(e.target as Node) && !menuFrom?.contains(e.target as Node)) closeMenu();
  },
  true,
);
export function menuKey(e: KeyboardEvent): boolean {
  if (!menu) return false;
  const l = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => b.offsetParent),
    i = l.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === 'Escape') {
    const from = menuFrom as HTMLElement | null;
    closeMenu();
    from?.focus();
  } else if (e.key === 'ArrowDown') l[(i + 1) % l.length]?.focus();
  else if (e.key === 'ArrowUp') l[(i - 1 + l.length) % l.length]?.focus();
  else if (e.key === 'ArrowRight') l[i]?.parentElement?.classList.contains('side') && l[i].parentElement!.classList.add('open');
  else return e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab';
  e.preventDefault();
  return true;
}

/* ---------- files and the clipboard ---------- */
export function give(data: BlobPart, file: string, type: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: file });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export async function copyText(text: string, said: string) {
  try {
    await navigator.clipboard.writeText(text);
    say(said);
  } catch {
    const field = h('textarea', { value: text, readOnly: true, rows: 6 });
    openWindow('Copy this', h('p', {}, 'The browser did not let the page copy. Copy it from here.'), field);
    field.select();
  }
}

/* Draws a part of the page only when what it shows is different: so a button is not replaced while you press it. */
export function drawnFor(draw: () => void) {
  let last = '';
  return (...shows: unknown[]) => {
    const key = JSON.stringify(shows);
    if (key !== last) {
      last = key;
      draw();
    }
  };
}
