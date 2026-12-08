import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the Python server (explore/server.py) serves /api.
const apiPort = process.env.EXPLORE_API_PORT ?? '23310';

// MapLibre loads its worker from a file beside its own module (assets/), which the build does not
// emit on its own: copy it there, or every map in the built site stays empty.
const maplibreWorker = {
  name: 'maplibre-worker',
  apply: 'build' as const,
  generateBundle() {
    const file = path.resolve(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
    (this as any).emitFile({ type: 'asset', fileName: 'assets/maplibre-gl-worker.mjs', source: fs.readFileSync(file) });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), maplibreWorker],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  // MapLibre loads its worker from a file beside itself, which pre-bundling would break.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: {
    port: Number(process.env.EXPLORE_SITE_PORT ?? 23311),
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
});
