import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance, InjectOptions } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';
import {
  defaultEdits,
  jobSchema,
  type ImportState,
  type Region,
  type RegionSummary,
  type SetupInfo,
} from '@app/spiel';
import { CENTRE_REQUEST, config, EXTRACT } from '../../../tests/helpers/job.ts';
import { tinyRegion } from '../../../tests/helpers/region.ts';
import { fakeNominatim, fakeOverpass, type FakeService } from '../../../tests/helpers/services.ts';
import { buildApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { readEnv } from '../src/env.ts';

const PASSWORD = 'geheim-genug';

let overpass: FakeService;
let nominatim: FakeService;
beforeAll(async () => {
  [overpass, nominatim] = await Promise.all([fakeOverpass(), fakeNominatim()]);
});
afterAll(() => Promise.all([overpass.close(), nominatim.close()]));

let directory: string;
let app: FastifyInstance;
let cookie: string;

async function start(changes: NodeJS.ProcessEnv = {}): Promise<FastifyInstance> {
  const env = readEnv({
    HOST_PASSWORT: PASSWORD,
    DATEN_ORDNER: directory,
    OVERPASS_URL: `${overpass.url}/api/interpreter`,
    NOMINATIM_URL: nominatim.url,
    USER_AGENT: 'test-agent/1.0',
    ...changes,
  });
  return buildApp({ env, config, db: openDb(join(directory, 'spiel.db')), passwordCost: 2 });
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'server-'));
  mkdirSync(join(directory, 'auszuege'));
  copyFileSync(EXTRACT, join(directory, 'auszuege', 'karlsruhe.osm.pbf'));
  writeFileSync(join(directory, 'auszuege', 'kaputt.osm.pbf'), 'kein Auszug');
  app = await start();
  const response = await app.inject({ method: 'POST', url: '/api/login', payload: { password: PASSWORD } });
  cookie = String(response.headers['set-cookie']).split(';')[0];
});
afterEach(async () => {
  await app.close();
  rmSync(directory, { recursive: true });
});

const asHost = (options: InjectOptions) =>
  app.inject({ ...options, headers: { ...options.headers, cookie } });
const get = async <T>(url: string) => (await asHost({ method: 'GET', url })).json<T>();
const upload = (payload: Buffer) =>
  asHost({
    method: 'POST',
    url: '/api/regions',
    payload,
    headers: { 'content-type': 'application/octet-stream' },
  });

