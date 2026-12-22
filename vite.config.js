import { defineConfig } from 'vite';

/* The page works from any folder of any file server, so every address in it is relative. */
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', modulePreload: false, chunkSizeWarningLimit: 900 },
});
