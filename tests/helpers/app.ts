import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';
import { CONFIG_DIR, EXTRACT } from './job.ts';
import { fakeMap, fakeNominatim, fakeOverpass, type FakeService } from './services.ts';

/** Startet für jeden Test den gebauten Server mit leerer Datenbank und nachgebauten Diensten. */

export const PASSWORD = 'geheim-genug';

const file = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

export interface RunningApp {
  url: string;
  overpass: FakeService;
  nominatim: FakeService;
  map: FakeService;
}

async function startServer(directory: string, services: Omit<RunningApp, 'url'>) {
  const server = spawn(process.execPath, [file('apps/server/dist/main.mjs')], {
    cwd: directory,
    env: {
      HOST_PASSWORT: PASSWORD,
      PORT: '0',
      DATEN_ORDNER: join(directory, 'daten'),
      CONFIG_ORDNER: CONFIG_DIR,
      OVERPASS_URL: `${services.overpass.url}/api/interpreter`,
      NOMINATIM_URL: services.nominatim.url,
      KARTENSTIL_URL: `${services.map.url}/stil.json`,
      USER_AGENT: 'test-agent/1.0',
    },
  });
  const log: string[] = [];
  server.stderr.on('data', (data: Buffer) => log.push(data.toString()));
  const url = await new Promise<string>((resolve, reject) => {
    createInterface(server.stdout).on('line', (line) => {
      log.push(line);
      const found = /läuft auf (http:\S+)/.exec(line);
      if (found) resolve(found[1]);
    });
    server.once('exit', () => reject(new Error(`Der Server startet nicht:\n${log.join('\n')}`)));
  });
  const stop = () =>
    new Promise((resolve) => {
      server.once('exit', resolve);
      server.kill();
    });
  return { url, stop };
}

export const test = base.extend<{ app: RunningApp }>({
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'app-'));
    mkdirSync(join(directory, 'daten', 'auszuege'), { recursive: true });
    copyFileSync(EXTRACT, join(directory, 'daten', 'auszuege', 'karlsruhe.osm.pbf'));
    const [overpass, nominatim, map] = await Promise.all([
      fakeOverpass(),
      fakeNominatim(),
      fakeMap(),
    ]);
    const server = await startServer(directory, { overpass, nominatim, map });
    await use({ url: server.url, overpass, nominatim, map });
    await server.stop();
    await Promise.all([overpass.close(), nominatim.close(), map.close()]);
    rmSync(directory, { recursive: true });
  },
  baseURL: async ({ app }, use) => use(app.url),
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    // Kein Test spricht mit fremden Servern, auch nicht aus Versehen.
    await page.route(
      (url) => !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'blob:',
      (route) => {
        problems.push(`Anfrage nach außen: ${route.request().url()}`);
        return route.abort();
      },
    );
    await use(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

/** Meldet den Host an, ohne den Weg über das Formular. */
export async function logIn(page: Page): Promise<void> {
  const response = await page.request.post('/api/login', { data: { password: PASSWORD } });
  expect(response.ok()).toBe(true);
}