async function finished(): Promise<ImportState> {
  for (;;) {
    const state = await get<ImportState>('/api/import');
    if (state.status !== 'running') return state;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Zugang', () => {
  const routes: [InjectOptions['method'], string][] = [
    ['GET', '/api/setup'],
    ['GET', '/api/search?q=Karlsruhe'],
    ['GET', '/api/outline/R1001'],
    ['GET', '/api/import'],
    ['POST', '/api/import'],
    ['DELETE', '/api/import'],
    ['POST', '/api/job'],
    ['GET', '/api/import-script'],
    ['GET', '/api/regions'],
    ['POST', '/api/regions'],
    ['GET', '/api/regions/abc'],
    ['PATCH', '/api/regions/abc'],
    ['DELETE', '/api/regions/abc'],
    ['GET', '/api/regions/abc/data'],
    ['GET', '/api/regions/abc/file'],
    ['PUT', '/api/regions/abc/edits'],
  ];
  test.each(routes)('%s %s nur für den Host', async (method, url) => {
    const response = await app.inject({ method, url });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'Bitte melde dich als Host an.' });
  });

  test('die Liste oben ist vollständig', () => {
    // Eine neue Adresse in app.ts fällt hier auf, bis sie oben mit geprüft wird.
    const source = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
    const inCode = [
      ...source.matchAll(/\b(?:app|host)\.(get|post|put|patch|delete)\b[^(]*\(\s*'(\/api\/[^']*)'/g),
    ].map(([, method, url]) => `${method.toUpperCase()} ${url}`);
    const tested = routes.map(([method, url]) =>
      `${method} ${url.split('?')[0]}`.replace('/abc', '/:id').replace('R1001', ':osm'),
    );
    const open = ['GET /api/info', 'POST /api/login', 'POST /api/logout'];
    expect(inCode.sort()).toEqual([...tested, ...open].sort());
  });

  test('das Cookie ist für Skripte und fremde Seiten unsichtbar', async () => {
    const login = (headers: Record<string, string> = {}) =>
      app.inject({ method: 'POST', url: '/api/login', payload: { password: PASSWORD }, headers });
    expect((await login()).headers['set-cookie']).toMatch(/HttpOnly; SameSite=Strict$/);
    expect((await login({ 'x-forwarded-proto': 'https' })).headers['set-cookie']).toMatch(/Secure/);
  });

  test('falsches Passwort, nach zehn Versuchen Sperre auch fürs richtige', async () => {
    const login = (password: string) =>
      app.inject({ method: 'POST', url: '/api/login', payload: { password } });
    for (let i = 0; i < 10; i++) expect((await login('falsch')).statusCode).toBe(401);
    const blocked = await login(PASSWORD);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().message).toBe('Zu viele Versuche. Warte zehn Minuten.');
  });

  test('hinter einem Proxy trifft die Sperre nur den, der falsch rät', async () => {
    await app.close();
    app = await start({ PROXY_ADRESSE: '172.18.0.0/16' });
    const login = (password: string, forwarded: string) =>
      app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { password },
        headers: { 'x-forwarded-for': forwarded },
        remoteAddress: '172.18.0.3',
      });
    // Alles vor der letzten Adresse kann sich jemand ausgedacht haben, die letzte setzt der Proxy.
    for (let i = 0; i < 10; i++) await login('falsch', `198.51.100.${i}, 203.0.113.7`);
    expect((await login(PASSWORD, '203.0.113.7')).statusCode).toBe(429);
    expect((await login(PASSWORD, '203.0.113.8')).statusCode).toBe(200);
  });

  test('ohne Proxy hilft es nicht, sich bei jedem Versuch eine Adresse auszudenken', async () => {
    const guess = async (i: number) => {
      const { statusCode } = await app.inject({
        method: 'POST',
        url: '/api/login',
        payload: { password: `falsch ${i}` },
        headers: { 'x-forwarded-for': `198.51.100.${i}` },
        remoteAddress: '192.168.1.50',
      });
      return statusCode;
    };
    for (let i = 0; i < 10; i++) expect(await guess(i)).toBe(401);
    expect(await guess(10)).toBe(429);
  });

  test('fremde Seiten können im Namen des Hosts nichts auslösen', async () => {
    const attempt = (site: string) =>
      asHost({ method: 'DELETE', url: '/api/import', headers: { 'sec-fetch-site': site } });
    expect((await attempt('cross-site')).statusCode).toBe(403);
    expect((await attempt('same-site')).statusCode).toBe(403);
    expect((await attempt('same-origin')).statusCode).toBe(200);
  });

  test('Abmelden wirkt auf dem Server, nicht nur im Browser', async () => {
    await asHost({ method: 'POST', url: '/api/logout' });
    expect((await asHost({ method: 'GET', url: '/api/regions' })).statusCode).toBe(401);
  });
});

describe('Ortssuche', () => {
  test('Suche und Umriss', async () => {
    const hits = await get<{ osm: string }[]>('/api/search?q=Karlsruhe');
    expect(hits.map((h) => h.osm)).toEqual(['R1001', 'N1002']);
    const outline = await get<{ area: unknown }>('/api/outline/R1001');
    expect(outline.area).toEqual(CENTRE_REQUEST.area);
    expect(nominatim.requests.every((r) => r.userAgent === 'test-agent/1.0')).toBe(true);
  });

  test('ohne eingetragenen Dienst ist sie aus, statt heimlich einen zu fragen', async () => {
    await app.close();
    const before = nominatim.requests.length;
    app = await start({ NOMINATIM_URL: '' });
    expect((await get<SetupInfo>('/api/setup')).search).toBe(false);
    const response = await asHost({ method: 'GET', url: '/api/search?q=Karlsruhe' });
    expect(response.statusCode).toBe(404);
    expect(nominatim.requests).toHaveLength(before);
  });
});

