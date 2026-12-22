/* npm run maps: fetches the map finder (https://github.com/OpenTagGames/map-finder), a page with more than 90,000 maps of
   the community, into maps-list/. The next build puts it beside the editor as "Find a map". About 30 MB. */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FROM = 'https://codeload.github.com/OpenTagGames/map-finder/tar.gz/refs/heads/main',
  to = fileURLToPath(new URL('../maps-list', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'map-finder-'));
try {
  const answer = await fetch(FROM);
  if (!answer.ok) throw new Error(`The map finder could not be fetched (${answer.status}).`);
  writeFileSync(join(work, 'all.tar.gz'), Buffer.from(await answer.arrayBuffer()));
  const done = spawnSync('tar', ['-xzf', 'all.tar.gz', '--strip-components', '1'], { cwd: work });
  if (done.status || !existsSync(join(work, 'docs/index.html'))) throw new Error('What came is not the map finder.');
  rmSync(to, { recursive: true, force: true });
  cpSync(join(work, 'docs'), to, { recursive: true });
  console.log('The list of maps is here. Build again: npm run build');
} catch (e) {
  console.log(e.message);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
