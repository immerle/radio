import { defineConfig } from 'vite';

const script = (name: string) => new URL(`web/src/${name}.ts`, import.meta.url).pathname;

// Vite only bundles the scripts and styles. scripts/build-site.ts then writes the
// pages, with the names found in the manifest.
export default defineConfig({
  root: 'web',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    manifest: true,
    assetsInlineLimit: 0, // the CSP allows no inline asset
    chunkSizeWarningLimit: 600, // hls.js, only loaded when a browser needs it
    rollupOptions: { input: { site: script('site'), contribute: script('contribute') } },
  },
});