describe('Import', () => {
  const begin = (source: unknown, request: unknown = CENTRE_REQUEST) =>
    asHost({ method: 'POST', url: '/api/import', payload: { request, source } as object });

  test('aus einem Auszug auf dem Server', async () => {
    const { extracts } = await get<SetupInfo>('/api/setup');
    expect(extracts).toEqual([
      { file: 'kaputt.osm.pbf', sizeMb: 0 },
      { file: 'karlsruhe.osm.pbf', sizeMb: 1 },
    ]);
    const response = await begin({ kind: 'extract', file: 'karlsruhe.osm.pbf' });
    expect(response.json<ImportState>()).toMatchObject({ status: 'running', name: 'Karlsruhe Mitte' });
    const second = await begin({ kind: 'overpass' });
    expect(second.statusCode).toBe(409);
    expect(second.json().message).toBe('Es läuft schon ein Import („Karlsruhe Mitte“).');

    const state = await finished();
    expect(state.status).toBe('done');
    const [summary] = await get<RegionSummary[]>('/api/regions');
    expect(state).toMatchObject({ regionId: summary.id });
    expect(summary).toMatchObject({ name: 'Karlsruhe Mitte', source: { kind: 'extract' } });
    expect(summary.stations).toBeGreaterThan(30);
  });

  test('über Overpass, mit dem eingestellten User-Agent', async () => {
    await begin({ kind: 'overpass' });
    expect(await finished()).toMatchObject({ status: 'done' });
    const { length } = overpass.requests;
    expect(length).toBeGreaterThan(0);
    expect(overpass.requests.every((r) => r.userAgent === 'test-agent/1.0')).toBe(true);
    // Danach kommt alles vom eigenen Server.
    const [{ id }] = await get<RegionSummary[]>('/api/regions');
    const packed = await asHost({ method: 'GET', url: `/api/regions/${id}/data` });
    expect(packed.headers['content-encoding']).toBe('gzip');
    const region = JSON.parse(gunzipSync(packed.rawPayload).toString('utf8')) as Region;
    expect(region.stations).toHaveLength(38);
    expect(overpass.requests).toHaveLength(length);
  });

  test('worauf der Import wartet, steht beim laufenden Schritt', async () => {
    const { answer } = overpass;
    onTestFinished(() => {
      overpass.answer = answer;
    });
    overpass.answer = () => new Response('', { status: 429 });
    await begin({ kind: 'overpass' });
    await vi.waitFor(async () => {
      const host = new URL(overpass.url).host;
      expect(await get('/api/import')).toMatchObject({
        steps: ['Linien und Haltestellen laden'],
        share: 0,
        note: `${host} ist überlastet, neuer Versuch in 30 s`,
      });
    }, 10_000);
    await asHost({ method: 'DELETE', url: '/api/import' });
  });

  test('ein kaputter Auszug liefert eine Meldung, danach geht es weiter', async () => {
    await begin({ kind: 'extract', file: 'kaputt.osm.pbf' });
    const state = await finished();
    expect(state).toMatchObject({ status: 'failed', name: 'Karlsruhe Mitte' });
    expect(state).toHaveProperty('message', expect.stringMatching(/kein lesbarer OSM-Auszug/));
    await asHost({ method: 'DELETE', url: '/api/import' });
    expect(await get('/api/import')).toEqual({ status: 'idle' });
    expect((await begin({ kind: 'extract', file: 'karlsruhe.osm.pbf' })).statusCode).toBe(200);
    expect((await finished()).status).toBe('done');
  });

  test('Abbrechen hinterlässt nichts', async () => {
    await begin({ kind: 'extract', file: 'karlsruhe.osm.pbf' });
    const response = await asHost({ method: 'DELETE', url: '/api/import' });
    expect(response.json()).toEqual({ status: 'idle' });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await get('/api/regions')).toEqual([]);
  });

  test('nur Auszüge aus dem Ordner, keine anderen Dateien', async () => {
    for (const file of ['../spiel.db', '/etc/passwd', '../auszuege/karlsruhe.osm.pbf', 'weg.osm.pbf']) {
      expect((await begin({ kind: 'extract', file })).statusCode).toBe(404);
    }
  });

  test.each([
    ['ohne Verkehrsmittel', { selectedModes: [] }, 'request › selectedModes: Wähle mindestens ein Verkehrsmittel'],
    ['unbekanntes Verkehrsmittel', { selectedModes: ['seilbahn'] }, /„seilbahn“ steht nicht mehr in der Konfiguration/],
    ['ohne Namen', { name: ' ' }, 'request › name: Der Name fehlt'],
    ['ohne Fläche', { area: [] }, /Die Fläche fehlt/],
  ])('%s', async (_name, change, message) => {
    const response = await begin({ kind: 'overpass' }, { ...CENTRE_REQUEST, ...change });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toMatch(message);
  });

  test('die Auftragsdatei fürs Skript', async () => {
    const response = await asHost({ method: 'POST', url: '/api/job', payload: CENTRE_REQUEST });
    expect(response.headers['content-disposition']).toBe('attachment; filename="auftrag-karlsruhe-mitte.json"');
    expect(jobSchema.parse(JSON.parse(response.body)).selectedModes).toEqual(['tram', 'bus']);
  });
});

