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
  server: { proxy: { '/api': { target: `http://localhost:${process.env.PORT || 3000}`, ws: true } } },
  build: {
    target: 'es2022',
    // MapLibre allein ist gut 1 MB groß und lädt erst mit der ersten Karte.
    chunkSizeWarningLimit: 1600,
    // Reißt so ein Vorabladen ab, merkt sich Safari das, und auch neu laden hilft nicht mehr:
    // https://bugs.webkit.org/show_bug.cgi?id=270357
    modulePreload: false,
  },
});
