import { describe, expect, test } from 'vitest';
import { centreJob } from '../../../tests/helpers/job.ts';
import { answerFromRecording } from '../../../tests/helpers/overpass-recording.ts';
import {
  ImportError,
  importRegion,
  OverpassSource,
  type OverpassOptions,
  type SourceSpec,
} from '../src/index.ts';

const box: [number, number, number, number] = [8.4, 49, 8.41, 49.01];

/** Antwortet der Reihe nach und merkt sich Anfragen und Wartezeiten. */
function scripted(answers: (() => Response | Promise<Response>)[], options: Partial<OverpassOptions> = {}) {
  const requests: RequestInit[] = [];
  const waits: number[] = [];
  const source = new OverpassSource({
    endpoint: 'https://overpass.example/api/interpreter',
    userAgent: 'test-agent/1.0',
    onWait: (seconds) => waits.push(seconds),
    sleep: async () => {},
    fetch: async (_url, init) => {
      requests.push(init!);
      return answers[Math.min(requests.length, answers.length) - 1]();
    },
    ...options,
  });
  return { source, requests, waits };
}

const empty = () => Response.json({ elements: [], osm3s: { timestamp_osm_base: '2026-12-01T00:00:00Z' } });
const status = (code: number) => () => new Response('', { status: code });

describe('Umgang mit dem Server', () => {
  test('meldet sich mit eigenem User-Agent und merkt sich den Datenstand', async () => {
    const { source, requests } = scripted([empty]);
    await source.loadBoundaries([9], box);
    expect(new Headers(requests[0].headers).get('user-agent')).toBe('test-agent/1.0');
    expect(requests[0].method).toBe('POST');
    expect(source.name).toBe('overpass.example');
    expect(source.dataTime).toBe('2026-12-01T00:00:00Z');
  });

  test.each([429, 502, 503, 504])('HTTP %i: wartet und versucht es noch einmal', async (code) => {
    const { source, requests, waits } = scripted([status(code), status(code), empty]);
    await source.loadBoundaries([9], box);
    expect(requests).toHaveLength(3);
    expect(waits).toEqual([30, 60]);
  });

  test('gibt nach drei Wartezeiten auf und nennt Auswege', async () => {
    const { source, requests, waits } = scripted([status(429)]);
    await expect(source.loadBoundaries([9], box)).rejects.toThrow(
      /overpass\.example ist überlastet\. .*Import-Skript auf deinem Rechner/,
    );
    expect(waits).toEqual([30, 60, 120]);
    expect(requests).toHaveLength(4);
  });

  test('ohne Verbindung genauso', async () => {
    const { source, waits } = scripted([() => Promise.reject(new TypeError('fetch failed'))]);
    await expect(source.loadBoundaries([9], box)).rejects.toThrow(/antwortet nicht/);
    expect(waits).toHaveLength(3);
  });

  test('eine Ablehnung wird nicht wiederholt', async () => {
    const { source, requests } = scripted([status(403)]);
    await expect(source.loadBoundaries([9], box)).rejects.toThrow(/abgelehnt \(HTTP 403\)/);
    expect(requests).toHaveLength(1);
  });

  test('eine abgebrochene Abfrage gilt nicht als Ergebnis, obwohl HTTP 200 kommt', async () => {
    const { source } = scripted([
      () =>
        Response.json({
          elements: [{ type: 'node', id: 1, lat: 49, lon: 8.4 }],
          remark: 'runtime error: Query timed out in "query" at line 3 after 181 seconds.',
        }),
    ]);
    await expect(source.loadBoundaries([9], box)).rejects.toThrow(/zu groß für overpass\.example/);
  });

  test.each([
    ['eine HTML-Seite', () => new Response('<html>Wartung</html>')],
    ['fremdes JSON', () => Response.json({ hello: 'world' })],
  ])('%s statt Daten', async (_name, answer) => {
    const { source } = scripted([answer]);
    await expect(source.loadBoundaries([9], box)).rejects.toThrow(/keine lesbaren Daten/);
  });

  test('Abbrechen wirkt auch während der Wartezeit', async () => {
    const abort = new AbortController();
    const { source, requests } = scripted([status(429)], {
      signal: abort.signal,
      sleep: undefined,
      onWait: () => setTimeout(() => abort.abort(new ImportError('Abgebrochen.')), 10),
    });
    await expect(source.loadBoundaries([9], box)).rejects.toThrow('Abgebrochen.');
    expect(requests).toHaveLength(1);
  });
});

test('die Anzeige sagt, was gerade passiert, auch beim Warten', async () => {
  const steps: string[] = [];
  let requests = 0;
  const spec: SourceSpec = {
    kind: 'overpass',
    endpoint: 'https://overpass.example/api/interpreter',
    userAgent: 'test-agent/1.0',
    sleep: async () => {},
    fetch: async (_url, init) => {
      requests++;
      if (requests === 1) return new Response('', { status: 504 });
      if (requests === 2) throw new TypeError('fetch failed');
      return answerFromRecording(String(init!.body));
    },
  };
  await importRegion(centreJob(), spec, { onStep: (step) => steps.push(step) });
  expect(steps).toEqual([
    'Linien und Haltestellen laden',
    'overpass.example ist überlastet, neuer Versuch in 30 s',
    'Linien und Haltestellen laden, 2. Versuch',
    'overpass.example antwortet nicht, neuer Versuch in 60 s',
    'Linien und Haltestellen laden, 3. Versuch',
    'Orte laden',
    'Puffer reicht nicht, weiter außen suchen: Aquarien, Gewässer',
    'Verwaltungsgrenzen laden',
    'Verwaltungsgrenzen zusammensetzen',
  ]);
});