describe('Gebiete', () => {
  test('hochladen, streichen, umbenennen, herunterladen, löschen', async () => {
    const response = await upload(Buffer.from(JSON.stringify(tinyRegion())));
    expect(response.statusCode).toBe(200);
    const { id } = response.json<RegionSummary>();
    const edits = { ...defaultEdits(tinyRegion()), placesOff: ['park/w1'] };
    const saved = await asHost({ method: 'PUT', url: `/api/regions/${id}/edits`, payload: edits });
    expect(saved.json()).toMatchObject({ places: 1 });
    await asHost({ method: 'PATCH', url: `/api/regions/${id}`, payload: { name: 'Übungsgebiet' } });
    const file = await asHost({ method: 'GET', url: `/api/regions/${id}/file` });
    expect(file.headers['content-disposition']).toBe(
      'attachment; filename="gebiet-uebungsgebiet.json.gz"',
    );
    const region = JSON.parse(gunzipSync(file.rawPayload).toString('utf8')) as Region;
    expect(region).toMatchObject({ name: 'Übungsgebiet', edits });
    await asHost({ method: 'DELETE', url: `/api/regions/${id}` });
    expect((await asHost({ method: 'GET', url: `/api/regions/${id}` })).statusCode).toBe(404);
  });

  test('Haltestellen nachbessern, aber nicht mit unbrauchbaren Angaben', async () => {
    const { id } = (await upload(Buffer.from(JSON.stringify(tinyRegion())))).json<RegionSummary>();
    const save = (changes: object) =>
      asHost({
        method: 'PUT',
        url: `/api/regions/${id}/edits`,
        payload: { ...defaultEdits(tinyRegion()), ...changes },
      });
    const good = { stationNames: { n1: 'Dorfanger', x1: 'ZOB' }, stopsMoved: { n22: 'x1' }, stationsChecked: ['n3'] };
    expect((await save(good)).json()).toMatchObject({ stations: 2 });
    for (const bad of [{ stationNames: { n1: ' ' } }, { stationNames: { park: 'P' } }, { stopsMoved: { n22: 'neu' } }]) {
      expect((await save(bad)).statusCode).toBe(400);
    }
    expect(await get(`/api/regions/${id}`)).toMatchObject({ edits: good });
  });

  test('alles übersteht einen Neustart', async () => {
    const { id } = (await upload(Buffer.from(JSON.stringify(tinyRegion())))).json<RegionSummary>();
    await app.close();
    app = await start();
    expect(await get(`/api/regions/${id}`)).toMatchObject({ summary: { name: 'Testdorf' } });
  });

  test('leere, kaputte und zu große Dateien', async () => {
    expect((await upload(Buffer.alloc(0))).json().message).toBe('Die Datei ist leer.');
    expect((await upload(Buffer.from('Hallo'))).json().message).toMatch(/Das ist keine Gebietsdatei/);
    const big = await upload(Buffer.alloc(61 * 1024 * 1024));
    expect(big.statusCode).toBe(413);
    expect(big.json().message).toBe('Die Datei ist zu groß.');
    expect(await get('/api/regions')).toEqual([]);
  });
});

