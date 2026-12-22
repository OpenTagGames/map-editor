/* The last step of the build: the site's function and settings, the licences, and the list of maps when it was fetched. */
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import './build-rooms.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
cpSync('site/worker.js', 'dist/_worker.js');
cpSync('site/_routes.json', 'dist/_routes.json');
cpSync('site/_headers', 'dist/_headers');
const licence = (title, file) => `${title}\n\n${readFileSync(file, 'utf8').trim()}\n\n${'-'.repeat(70)}\n\n`;
writeFileSync(
  'dist/licenses.txt',
  licence('The map editor and the test game', 'LICENSE') +
    licence('Inter, the font', 'node_modules/@fontsource-variable/inter/LICENSE') +
    licence('Box2D, inside the test game', 'public/game/box2d-licence.txt') +
    licence('Flag texture packs, the pictures of the test game', 'public/game/packs/LICENSE.txt'),
);
if (existsSync('maps-list/index.html')) {
  cpSync('maps-list', 'dist/maps', { recursive: true });
  /* the map finder puts "Open in the editor" on its maps when its page names an editor */
  const page = readFileSync('dist/maps/index.html', 'utf8').replace(/<meta name="open-in-editor"[^>]*>\s*/g, '');
  const told = page
    .replace('<link rel="stylesheet"', '<meta name="open-in-editor" content="../#f=">\n<link rel="stylesheet"')
    .replace(/<h1[ >]/, (h1) => `<a href="../">Back to the editor</a> ${h1}`);
  if (!told.includes('open-in-editor')) throw new Error('The page of the map finder looks different now: tools/finish.mjs must follow it.');
  writeFileSync('dist/maps/index.html', told);
  console.log('The list of maps is in dist/maps.');
}
console.log('Ready: npm start shows it.');
