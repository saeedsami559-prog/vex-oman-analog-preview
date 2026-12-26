/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Writes field-precache.json: every file the field check page (#/field) needs to open with no network,
 * so public/sw.js can cache them at install and the page can say "ready offline" only when they are cached.
 */
function fieldPrecache(): Plugin {
  return {
    name: 'field-precache',
    apply: 'build',
    generateBundle(_o, bundle) {
      const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
      const byName = new Map(chunks.map((c) => [c.fileName, c]));
      const files = new Set<string>(['index.html', 'data/oman_grid.json', 'data/cell_layers.json', 'data/sites.json']);
      const walk = (name: string) => {
        const c = byName.get(name);
        if (!c || files.has(name)) return;
        files.add(name);
        const meta = (c as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata;
        meta?.importedCss?.forEach((f) => files.add(f));
        c.imports.forEach(walk);
      };
      const field = chunks.find((c) => c.facadeModuleId?.replace(/\\/g, '/').endsWith('/src/pages/Field.tsx'));
      if (!field) this.error('field-precache: the Field page chunk was not found');
      chunks.filter((c) => c.isEntry).forEach((c) => walk(c.fileName));
      walk(field!.fileName);
      this.emitFile({ type: 'asset', fileName: 'field-precache.json', source: JSON.stringify({ files: [...files].sort() }, null, 1) + '\n' });
    },
  };
}

// Relative base so the build works on GitHub Pages (/repo-name/) and Firebase alike.
export default defineConfig({
  base: './',
  plugins: [react(), fieldPrecache()],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: { manualChunks: { maps: ['leaflet', 'react-leaflet'] } },
    },
  },
  server: { port: 5173, strictPort: true },
  test: { environment: 'node' },
});
