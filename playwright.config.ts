import { defineConfig, devices } from '@playwright/test';

/** Browsertests gegen den gebauten Server. `npm run e2e` baut ihn vorher. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'],
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    screenshot: 'only-on-failure',
    // Nur der Test fürs Funkloch schaltet ihn ein. Sonst sieht Playwright nicht jede Anfrage.
    serviceWorkers: 'block',
  },
});
