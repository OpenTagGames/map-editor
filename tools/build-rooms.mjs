/* Puts the room service (rooms/room.ts) into one file, dist-rooms/room.js. */
import { build } from 'vite';
import { fileURLToPath } from 'node:url';

await build({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: 'dist-rooms',
    target: 'es2022',
    minify: false,
    lib: { entry: 'rooms/room.ts', formats: ['es'], fileName: () => 'room.js' },
  },
});
