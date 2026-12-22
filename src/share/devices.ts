/* "My maps on other devices": the windows for the private link of shelf.ts, and when it is kept up to date. */
import { links } from '../files/open';
import * as store from '../files/store';
import { ask, btn, closeWindow, copyText, h, openWindow, say, wrong } from '../window/dom';
import { closeTab, onChange, openTab, show, state } from '../window/state';
import * as shelf from './shelf';

let timer = 0;
export async function syncNow(tell = false) {
  if (!shelf.key()) return;
  try {
    for (const id of await (tell ? shelf.syncAll() : shelf.sync())) {
      const i = state.tabs.findIndex((t) => t.id === id),
        there = store.load(id);
      if (i < 0 || store.rooms()[id]) continue;
      if (there) {
        show(there.map, state.tabs[i]);
        say('This map was changed on another device. You have the newer one now.');
      } else closeTab(i, true);
    }
    if (tell) say('Your maps are the same on all your devices.');
  } catch (e) {
    if (tell) wrong(e);
  }
}
export function devices() {
  if (!shelf.key()) {
    openWindow(
      'My maps on other devices',
      h('p', {}, 'You get a private link. Open it on another computer or phone and your maps are there too, and stay the same on both.'),
      h(
        'p',
        {},
        'There is no account and no password: whoever has the link has your maps, and without it nobody can bring them back. Your maps are then also kept on this site, until a year after you last used them.',
      ),
      h(
        'div',
        { className: 'row' },
        btn(
          'Make my private link',
          async () => {
            try {
              await shelf.make();
              await syncNow();
              devices();
            } catch (e) {
              wrong(e);
            }
          },
          { className: 'main' },
        ),
      ),
    );
    return;
  }
  openWindow(
    'My maps on other devices',
    h('p', {}, 'Open this link on your other devices. Keep it to yourself: whoever has it can read, change and delete your maps.'),
    h('input', {
      value: shelf.address(),
      readOnly: true,
      'aria-label': 'Your private link',
      onfocus: (e: Event) => (e.target as HTMLInputElement).select(),
    }),
    h(
      'div',
      { className: 'row' },
      btn('Copy my private link', () => void copyText(shelf.address(), 'Your private link is copied.'), { className: 'main' }),
      btn('Bring them up to date', () => {
        closeWindow();
        void syncNow(true);
      }),
      btn('Stop on this device', () => {
        shelf.setKey(null);
        closeWindow();
        say('This device keeps its maps and no longer follows the others.');
      }),
    ),
  );
}
links.k = async (key) => {
  if (shelf.key() === key) return syncNow(true);
  const other = shelf.key() ? ', and this browser stops following the link it had' : '';
  if (
    !(await ask(
      'Use your maps from another device?',
      `The maps in this browser and those behind the link are put together${other}.`,
      'Put them together',
    ))
  )
    return;
  shelf.setKey(key);
  await syncNow(true);
  const first = store.list()[0];
  if (first) openTab(first.map, { id: first.id });
};
onChange((w) => {
  if (w.map && shelf.key()) {
    clearTimeout(timer);
    timer = window.setTimeout(() => void syncNow(), 15000);
  }
});
let at = performance.now();
addEventListener('focus', () => {
  if (shelf.key() && performance.now() - at > 60000) {
    at = performance.now();
    void syncNow();
  }
});
if (shelf.key()) setTimeout(() => void syncNow(), 1200);
