import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, onTestFinished, test, vi } from 'vitest';
import { APP_NAME, type AppInfo } from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import { buildApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { readEnv } from '../src/env.ts';
import { lanAddress } from '../src/install.ts';

// So prüft der Test auch auf Rechnern etwas, die in keinem WLAN sind.
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  networkInterfaces: () => ({
    wlan: [entry('192.168.1.20', { cidr: '192.168.1.20/24' })],
    docker: [
      entry('172.18.0.2', { cidr: '172.18.0.2/16' }),
      entry('2001:db8:5::2', { family: 'IPv6', cidr: '2001:db8:5::2/64' }),
    ],
  }),
}));

const entry = (address: string, changes: object = {}) =>
  ({ address, family: 'IPv4', internal: false, ...changes }) as NetworkInterfaceInfo;

const KEY = 'k'.repeat(43);
const directory = mkdtempSync(join(tmpdir(), 'web-'));
let app: FastifyInstance;

const build = (changes: NodeJS.ProcessEnv = {}) =>
  buildApp({
    env: readEnv({ HOST_PASSWORT: 'geheim-genug', DATEN_ORDNER: directory, ...changes }),
    config,
    db: openDb(':memory:'),
    webDir: directory,
    passwordCost: 2,
  });

beforeAll(async () => {
  writeFileSync(join(directory, 'index.html'), '<link rel="manifest" href="/api/manifest" />');
  app = await build();
  await app.listen({ port: 0, host: '127.0.0.1' });
});
afterAll(async () => {
  await app.close();
  rmSync(directory, { recursive: true });
});

const get = (url: string, headers = {}, remoteAddress = '127.0.0.1') =>
  app.inject({ method: 'GET', url, headers, remoteAddress });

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

  test('nur wer am selben Rechner sitzt, erfährt die Adresse im WLAN', async () => {
    const lanOrigin = async (...request: [object, string?]) =>
      (await get('/api/info', ...request)).json<AppInfo>().lanOrigin;
    // Über IPv6 kommt derselbe Browser unter anderen Adressen an.
    for (const [host, ip] of [
      ['localhost:3000', '127.0.0.1'],
      ['localhost:3000', '::ffff:127.0.0.1'],
      ['[::1]:3000', '::1'],
    ]) {
      expect(await lanOrigin({ host }, ip)).toMatch(/^http:\/\/192\.168\.1\.20:\d+$/);
    }
    expect(await lanOrigin({ host: 'spiel.example' })).toBeNull();
    // Läuft die App in einem Container, ist ihre eigene Adresse von außen nicht zu erreichen.
    expect(await lanOrigin({ host: 'localhost' }, '172.18.0.3')).toBeNull();
    const forwarded = { host: 'localhost', 'x-forwarded-for': '172.18.0.1' };
    expect(await lanOrigin(forwarded, '172.18.0.3')).toBeNull();
  });

  const NEIGHBOURS = ['172.18.0.3', '::ffff:172.18.0.3', '2001:db8:5::3', '192.168.1.50'];
  const STRANGERS = ['203.0.113.7', '2001:db8:6::3', '10.0.0.7', 'fd00::3', 'fe80::3'];

  test.each([
    ['nur dem eigenen Rechner', {}, [], [...NEIGHBOURS, ...STRANGERS]],
    ['in Docker auch dem Netz des Containers', { PROXY_ADRESSE: 'eigenes-netz' }, NEIGHBOURS, STRANGERS],
    ['auf Wunsch einem anderen Rechner', { PROXY_ADRESSE: '10.0.0.7' }, ['10.0.0.7'], NEIGHBOURS],
  ])('wer da kommt, glaubt die App %s', async (_name, env, proxies, others) => {
    const behind = await build(env);
    onTestFinished(() => behind.close());
    const cookie = async (proxy: string) => {
      const response = await behind.inject({
        method: 'POST',
        url: '/api/login',
        payload: { password: 'geheim-genug' },
        headers: { 'x-forwarded-proto': 'https' },
        remoteAddress: proxy,
      });
      return response.headers['set-cookie'];
    };
    for (const proxy of ['127.0.0.1', '::1', '::ffff:127.0.0.1', ...proxies]) {
      expect(await cookie(proxy), proxy).toMatch(/Secure/);
    }
    for (const other of others) expect(await cookie(other), other).not.toMatch(/Secure/);
  });

  test('ein Proxy, den die App nicht kennt, steht einmal im Protokoll', async () => {
    const behind = await build();
    onTestFinished(() => behind.close());
    const warn = vi.spyOn(behind.log, 'warn');
    const visit = (remoteAddress: string) =>
      behind.inject({ url: '/api/info', headers: { 'x-forwarded-for': '203.0.113.7' }, remoteAddress });
    await visit('127.0.0.1');
    expect(warn).not.toHaveBeenCalled();
    await visit('::ffff:10.0.0.7');
    await visit('10.0.0.7');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain('PROXY_ADRESSE=10.0.0.7');
  });

  test('wer über einen Proxy ohne HTTPS kommt, landet bei HTTPS', async () => {
    // Der Tunnel reicht auch Kopfzeilen durch, die sich jemand ausgedacht hat.
    const visit = (proto: string) => {
      const forwarded = { 'x-forwarded-proto': proto, 'x-forwarded-host': 'fremd.example' };
      return get('/b/123456?x=1', { host: 'spiel.example', ...forwarded }, '172.18.0.3');
    };
    const { statusCode, headers } = await visit('http');
    expect(statusCode).toBe(308);
    expect(headers.location).toBe('https://spiel.example/b/123456?x=1');
    expect((await visit('https')).statusCode).toBe(200);
    // Im WLAN ohne Proxy gibt es kein HTTPS, dort bleibt es bei http.
    expect((await get('/b/123456', { host: '192.168.0.5:3000' }, '192.168.0.7')).statusCode).toBe(200);
  });

  test.each([
    ['WLAN vor Docker', { docker0: [entry('172.17.0.1')], en0: [entry('192.168.1.20')] }, '192.168.1.20'],
    ['Firmennetz', { en0: [entry('10.1.2.3')] }, '10.1.2.3'],
    ['nur Schleife', { lo: [entry('127.0.0.1', { internal: true })] }, null],
    ['nur öffentlich oder IPv6', { en0: [entry('203.0.113.7'), entry('fe80::1', { family: 'IPv6' })] }, null],
  ])('%s', (_name, interfaces, expected) => {
    expect(lanAddress(interfaces)).toBe(expected);
  });
});
