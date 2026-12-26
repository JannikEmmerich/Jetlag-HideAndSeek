import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { regionSchema } from '@app/spiel';
import { centreJob, EXTRACT } from '../../../tests/helpers/job.ts';
import { answerFromSlowServer } from '../../../tests/helpers/overpass-recording.ts';
import { writePbf } from '../../../tests/helpers/pbf-writer.ts';

/** Das Skript, wie es jemand auf dem eigenen Rechner aufruft. */

const script = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'skript-'));
beforeAll(() => {
  writeFileSync(join(directory, 'auftrag.json'), JSON.stringify(centreJob()));
  writeFileSync(join(directory, 'kein-auftrag.json'), '{ "format": "spielgebiet" }');
  writeFileSync(join(directory, 'text.json'), 'Hallo');
});
afterAll(() => rmSync(directory, { recursive: true }));

function run(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { cwd: directory }, (error, out, err) => {
      resolve({ code: error ? Number(error.code) : 0, out, err });
    });
  });
}

test('mit OSM-Auszug entsteht eine gültige Gebietsdatei', async () => {
  const { code, out } = await run('auftrag.json', '--auszug', EXTRACT);
  expect(code).toBe(0);
  expect(out).toContain('Fertig: 38 Haltestellen, 40 Linien');
  expect(out).toContain('Lade diese Datei in der App hoch: gebiet-karlsruhe-mitte.json.gz');
  const file = gunzipSync(readFileSync(join(directory, 'gebiet-karlsruhe-mitte.json.gz')));
  expect(regionSchema.parse(JSON.parse(file.toString('utf8'))).name).toBe('Karlsruhe Mitte');
});

test('mit Overpass, eigener Adresse und eigenem User-Agent, auch wenn der Server langsam ist', async () => {
  const agents = new Set<string | undefined>();
  const server = createServer(async (request, response) => {
    agents.add(request.headers['user-agent']);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const answer = answerFromSlowServer(Buffer.concat(chunks).toString('utf8'));
    response.writeHead(answer.status).end(await answer.text());
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const { code, out, err } = await run(
      'auftrag.json',
      ...['--overpass', `http://127.0.0.1:${port}/api/interpreter`],
      ...['--user-agent', 'mein-import/1.0', '--ausgabe', 'overpass.json'],
    );
    expect(err).toBe('');
    expect(code).toBe(0);
    expect(out).toContain(`  127.0.0.1:${port} braucht zu lange, weiter mit kleineren Abfragen\n`);
  } finally {
    server.close();
  }
  expect([...agents]).toEqual(['mein-import/1.0']);
  const region = regionSchema.parse(JSON.parse(readFileSync(join(directory, 'overpass.json'), 'utf8')));
  expect(region.stations).toHaveLength(38);
});

test('sagt, wie viele Haltestellen zu prüfen sind', async () => {
  // Zwei verschiedene Haltestellen 40 m nebeneinander, die dritte liegt weiter weg.
  const stop = (id: number, lon: number, name: string) => ({ id, lon, lat: 49, tags: { name } });
  // Erst ab tausend Knoten im Feld gilt der Auszug dort als vollständig.
  const filler = Array.from({ length: 1000 }, (_, i) => ({ id: 100 + i, lon: 8.39 + i / 1e5, lat: 49.001 }));
  const pbf = writePbf({
    nodes: [stop(1, 8.4, 'Rathaus'), stop(2, 8.40055, 'Museum'), stop(3, 8.41, 'Bahnhof'), ...filler],
    relations: [
      {
        id: 1,
        members: [1, 2, 3].map((ref) => ({ type: 'n' as const, ref, role: 'stop' })),
        tags: { type: 'route', route: 'bus', ref: '1' },
      },
    ],
  });
  writeFileSync(join(directory, 'klein.osm.pbf'), pbf);
  const { code, out, err } = await run('auftrag.json', '--auszug', 'klein.osm.pbf');
  expect([code, err]).toEqual([0, '']);
  expect(out).toContain('Fertig: 3 Haltestellen, 1 Linien');
  expect(out).toContain('- Eine Haltestelle solltest du in der App prüfen.');
});

test.each([
  ['ohne Auftrag', [], 2, /Aufruf:/],
  ['unbekannte Option', ['auftrag.json', '--auszugg', 'x'], 1, /Der Aufruf stimmt nicht/],
  ['Auftrag fehlt', ['weg.json'], 1, /weg\.json lässt sich nicht lesen/],
  ['Auftrag ist Text', ['text.json'], 1, /text\.json ist keine Auftragsdatei/],
  ['falsche Datei', ['kein-auftrag.json'], 1, /kein-auftrag\.json ist keine gültige Auftragsdatei/],
  ['Auszug fehlt', ['auftrag.json', '--auszug', 'weg.osm.pbf'], 1, /Die Datei weg\.osm\.pbf gibt es nicht/],
  ['Auszug ist keiner', ['auftrag.json', '--auszug', 'text.json'], 1, /kein lesbarer OSM-Auszug/],
])('%s', async (_name, args, expected, message) => {
  const { code, out, err } = await run(...args);
  expect(code).toBe(expected);
  expect(out + err).toMatch(message);
  expect(err).not.toMatch(/\n\s+at /);
});
