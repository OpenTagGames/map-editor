/* The page starts here. It puts the parts of the window together, opens the maps of the last visit and listens.
     map/     what a map is        files/  PNG, JSON, zip, and what the browser keeps
     view/    how pieces look      check/  what is wrong with a map
     window/  the editor itself    play/   the ball, the bots, the test game      share/  links, rooms, map sites */
import '@fontsource-variable/inter/index.css';
import './style.css';
import { bringOver } from './files/older';
import { load } from './files/store';
import { optionBar, phoneBar, statusBar, tabBar, toolBar, topBar, sheet } from './window/bars';
import { canvas, stage, toScreen } from './window/canvas';
import { h } from './window/dom';
import { firstVisit } from './window/guide';
import { palette } from './window/palette';
import { panel } from './window/panels';
import { map, openTab, startTabs } from './window/state';
import { readAddress } from './files/open';
import './window/keys';
import './share/together';
import './share/devices';

bringOver();
startTabs();
document.body.append(tabBar, topBar, optionBar, h('main', {}, toolBar, palette, stage, panel), statusBar, phoneBar);
/* on a phone the panels lie over the map, and a press on the map puts them away */
canvas.addEventListener('pointerdown', () => sheet(''));
/* #o= opens one of your own maps, for "Open in new window" */
const own = /^#o=(\w+)$/.exec(location.hash)?.[1],
  kept = own && load(own);
if (kept) {
  history.replaceState(null, '', location.pathname);
  openTab(kept.map, { id: kept.id });
}
readAddress();
firstVisit();
/* for tools/check.mjs: the map, and where a tile is on the screen */
Object.assign(window, { theMap: map, tileAt: (x: number, y: number) => toScreen(x + 0.5, y + 0.5) });
