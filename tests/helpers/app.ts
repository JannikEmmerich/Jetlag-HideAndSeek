import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test as base, type BrowserContextOptions, type Page } from '@playwright/test';
import { CONFIG_DIR, EXTRACT } from './job.ts';
import { FakePushServices } from './push.ts';
import { fakeMap, fakeNominatim, fakeOverpass, type FakeService } from './services.ts';

/** Startet für jeden Test den gebauten Server mit leerer Datenbank und nachgebauten Diensten. */

export const PASSWORD = 'geheim-genug';

/** Adresse dieses Rechners, der der Browser ohne HTTPS so wenig traut wie einer im WLAN */
export const LAN_HOST = '0.0.0.0';
const OWN_HOSTS = ['localhost', '127.0.0.1', LAN_HOST];

const file = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

interface Services {
  overpass: FakeService;
  nominatim: FakeService;
  map: FakeService;
  pushRelay: FakeService;
}

export interface RunningApp extends Services {
  url: string;
  /** Die Push-Dienste von Google und Co. Hier legen Tests ihre Geräte an. */
  push: FakePushServices;
  /** Beendet den Server und startet ihn unter derselben Adresse auf denselben Daten neu. */
  restart: () => Promise<void>;
}

async function startServer(directory: string, services: Services, port = '0') {
  const server = spawn(process.execPath, [file('apps/server/dist/main.mjs')], {
    cwd: directory,
    env: {
      HOST_PASSWORT: PASSWORD,
      PORT: port,
      DATEN_ORDNER: join(directory, 'daten'),
      CONFIG_ORDNER: CONFIG_DIR,
      OVERPASS_URL: `${services.overpass.url}/api/interpreter`,
      NOMINATIM_URL: services.nominatim.url,
      KARTENSTIL_URL: `${services.map.url}/stil.json`,
      USER_AGENT: 'test-agent/1.0',
      NODE_OPTIONS: `--import ${pathToFileURL(file('tests/helpers/push-relay.ts'))}`,
      TEST_PUSH_URL: services.pushRelay.url,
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

/**
 * Sammelt Fehler, die auf der Seite niemand sieht. Kein Test spricht mit fremden Servern,
 * auch nicht aus Versehen.
 */
async function watch(page: Page, problems: string[]): Promise<void> {
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) problems.push(message.text());
  });
  await page.context().route(
    (url) => !OWN_HOSTS.includes(url.hostname) && url.protocol !== 'blob:',
    (route) => {
      problems.push(`Anfrage nach außen: ${route.request().url()}`);
      return route.abort();
    },
  );
}

interface Fixtures {
  app: RunningApp;
  /** Öffnet ein weiteres Handy mit eigenem Speicher. */
  person: (options?: BrowserContextOptions) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'app-'));
    mkdirSync(join(directory, 'daten', 'auszuege'), { recursive: true });
    copyFileSync(EXTRACT, join(directory, 'daten', 'auszuege', 'karlsruhe.osm.pbf'));
    const push = new FakePushServices(Date.now);
    const [overpass, nominatim, map, pushRelay] = await Promise.all([
      fakeOverpass(),
      fakeNominatim(),
      fakeMap(),
      push.serve(),
    ]);
    const services = { overpass, nominatim, map, pushRelay };
    let server = await startServer(directory, services);
    const { url } = server;
    const restart = async () => {
      await server.stop();
      server = await startServer(directory, services, new URL(url).port);
    };
    await use({ ...services, push, url, restart });
    await server.stop();
    await Promise.all(Object.values(services).map((service) => service.close()));
    rmSync(directory, { recursive: true });
  },
  baseURL: async ({ app }, use) => use(app.url),
  page: async ({ page }, use) => {
    const problems: string[] = [];
    await watch(page, problems);
    await use(page);
    expect(problems).toEqual([]);
  },
  person: async ({ browser, baseURL }, use) => {
    const problems: string[] = [];
    const pages: Page[] = [];
    await use(async (options) => {
      const context = await browser.newContext({ baseURL, ...options });
      const page = await context.newPage();
      await watch(page, problems);
      pages.push(page);
      return page;
    });
    await Promise.all(pages.map((page) => page.context().close()));
    expect(problems).toEqual([]);
  },
});

export { expect };

/** Meldet den Host an, ohne den Weg über das Formular. */
export async function logIn(page: Page): Promise<void> {
  const response = await page.request.post('/api/login', { data: { password: PASSWORD } });
  expect(response.ok()).toBe(true);
}
