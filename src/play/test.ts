/* "Test": the whole game with bots, on this map, in a page of its own over the editor: public/game/, the open game
   "Rolling flags in Rust" as it is. The map goes over in the address after #map=, as that game takes maps from links. */
import { deflate, b64 } from '../files/pair';
import { errors } from '../check/checks';
import { outgoing } from '../window/state';
import { closeWindow, h, say, btn } from '../window/dom';
import { forGame, notInGame } from './engine';
import { mode, stop } from './ball';

let frame: HTMLIFrameElement | null = null;
const bar = h('div', { className: 'test-bar' }),
  stage = h('div', { className: 'test', hidden: true }, bar);
document.body.append(stage);
export const testing = () => !stage.hidden;

export async function test() {
  const m = outgoing(),
    bad = errors(m);
  if (bad.length) return say(bad[0], { bad: true });
  if (mode !== 'off') stop();
  closeWindow();
  const f = forGame(m),
    { info: _, ...json } = m.j;
  const text = JSON.stringify({
    name: f.name,
    maker: String(m.j.info?.author || 'you'),
    width: f.width,
    height: f.height,
    tiles: f.tiles,
    json,
  });
  const less = notInGame(m),
    hash = `#map=${b64(await deflate(new TextEncoder().encode(text), 'deflate-raw'))}`;
  bar.replaceChildren(
    btn('Back to the map', back, { className: 'main', title: 'Back to the map \u00b7 E or Esc' }),
    less && h('span', {}, less),
  );
  bar.classList.toggle('long', !!less);
  frame?.remove();
  frame = h('iframe', { title: 'Test game', src: `./game/index.html${hash}` });
  frame.addEventListener('load', () => {
    const w = frame?.contentWindow,
      d = frame?.contentDocument;
    if (!w || !d) return;
    /* its own way back leads to another page */
    d.head.append(Object.assign(d.createElement('style'), { textContent: '#back,#pages,#open-menu{display:none!important}' }));
    w.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyE' || e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          back();
        }
      },
      true,
    );
    w.focus();
  });
  stage.append(frame);
  stage.hidden = false;
}
export function back() {
  stage.hidden = true;
  /* the game ends with its page, so it takes nothing from the editor */
  frame?.remove();
  frame = null;
  window.focus();
}
