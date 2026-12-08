import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the Python server (explore/server.py) serves /api.
const apiPort = process.env.EXPLORE_API_PORT ?? '23310';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  // MapLibre loads its worker from a file beside itself, which pre-bundling would break.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: {
    port: Number(process.env.EXPLORE_SITE_PORT ?? 23311),
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
});
