import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { APP_NAME } from '../../packages/spiel/src/app-name.ts';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'app-name',
      transformIndexHtml: (html) => html.replaceAll('__APP_NAME__', APP_NAME),
    },
  ],
  server: { proxy: { '/api': `http://localhost:${process.env.PORT || 3000}` } },
  // MapLibre allein ist gut 1 MB groß und lädt erst mit der ersten Karte.
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
});
