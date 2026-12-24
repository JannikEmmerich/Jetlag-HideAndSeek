import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { APP_NAME, type AppInfo } from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import { buildApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { readEnv } from '../src/env.ts';
import { lanAddress } from '../src/install.ts';

const KEY = 'k'.repeat(43);
const directory = mkdtempSync(join(tmpdir(), 'web-'));
let app: FastifyInstance;

beforeAll(async () => {
  writeFileSync(join(directory, 'index.html'), '<link rel="manifest" href="/api/manifest" />');
  app = await buildApp({
    env: readEnv({ HOST_PASSWORT: 'geheim-genug', DATEN_ORDNER: directory }),
    config,
    db: openDb(':memory:'),
    webDir: directory,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
});
afterAll(async () => {
  await app.close();
  rmSync(directory, { recursive: true });
});

const get = (url: string, headers = {}) => app.inject({ method: 'GET', url, headers });

describe('App auf dem Home-Bildschirm', () => {
  test('das Manifest nennt Namen, Symbole und Startseite', async () => {
    const response = await get('/api/manifest');
    expect(response.headers['content-type']).toContain('application/manifest+json');
    expect(response.json()).toMatchObject({
      name: APP_NAME,
      start_url: '/',
      display: 'standalone',
      lang: 'de',
    });
  });

  test('mit persönlichem Schlüssel startet die App gleich als diese Person', async () => {
    const page = await get(`/start/${KEY}`);
    expect(page.body).toBe(`<link rel="manifest" href="/api/manifest/${KEY}" />`);
    expect(page.headers['cache-control']).toBe('no-store');
    expect((await get(`/api/manifest/${KEY}`)).json()).toMatchObject({ start_url: `/start/${KEY}` });
  });

  test('ein kaputter Schlüssel kommt weder in die Seite noch ins Manifest', async () => {
    const nasty = encodeURIComponent('"><script>alert(1)</script>');
    expect((await get(`/start/${nasty}`)).body).toBe('<link rel="manifest" href="/api/manifest" />');
    expect((await get(`/api/manifest/${nasty}`)).statusCode).toBe(400);
  });
});

describe('Adressen', () => {
  test('WebSockets sind nur zum eigenen Server erlaubt', async () => {
    const policy = async (host: string) =>
      String((await get('/', { host })).headers['content-security-policy']).split('; ')[1];
    expect(await policy('spiel.example:8443')).toBe(
      "connect-src 'self' https://tiles.openfreemap.org ws://spiel.example:8443 wss://spiel.example:8443",
    );
    expect(await policy("x; script-src 'unsafe-inline'")).toBe(
      "connect-src 'self' https://tiles.openfreemap.org",
    );
  });

  test('nur wer über localhost kommt, erfährt die Adresse im WLAN', async () => {
    const info = async (host: string) => (await get('/api/info', { host })).json<AppInfo>();
    expect((await info('spiel.example')).lanOrigin).toBeNull();
    const own = lanAddress();
    const { lanOrigin } = await info('localhost:3000');
    if (own) expect(lanOrigin).toMatch(new RegExp(`^http://${own}:\\d+$`));
    else expect(lanOrigin).toBeNull();
  });

  const entry = (address: string, changes: Partial<NetworkInterfaceInfo> = {}) =>
    ({ address, family: 'IPv4', internal: false, ...changes }) as NetworkInterfaceInfo;

  test.each([
    ['WLAN vor Docker', { docker0: [entry('172.17.0.1')], en0: [entry('192.168.1.20')] }, '192.168.1.20'],
    ['Firmennetz', { en0: [entry('10.1.2.3')] }, '10.1.2.3'],
    ['nur Schleife', { lo: [entry('127.0.0.1', { internal: true })] }, null],
    ['nur öffentlich oder IPv6', { en0: [entry('203.0.113.7'), entry('fe80::1', { family: 'IPv6' } as never)] }, null],
  ])('%s', (_name, interfaces, expected) => {
    expect(lanAddress(interfaces)).toBe(expected);
  });
});
