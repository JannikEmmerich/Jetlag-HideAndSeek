import { defineConfig } from '@playwright/test';
import base from '../../playwright.config.ts';

/** Prüft das fertige Image mit Caddy davor. Braucht Docker und die Ports 80 und 443. */
export default defineConfig(base, {
  testDir: '.',
  workers: 1,
  use: {
    baseURL: 'https://localhost',
    // Für localhost stellt sich Caddy das Zertifikat selbst aus, dem Browser ist es fremd.
    ignoreHTTPSErrors: true,
  },
});
