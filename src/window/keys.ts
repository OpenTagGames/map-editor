/* The keys. windows.ts holds the list of them that "?" shows. */
import { PIECES } from '../map/pieces';
import { pickFiles } from '../files/open';
import { ball, ballKey, go, mode, stop, togglePlay, toggleRoll } from '../play/ball';
import { back, test, testing } from '../play/test';
import { boost, toggleBoostTest } from '../play/tries';
import { openMaps } from '../share/community';
import * as act from './actions';
import { hover, redraw, zoom, fit } from './canvas';
import { closeWindow, menuKey, menuOpen, windowOpen } from './dom';
import { panels } from './menus';
import { findPiece, ROWS } from './palette';
import * as sel from './select';
import { set, state, undo, type Tool } from './state';
import { eyedrop, holdSpace, moveArea, pickPiece, setTool, wireFrom } from './tools';
import { keysWindow } from './windows';

const TOOL: Record<string, Tool> = { v: 'pointer', s: 'pointer', b: 'paint', l: 'line', u: 'box', f: 'fill', w: 'wire', q: 'erase' };
const typing = (e: Event) => !!(e.target as HTMLElement).closest?.('input,textarea,select');
const MOVE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/* true: the key did something here */
function key(e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    if (k === 'z') undo(!e.shiftKey);
    else if (k === 'y') undo(false);
    else if (k === 's') act.save();
    else if (k === 'o') openMaps(pickFiles);
    else if (k === 'f') findPiece();
    else if (k === 'a') sel.pickAll();
    else if (k === 'd') sel.duplicate();
    else if (k === '0') act.zoom100();
    else if (k === 'enter') void test();
    else if (k === 'c' && state.picked) sel.copy();
    else if (k === 'x' && state.picked) sel.cutIt();
    else return false; /* paste: files/open.ts hears of it */
    return true;
  }
  if (e.altKey) {
    const d = e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0;
    if (!d) return false;
    set('size', Math.max(1, Math.min(3, state.size + d)));
    return true;
  }
  if (k === 'escape') {
    if (boost.on) toggleBoostTest();
    else if (sel.floating.now) {
      sel.floating.now = null;
      redraw();
    } else if (mode !== 'off') stop();
    else if (state.picked) set('picked', null);
    else wireFrom(null);
    return true;
  }
  if (e.key in MOVE && state.picked) {
    const n = e.shiftKey ? 5 : 1,
      [x, y] = MOVE[e.key];
    moveArea(state.picked, x * n, y * n);
    return true;
  }
  if (k === 'delete' || k === 'backspace') {
    sel.remove(e.shiftKey, e.shiftKey ? 'Clear' : 'Delete');
    return true;
  }
  if (k === 'tab') {
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.id !== 'map') return false;
    panels();
    return true;
  }
  if (e.repeat && k !== '+' && k !== '-') return false;
  if (k === 'e') {
    if (e.shiftKey) go('play', 'red');
    else togglePlay();
    return true;
  }
  if (k === 't') {
    const p = hover();
    if (!e.shiftKey) toggleRoll();
    else if (p) go('roll', { x: p[0] + 0.5, y: p[1] + 0.5 });
    return true;
  }
  if (k === 'k' && e.shiftKey) {
    toggleBoostTest();
    return true;
  }
  if (k === 'u' && e.shiftKey) {
    setTool('outline');
    return true;
  }
  if (k === 'i') {
    const p = hover();
    if (p) eyedrop(p);
    else setTool('pick');
    return true;
  }
  if (k === 'r') {
    sel.turn(e.shiftKey ? 'ccw' : 'cw');
    return true;
  }
  if (k === 'h' || k === 'y') {
    sel.turn(k === 'h' ? 'fx' : 'fy');
    return true;
  }
  if (k in TOOL && !e.shiftKey) {
    setTool(TOOL[k]);
    return true;
  }
  const row = ROWS.find((r) => r.key === e.key);
  if (row) {
    pickPiece(row.pieces[0]);
    return true;
  }
  if (k === '[' || k === ']') {
    const l = PIECES.filter((p) => !p.hidden),
      i = l.findIndex((p) => p.id === state.piece);
    pickPiece(l[(i + (k === ']' ? 1 : l.length - 1)) % l.length].id);
    return true;
  }
  if (k === 'm') act.nextSymmetry();
  else if (k === 'o') set('keep', !state.keep);
  else if (k === 'g') set('grid', !state.grid);
  else if (k === '\\') set('right', !state.right);
  else if (k === '0') fit();
  else if (k === '+' || k === '=') zoom(1.25);
  else if (k === '-') zoom(0.8);
  else if (k === 'f2') void act.askName();
  else if (k === '?') keysWindow();
  else return false;
  return true;
}
addEventListener('keydown', (e) => {
  if (testing()) {
    if (e.key === 'Escape' || e.code === 'KeyE') {
      back();
      e.preventDefault();
    }
    return;
  }
  if (menuOpen()) {
    if (menuKey(e)) e.preventDefault();
    return;
  }
  if (windowOpen()) {
    if (e.key === 'Escape') closeWindow();
    return;
  }
  if (typing(e)) return;
  if (ballKey(e, true)) {
    e.preventDefault();
    return;
  }
  if (e.code === 'Space') {
    if (!(e.target as HTMLElement).closest('button')) {
      holdSpace(true);
      e.preventDefault();
    }
    return;
  }
  if (key(e)) e.preventDefault();
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') holdSpace(false);
  ballKey(e, false);
});
/* (for the check in tools/check.mjs) */
Object.assign(window, { ball });
