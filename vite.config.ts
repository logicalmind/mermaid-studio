import { defineConfig } from 'vite';

// Relative base so `dist/` can be opened from any path or sub-directory.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 0,
  },
  server: { port: 5175 },
});
