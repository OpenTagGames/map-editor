/* npm test: opens the built page in a browser without a window and uses it: draw, undo, save, files out and in, the ball,
   the test game, bots, drawing together. Every address outside of this computer is refused, and nothing may be missing.
   Needs once: npx playwright install chromium-headless-shell       node tools/check.mjs [folder for pictures] */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const shots = process.argv[2] ?? 'shots',
  root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(shots, { recursive: true });
let faults = 0;
const is = (good, what) => {
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`);
  if (!good) faults++;
};
const start = (file, port) =>
  new Promise((ready, fail) => {
    const p = spawn(process.execPath, [join(root, file), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.on('data', (d) => {
      if (String(d).includes('http')) ready(p);
    });
    p.on('exit', (c) => fail(new Error(`${file} ended with ${c}`)));
  });
const page1 = await start('tools/serve.mjs', 4391),
  home = 'http://localhost:4391/';
const browser = await chromium.launch(),
  errors = [],
  outside = [];
async function open(size = { width: 1440, height: 900 }, address = home, before = null, touch = false) {
  const context = await browser.newContext({ viewport: size, acceptDownloads: true, hasTouch: touch }),
    page = await context.newPage();
  const origin = new URL(address).origin;
  await context.route(
    (u) => /^http/.test(u.protocol) && u.origin !== origin,
    (r) => {
      outside.push(r.request().url());
      return r.abort();
    },
  );
  if (before)
    await context.addInitScript((s) => {
      if (!localStorage.length) for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
    }, before);
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(address);
  await page.waitForSelector('#map');
  await page.waitForTimeout(400);
  return page;
}
const map = (p) => p.evaluate(() => theMap()),
  wait = (p, ms = 250) => p.waitForTimeout(ms);
/* where a tile is on the screen */
const spot = async (p, x, y) => p.evaluate(([a, b]) => tileAt(a, b), [x, y]);
const click = async (p, x, y, o) => {
  await p.mouse.click(...(await spot(p, x, y)), o);
  await wait(p, 90);
};
const drag = async (p, a, b) => {
  await p.mouse.move(...(await spot(p, ...a)));
  await p.mouse.down();
  await p.mouse.move(...(await spot(p, ...b)), { steps: 12 });
  await p.mouse.up();
  await wait(p);
};
const at = (m, x, y) => m.t[y * m.w + x];
const menu = async (p, name, ...entries) => {
  await p.locator('.menus').getByText(name, { exact: true }).click();
  for (const e of entries) {
    const b = p.locator('.menu button', { hasText: e }).first();
    await b.hover();
    if (e === entries.at(-1)) await b.click();
  }
  await wait(p);
};
const piece = (p, id) => p.locator(`.pieces [data-piece=${id}]`).click();
const shot = (p, name) => p.screenshot({ path: join(shots, `${name}.png`) });
const downloads = async (p, n, go) => {
  const l = [];
  const f = (d) => l.push(d);
  p.on('download', f);
  await go();
  for (let i = 0; i < 40 && l.length < n; i++) await wait(p, 100);
  p.off('download', f);
  return Promise.all(
    l.map(async (d) => {
      const path = join(shots, d.suggestedFilename());
      await d.saveAs(path);
      return path;
    }),
  );
};

try {
  const p = await open();
  await shot(p, 'first-1440');
  const empty = (await map(p)).t;
  /* drawing */
  await p.keyboard.press('1');
  await drag(p, [6, 6], [14, 6]);
  let m = await map(p);
  is(
    [6, 10, 14].every((x) => at(m, x, 6) === '#'),
    'a wall is drawn',
  );
  await p.keyboard.press('Control+z');
  await wait(p);
  is((await map(p)).t === empty, 'undo takes it back');
  await p.keyboard.press('Control+Shift+z');
  await wait(p);
  is((await map(p)).t === m.t, 'redo brings it again');
  await p.locator('.guide').getByText('Skip').click();
  await p.locator('#options select').last().selectOption('half');
  await piece(p, 'flagRed');
  await click(p, 4, 11);
  await piece(p, 'spawnRed');
  await click(p, 5, 15);
  await piece(p, 'boost');
  await click(p, 10, 15);
  await piece(p, 'spike');
  await click(p, 15, 9);
  await piece(p, 'slant');
  await click(p, 1, 1);
  await piece(p, 'button');
  await click(p, 8, 17);
  await piece(p, 'gateOff');
  await drag(p, [12, 17], [12, 19]);
  await p.keyboard.press('w');
  await click(p, 8, 17);
  await click(p, 12, 18);
  await p.keyboard.press('Escape');
  await piece(p, 'portal');
  await click(p, 3, 3);
  await click(p, 14, 3);
  m = await map(p);
  is(at(m, 4, 11) === 'R' && at(m, 31, 10) === 'B', 'the other half gets the other flag');
  is(m.j.spawnPoints.red.length === 1 && m.j.spawnPoints.blue.length === 1, 'spawn points on both sides');
  is(at(m, 1, 1) === '7' && at(m, 34, 20) === '3', 'the slanted wall fits its corner and turns on the other side');
  is(m.j.switches['8,17']?.toggle.length === 3 && Object.keys(m.j.switches).length === 2, 'a wire works the whole gate, on both sides');
  is(
    m.j.portals['3,3']?.destination?.x === 14 && m.j.portals['14,3']?.destination?.x === 3 && m.j.portals['32,18']?.destination?.x === 21,
    'two portals lead to each other, on both sides',
  );
  await p.keyboard.press('u');
  await p.keyboard.press('1');
  await p.keyboard.press('u');
  await drag(p, [8, 9], [10, 10]);
  is(
    ['8,9', '10,10'].every((k) => at(m, 1, 1) && k) && at(await map(p), 9, 10) === '#' && at(await map(p), 27, 12) === '#',
    'a box and its twin',
  );
  await p.keyboard.press('f');
  await piece(p, 'teamRed');
  await click(p, 25, 5);
  is((await map(p)).t.split('(').length > 100, 'fill takes a whole area');
  await p.keyboard.press('Control+z');
  await p.keyboard.press('v');
  await drag(p, [8, 9], [10, 10]);
  await p.keyboard.press('ArrowDown');
  await wait(p);
  is(at(await map(p), 9, 9) === '.' && at(await map(p), 9, 11) === '#', 'a picked area moves');
  await p.keyboard.press('ControlOrMeta+c');
  await p.keyboard.press('Escape');
  await click(p, 17, 5);
  await p.keyboard.press('ControlOrMeta+v');
  await wait(p, 400);
  await click(p, 17, 5);
  await p.keyboard.press('Escape');
  is(at(await map(p), 17, 5) === '#', 'copied and put down again');
  await click(p, 12, 18);
  await shot(p, 'picked-1440');
  await p.locator('.title').fill('Check map');
  await p.locator('.title').press('Enter');
  await wait(p, 700);
  /* saved by itself */
  m = await map(p);
  await p.reload();
  await p.waitForSelector('#map');
  await wait(p, 600);
  is(JSON.stringify(await map(p)) === JSON.stringify(m), 'after a new start of the page the map is there, just the same');
  /* files */
  await p.getByText('Save to files', { exact: true }).click();
  await shot(p, 'save-1440');
  const files = await downloads(p, 2, () => p.getByText('Save PNG and JSON').click());
  is(files.length === 2, `two files: ${files.map((f) => f.split('/').pop()).join(', ')}`);
  const [chooser] = await Promise.all([
    p.waitForEvent('filechooser'),
    (async () => {
      await p.keyboard.press('Escape');
      await p.keyboard.press('Control+o');
      await p.getByText('Files from this computer').click();
    })(),
  ]);
  await chooser.setFiles(files);
  await wait(p, 700);
  const again = await map(p);
  is(
    again.t === m.t &&
      JSON.stringify(again.j.switches) === JSON.stringify(m.j.switches) &&
      JSON.stringify(again.j.portals) === JSON.stringify(m.j.portals) &&
      (await p.locator('.tab').count()) === 2,
    'the two files open again as the same map, in a new tab',
  );
  await p.getByText('My maps', { exact: true }).click();
  await wait(p, 300);
  await shot(p, 'my-maps-1440');
  const [zip] = await downloads(p, 1, () => p.getByText('Save all my maps to a file').click());
  const q = await open({ width: 1366, height: 768 });
  const [choose] = await Promise.all([q.waitForEvent('filechooser'), menu(q, 'File', 'Saved maps', 'Add maps from a file')]);
  await choose.setFiles(zip);
  await wait(q, 900);
  is(
    (await q.locator('.window .card[data-name]').count()) >= 1 && /came in/.test(await q.locator('.say').innerText()),
    `all maps in one file, read by another browser: ${await q.locator('.say').innerText()}`,
  );
  await q.keyboard.press('Escape');
  await menu(q, 'File', 'New map');
  await wait(q, 900);
  await shot(q, 'new-map-1366');
  is((await q.locator('.window .card').count()) === 6, 'six maps to start with');
  await q.locator('.window .picture').first().click();
  await wait(q, 700);
  await shot(q, 'example-1366');
  await q.context().close();
  /* a map by its number: the map site is played by this test */
  const answer = {
    png: readFileSync(files.find((f) => f.endsWith('.png'))).toString('base64'),
    json: JSON.parse(
      readFileSync(
        files.find((f) => f.endsWith('.json')),
        'utf8',
      ),
    ),
    name: '',
    author: '',
  };
  answer.json.info = { name: 'Old one', author: 'A maker' };
  await p.keyboard.press('Escape');
  await p.route('**/fm/**', (r) =>
    r.fulfill({ json: r.request().url().includes('find') ? { maps: [{ id: 77, name: 'Old one', author: 'A maker' }] } : answer }),
  );
  await p.keyboard.press('Control+o');
  await p.locator('.window input').fill('old');
  await p.locator('.window input').press('Enter');
  await p.locator('.found button').click();
  await wait(p, 600);
  is((await map(p)).from?.id === 77 && (await p.locator('.tab').count()) === 3, 'a map is found by its name and opened by its number');
  await p.evaluate(() => (location.hash = '#f=77'));
  await wait(p, 600);
  is((await p.locator('.tab').count()) === 4, 'and by a link with its number');
  /* rows, columns, size, symmetry, stamps, change all */
  const n0 = await map(p);
  await p.keyboard.press('v');
  await click(p, 10, 15);
  await menu(p, 'Edit', 'Rows and columns', 'Row above');
  is((await map(p)).h === n0.h + 1 && at(await map(p), 10, 16) === 'o', 'a row goes in and the pieces under it move');
  await p.keyboard.press('Control+z');
  await wait(p);
  is((await map(p)).t === n0.t, 'and out again with undo');
  await p.locator('.panes button').nth(1).click();
  await p.getByLabel('One more, at the left').click();
  await wait(p);
  const n1 = await map(p);
  is(n1.w === n0.w + 1 && Object.keys(n1.j.switches).includes('9,17'), 'a column at the left, and the wires go along');
  await p.keyboard.press('Control+z');
  await p.keyboard.press('b');
  await p.keyboard.press('4');
  await click(p, 3, 8);
  await p.locator('#options button', { hasText: 'Make symmetric' }).click();
  await p.locator('.menu button', { hasText: 'Half turn' }).click();
  await wait(p);
  is(at(await map(p), 32, 13) === '*', 'the left half is copied over the right one');
  await p.keyboard.press('v');
  await click(p, 3, 8);
  await p.locator('.pane select').last().selectOption('bomb');
  await wait(p);
  is(!(await map(p)).t.includes('*') && at(await map(p), 32, 13) === '@', 'all spikes become bombs');
  await drag(p, [2, 7], [4, 9]);
  await p.getByText('Keep it as a stamp').click();
  await p.locator('.window input').fill('Bomb');
  await p.locator('.window input').press('Enter');
  await wait(p);
  await p.locator('.stamps button').first().click();
  await click(p, 25, 5);
  is(at(await map(p), 25, 5) === '@', 'a stamp is kept and put down');
  await p.keyboard.press('Escape');
  await p.locator('.kind').first().locator('button').nth(2).click();
  await p.keyboard.press('q');
  const n2 = await map(p);
  await click(p, 0, 0);
  is((await map(p)).t === n2.t, 'locked walls stay');
  await p.locator('.kind').first().locator('button').nth(2).click();
  await p.locator('.tab .x').nth(3).click();
  await p.locator('.tab .x').nth(2).click();
  await wait(p);
  is((await p.locator('.tab').count()) === 2, 'tabs close');
  await p.unroute('**/fm/**');
  /* the ball */
  await p.keyboard.press('Escape');
  await click(p, 20, 15);
  await p.keyboard.press('Escape');
  await p.keyboard.press('t');
  await wait(p, 1200);
  const b0 = await p.evaluate(() => ({ ...ball }));
  await p.keyboard.down('a');
  await wait(p, 900);
  await p.keyboard.up('a');
  const b1 = await p.evaluate(() => ({ ...ball }));
  is(b0.x - b1.x > 1, `T: the ball rolls while you draw, ${b0.x.toFixed(1)} to ${b1.x.toFixed(1)}`);
  await shot(p, 'roll-1440');
  await p.keyboard.press('t');
  await p.mouse.move(...(await spot(p, 20, 15)));
  await p.keyboard.press('e');
  await wait(p, 1500);
  await shot(p, 'play-1440');
  const c0 = await p.evaluate(() => ({ ...ball }));
  await p.keyboard.down('ArrowRight');
  await wait(p, 700);
  await p.keyboard.up('ArrowRight');
  const c1 = await p.evaluate(() => ({ ...ball }));
  is(Math.abs(c0.x - 20.5) < 1.2 && c1.x - c0.x > 0.7, 'E: play from the pointer');
  await p.keyboard.press('e');
  await wait(p);
  await menu(p, 'Play', 'Boost test');
  await click(p, 10, 15);
  await wait(p, 1500);
  await shot(p, 'boost-1440');
  is(/Point around/.test(await p.locator('.say').innerText()), 'the boost test shows where a ball flies');
  await p.keyboard.press('Escape');
  await menu(p, 'View', 'Lanes');
  is(/from flag to flag/.test(await p.locator('.say').innerText()), 'lanes are found');
  await shot(p, 'lanes-1440');
  await menu(p, 'Play', 'Ten quick games');
  await p.locator('.pane').getByText('Play', { exact: true }).click();
  await p.waitForFunction(
    () =>
      /Captures a game/.test(document.querySelector('.pane').innerText) && !/games done/.test(document.querySelector('.pane').innerText),
    null,
    { timeout: 90000 },
  );
  await wait(p);
  await shot(p, 'checks-1440');
  is(true, `ten games by bots: ${(await p.locator('.pane table').innerText()).replace(/\s+/g, ' ')}`);
  /* the test game */
  await p.locator('.go').click();
  await wait(p, 3500);
  await shot(p, 'test-1440');
  const game = p.frames().find((f) => /game\/index/.test(f.url())),
    clock = () => game.locator('#clock').innerText(),
    t0 = await clock();
  await wait(p, 2200);
  is(
    (await game.locator('#menu').isHidden()) && t0 !== (await clock()),
    `Test: the game runs, its clock went from ${t0} to ${await clock()}`,
  );
  await p.getByText('Back to the map').click();
  is(await p.locator('.test').isHidden(), 'and back to the map');
  await menu(p, 'Edit', 'History');
  is((await p.locator('.pane .stamps button').count()) >= 1, 'an earlier version is kept');
  await menu(p, 'View', 'Last run path');
  await shot(p, 'history-1440');
  /* maps of the first versions of the editor */
  const old = {
    'tb.edoc.lmabc12345': {
      at: 1766000000000,
      def: {
        name: 'From before',
        author: 'Me',
        tiles: ['#######', '#.p.k.#', '#R.x.B#', '#.p.Q.#', '#######'],
        links: [{ button: [3, 2], targets: [[4, 1]] }],
        portals: [
          [
            [2, 1],
            [2, 3],
          ],
        ],
        spawnZones: [{ team: 1, x: 1, y: 1, r: 2 }],
      },
    },
  };
  const o = await open(undefined, home, old),
    om = await map(o);
  is(
    om.j.info.name === 'From before' &&
      om.t[11] === 'g' &&
      om.j.fields['4,1'].defaultState === 'on' &&
      om.j.portals['2,3'].destination.y === 1 &&
      om.j.marsballs.length === 1 &&
      om.j.spawnPoints.red.length === 1 &&
      (await o.evaluate(() => !!localStorage.getItem('tb.edoc.lmabc12345'))),
    'a map kept by an older version is brought over, and the old entry stays',
  );
  await o.context().close();
  /* no size to set: past an edge the map grows, and what is empty goes again */
  const z = await open(undefined, home, { guide: 1 });
  await z
    .locator('.guide')
    .getByText('Skip')
    .click({ timeout: 1000 })
    .catch(() => {});
  await z.keyboard.press('-');
  const z0 = await map(z),
    still = await spot(z, 0, 0);
  await z.keyboard.press('4');
  await click(z, -3, 5);
  let z1 = await map(z);
  is(z1.w === z0.w + 3 && z1.h === z0.h && at(z1, 0, 5) === '*' && at(z1, 3, 0) === '#', 'a piece past the left edge: the map grows there');
  is(
    (await spot(z, 3, 0)).every((v, i) => Math.abs(v - still[i]) < 1),
    'and the picture stays where it was',
  );
  await z.keyboard.press('Control+z');
  await wait(z);
  is(
    (await map(z)).t === z0.t && (await spot(z, 0, 0)).every((v, i) => Math.abs(v - still[i]) < 1),
    'undo takes both back in one step, and the picture stays',
  );
  await z.keyboard.press('Control+Shift+z');
  await wait(z);
  is((await map(z)).t === z1.t, 'redo too');
  await z.keyboard.press('Control+z');
  await z.keyboard.press('1');
  await drag(z, [34, 10], [39, 12]);
  z1 = await map(z);
  is(z1.w === z0.w + 4 && at(z1, 39, 12) === '#' && at(z1, 37, 11) === '#', 'one stroke out over the right edge stays one line');
  await z.locator('#options select').last().selectOption('lr');
  await z.keyboard.press('u');
  await drag(z, [-2, 3], [-1, 4]);
  z1 = await map(z);
  is(z1.w === z0.w + 8 && at(z1, 0, 3) === '#' && at(z1, z1.w - 1, 3) === '#', 'with symmetry both sides grow alike');
  await shot(z, 'grown-1440');
  await z.locator('#options select').last().selectOption('none');
  await z.keyboard.press('v');
  await drag(z, [0, 3], [1, 4]);
  await z.keyboard.press('Shift+Delete');
  await wait(z);
  await z.keyboard.press('Escape');
  const z2 = await map(z);
  await z.keyboard.press('Control+s');
  await wait(z);
  z1 = await map(z);
  is(z1.w === z2.w - 2 && at(z1, 0, 0) === '#', 'the empty edge goes when you save');
  await z.getByText('Save to files', { exact: true }).click();
  const png = (await downloads(z, 1, () => z.getByText('Only the PNG').click()))[0],
    head = readFileSync(png);
  is(head.readUInt32BE(16) === z1.w && head.readUInt32BE(20) === z1.h, 'the file has the same size');
  await z.keyboard.press('Escape');
  await z.locator('.panes button').nth(1).click();
  await z.getByLabel('One more, at the top').click();
  await z.keyboard.press('Control+s');
  await wait(z);
  is((await map(z)).h === z1.h + 1, 'a size set by hand stays');
  await shot(z, 'size-1440');
  await z.context().close();
  /* a phone */
  const s = await open({ width: 390, height: 844 }, home, null, true);
  await shot(s, 'first-390');
  await s.locator('.guide').getByText('Skip').click();
  await s.locator('#phone button').first().click();
  await wait(s);
  await shot(s, 'pieces-390');
  await s.locator('.pieces [data-piece=spike]').click();
  await s.touchscreen.tap(...(await spot(s, 10, 3)));
  await wait(s, 400);
  is((await map(s)).t.includes('*'), 'a phone: a piece is picked and put down');
  await s.locator('#phone button').last().click();
  await wait(s);
  await shot(s, 'menu-390');
  is(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out at the side');
  await s.context().close();
  await p.context().close();
  /* drawing together, with the room service of rooms/ */
  const service = await start('rooms/local.mjs', 4392);
  try {
    const a = await open(undefined, 'http://localhost:4392/');
    await a.locator('.guide').getByText('Skip').click();
    await a.getByText('Draw together', { exact: true }).click();
    await a.locator('.window input').fill('Ann');
    await a.getByText('Make the link').click();
    await a.waitForSelector('.people:not([hidden])');
    await wait(a, 900);
    const room = await a.evaluate(() => Object.values(JSON.parse(localStorage.getItem('ce.rooms')))[0].r),
      b = await open(undefined, `http://localhost:4392/#r=${room}`);
    await b.locator('.window input').fill('Ben');
    await b.getByText('Join', { exact: true }).click();
    await wait(b, 1500);
    await b
      .locator('.guide')
      .getByText('Skip')
      .click()
      .catch(() => {});
    if (await a.locator('.window').count()) await a.keyboard.press('Escape');
    await a.keyboard.press('1');
    await drag(a, [15, 5], [20, 5]);
    await b.keyboard.press('4');
    await drag(b, [15, 12], [18, 12]);
    await wait(a, 1200);
    const [ma, mb] = [await map(a), await map(b)];
    is(ma.t === mb.t && at(ma, 17, 5) === '#' && at(ma, 17, 12) === '*', 'two people draw on one map');
    await a.keyboard.press('Control+z');
    await wait(a, 900);
    is(at(await map(b), 17, 5) === '.' && at(await map(b), 17, 12) === '*', 'undo takes back only your own');
    /* both past the same edge at once */
    const w0 = (await map(a)).w;
    await a.keyboard.press('4');
    await b.keyboard.press('4');
    await Promise.all([click(a, -2, 4), click(b, -2, 8)]);
    await wait(a, 1200);
    const [ga, gb] = [await map(a), await map(b)];
    is(ga.t === gb.t && ga.w === w0 + 2 && at(ga, 0, 4) === '*' && at(ga, 0, 8) === '*', 'two people past the same edge at once: one larger map with both pieces');
    await shot(a, 'together-1440');
  } finally {
    service.removeAllListeners('exit');
    service.kill('SIGTERM');
  }
} catch (e) {
  is(false, `stopped: ${e.stack}`);
}
is(!errors.length, `no error on the page ${[...new Set(errors)].slice(0, 5).join('\n')}`);
is(!outside.length, `no address outside is asked ${[...new Set(outside)].slice(0, 5).join(' ')}`);
await browser.close();
page1.removeAllListeners('exit');
page1.kill();
console.log(faults ? `${faults} faults` : 'All good.');
process.exit(faults ? 1 : 0);