describe('Überlastung', () => {
  test('große Anfragen nimmt der Server nur vom Host an', async () => {
    const payload = Buffer.alloc(100 * 1024);
    for (const url of ['/api/login', '/api/join', '/api/play/push', '/api/gibtsnicht']) {
      for (const type of ['application/json', 'application/octet-stream']) {
        const headers = { 'content-type': type };
        const { statusCode } = await app.inject({ method: 'POST', url, payload, headers });
        expect(statusCode, `${url} ${type}`).toBe(413);
      }
    }
    const corner = (i: number) => [8.4 + Math.cos(i / 1000) / 100, 49 + Math.sin(i / 1000) / 100];
    const area = [[[...Array.from({ length: 6000 }, (_, i) => corner(i)), corner(0)]]];
    const request = { ...CENTRE_REQUEST, area };
    expect(JSON.stringify(request).length).toBeGreaterThan(200 * 1024);
    const job = await asHost({ method: 'POST', url: '/api/job', payload: request });
    expect(job.statusCode).toBe(200);
  });

  test('wer mittendrin aufhört zu senden oder zu lesen, wird irgendwann getrennt', () => {
    const { requestTimeout, timeout } = app.server;
    for (const limit of [requestTimeout, timeout]) {
      // Ein großes Gebiet darf über eine langsame Leitung dauern.
      expect(limit).toBeGreaterThanOrEqual(5 * 60_000);
      expect(limit).toBeLessThanOrEqual(15 * 60_000);
    }
  });
});

describe('Antworten allgemein', () => {
  test('nur der Kartenserver darf eingebunden werden, und er erfährt die Adresse nicht', async () => {
    const { headers } = await app.inject('/api/info');
    expect(headers['content-security-policy']).toContain(
      "connect-src 'self' https://tiles.openfreemap.org ws://localhost:80 wss://localhost:80;",
    );
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['cache-control']).toBe('no-store');
  });

  test('wer einmal über HTTPS da war, kommt nicht mehr ohne', async () => {
    const visit = (headers = {}) => app.inject({ url: '/api/info', headers });
    const { headers } = await visit({ 'x-forwarded-proto': 'https' });
    expect(headers['strict-transport-security']).toBe('max-age=15552000');
    // Im WLAN ohne Proxy gibt es kein HTTPS.
    expect((await visit()).headers).not.toHaveProperty('strict-transport-security');
  });

  test('das gilt auch hinter einem Proxy, den die App nicht kennt', async () => {
    const { headers } = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { password: PASSWORD },
      headers: { 'x-forwarded-proto': 'https' },
      remoteAddress: '10.0.0.7',
    });
    expect(headers['set-cookie']).toMatch(/; Secure/);
    expect(headers['strict-transport-security']).toBe('max-age=15552000');
  });

  test('unbekannte Adressen und unlesbare Anfragen', async () => {
    expect((await app.inject('/api/gibtsnicht')).json()).toEqual({ message: 'Diese Adresse gibt es nicht.' });
    const response = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: '{kaputt',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('Der Server hat die Anfrage nicht verstanden.');
  });

  test('beenden geht sofort, auch wenn ein Browser eine Verbindung auf Vorrat offen hält', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const spare = connect((app.server.address() as AddressInfo).port, '127.0.0.1');
    await Promise.all([once(spare, 'connect'), once(app.server, 'connection')]);
    const closed = once(spare, 'close');
    await app.close();
    await closed;
  });
});
