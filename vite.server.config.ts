import { defineConfig } from 'vite';

/**
 * The world's server as one file for Node 22 (`npm run server:build` → dist-server/main.mjs), with `ws` and the
 * simulation inside: the server has Node but no node_modules. `deploy/ubatssim-deploy` takes the file.
 */
export default defineConfig({
  ssr: { noExternal: true, target: 'node' },
  publicDir: false,
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: {
      // ws loads these speed-ups only if they are there.
      external: ['bufferutil', 'utf-8-validate'],
      output: { entryFileNames: 'main.mjs', format: 'es', inlineDynamicImports: true },
    },
  },
});
