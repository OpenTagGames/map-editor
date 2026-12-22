/* One file of the built page as an answer, for tools/serve.mjs and rooms/local.mjs. */
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIST = fileURLToPath(new URL('../dist', import.meta.url));
export const built = existsSync(join(DIST, 'index.html'));
/* the same rule as online: the page may ask nothing outside of its own address (site/_headers) */
const RULE = built ? /Content-Security-Policy: (.*)/.exec(readFileSync(join(DIST, '_headers'), 'utf8'))[1] : '';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export async function file(request) {
  let path = decodeURIComponent(new URL(request.url).pathname);
  if (path.endsWith('/')) path += 'index.html';
  const full = normalize(join(DIST, path));
  /* nothing outside of the folder, and not the site's own function */
  if (!full.startsWith(DIST + sep) || path.startsWith('/_')) return new Response('Not here.', { status: 404 });
  try {
    return new Response(await readFile(full), {
      headers: {
        'content-type': TYPES[extname(full)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
        'content-security-policy': RULE,
      },
    });
  } catch {
    return new Response('Not here.', { status: 404 });
  }
}
