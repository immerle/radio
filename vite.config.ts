import { defineConfig } from 'vite';

const page = (name: string) => new URL(`web/${name}.html`, import.meta.url).pathname;

export default defineConfig({
  root: 'web',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0, // the CSP allows no inline asset
    chunkSizeWarningLimit: 600, // hls.js, only loaded when a browser needs it
    rollupOptions: { input: { index: page('index'), contribute: page('contribute'), 404: page('404') } },
  },
});
