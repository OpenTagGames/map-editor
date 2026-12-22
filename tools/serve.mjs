/* npm start: shows the built page on this computer. Nothing to set up, and no internet is needed. Only "Open a map" by
   number or name asks the community's map site (site/worker.js does it).   node tools/serve.mjs [port] */
import { createServer } from 'node:http';
import { built, file } from './files.mjs';
import site from '../site/worker.js';

if (!built) {
  console.log('Build the page first: npm run build');
  process.exit(1);
}
const port = Number(process.argv[2] ?? 4173);
const server = createServer(async (question, answer) => {
  const parts = [];
  for await (const part of question) parts.push(part);
  const body = parts.length ? Buffer.concat(parts) : undefined;
  const request = new Request(`http://${question.headers.host}${question.url}`, {
    method: question.method,
    headers: question.headers,
    body,
  });
  let r;
  try {
    r = await site.fetch(request, { ASSETS: { fetch: file } }, { waitUntil() {} });
  } catch {
    r = new Response('Not here.', { status: 404 });
  }
  answer.writeHead(r.status, Object.fromEntries(r.headers));
  answer.end(Buffer.from(await r.arrayBuffer()));
});
server.on('error', (e) => {
  console.log(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Try another: npm start -- ${port + 1}` : e.message);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`The map editor is at http://localhost:${server.address().port}  (Ctrl+C ends it)`));
