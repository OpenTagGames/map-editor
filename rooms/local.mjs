/* npm run together: the page with "Draw together" and "My maps on other devices", on this computer, without an account.
   What is shared is kept in the folder .rooms.   node rooms/local.mjs [port] [--friends]
   --friends: other computers in your network can open it too. */
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Miniflare, Response } from 'miniflare';
import { built, file } from '../tools/files.mjs';

if (!built) {
  console.log('Build the page first: npm run build');
  process.exit(1);
}
const at = (path) => fileURLToPath(new URL(path, import.meta.url)),
  friends = process.argv.includes('--friends'),
  port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 4174);
const theirs = (className) => ({ className, scriptName: 'rooms', useSQLite: true }),
  own = (className) => ({ className, useSQLite: true });
const common = { modules: true, compatibilityDate: '2026-08-01' };
const service = new Miniflare({
  host: friends ? '::' : '127.0.0.1',
  port,
  cf: false,
  durableObjectsPersist: at('../.rooms'),
  workers: [
    {
      ...common,
      name: 'site',
      scriptPath: at('../dist/_worker.js'),
      modulesRoot: at('../dist'),
      durableObjects: { ROOMS: theirs('Room'), SHELVES: theirs('Shelf') },
      serviceBindings: {
        ASSETS: async (r) => {
          const a = await file(r);
          return new Response(await a.arrayBuffer(), { status: a.status, headers: Object.fromEntries(a.headers) });
        },
      },
    },
    {
      ...common,
      name: 'rooms',
      scriptPath: at('../dist-rooms/room.js'),
      modulesRoot: at('../dist-rooms'),
      durableObjects: { ROOMS: own('Room'), SHELVES: own('Shelf'), METER: own('Meter') },
    },
  ],
});
await service.ready;
console.log(`The map editor with "Draw together" is at http://localhost:${port}  (Ctrl+C ends it)`);
if (friends)
  for (const l of Object.values(networkInterfaces()))
    for (const n of l ?? [])
      if (n.family === 'IPv4' && !n.internal) console.log(`For friends in your network: http://${n.address}:${port}`);
for (const end of ['SIGINT', 'SIGTERM'])
  process.on(end, async () => {
    await service.dispose();
    process.exit(0);
  });
