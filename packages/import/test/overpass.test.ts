import { beforeAll, describe, expect, test } from 'vitest';
import type { Bbox, LonLat, Region } from '@app/spiel';
import { centreJob } from '../../../tests/helpers/job.ts';
import {
  answerFromRecording,
  answerFromSlowServer,
} from '../../../tests/helpers/overpass-recording.ts';
import {
  importRegion,
  OverpassSource,
  type OverpassElement,
  type PlaceRequest,
} from '../src/index.ts';

type Answer = (body: string, n: number) => Response | Promise<Response>;

/** Ein ganzer Import. Jede Meldung für die Anzeige kommt als Text mit in die Liste. */
async function importFrom(answer: Answer) {
  const shown: string[] = [];
  let requests = 0;
  const region = await importRegion(
    centreJob(),
    {
      kind: 'overpass',
      endpoint: 'https://overpass.example/api/interpreter',
      userAgent: 'test-agent/1.0',
      sleep: async () => {},
      fetch: async (_url, init) => answer(String(init!.body), ++requests),
    },
    {
      now: () => new Date('2026-12-26T12:00:00Z'),
      onStep: (step, _share, note) => {
        const text = note ? `${step}: ${note}` : step;
        if (shown.at(-1) !== text) shown.push(text);
      },
    },
  );
  return { region, requests, shown };
}

test('die Anzeige sagt, was gerade passiert, auch beim Warten', async () => {
  const { shown } = await importFrom((body, n) => {
    if (n === 1) return new Response('', { status: 504 });
    if (n === 2) return Promise.reject(new TypeError('fetch failed'));
    return answerFromRecording(body);
  });
  expect(shown).toEqual([
    'Linien und Haltestellen laden',
    'Linien und Haltestellen laden: overpass.example ist überlastet, neuer Versuch in 30 s',
    'Linien und Haltestellen laden: 2. Versuch',
    'Linien und Haltestellen laden: overpass.example antwortet nicht, neuer Versuch in 60 s',
    'Linien und Haltestellen laden: 3. Versuch',
    'Linien und Haltestellen laden',
    'Orte laden',
    'Puffer reicht nicht, weiter außen suchen: Aquarien, Gewässer',
    'Verwaltungsgrenzen laden',
    'Verwaltungsgrenzen zusammensetzen',
  ]);
});

describe('ein langsamer Server, der nur kleine Abfragen schafft', () => {
  let fast: { region: Region; requests: number };
  let slow: { region: Region; requests: number; shown: string[] };
  beforeAll(async () => {
    [fast, slow] = await Promise.all([
      importFrom(answerFromRecording),
      importFrom(answerFromSlowServer),
    ]);
  });

  test('liefert in vielen Stücken genau dasselbe Gebiet', () => {
    expect(fast.requests).toBe(11);
    expect(slow.requests).toBeGreaterThan(4 * fast.requests);
    expect(slow.region).toEqual(fast.region);
  });

  test('die Anzeige nennt den Grund, warum es dauert', () => {
    expect(slow.shown).toContain(
      'Linien und Haltestellen laden: overpass.example braucht zu lange, weiter mit kleineren Abfragen',
    );
  });
});

/** Beantwortet alles leer und merkt sich die Abfragen. */
function recorder(answer: (query: string) => OverpassElement[] = () => []) {
  const queries: string[] = [];
  const source = new OverpassSource({
    endpoint: 'https://overpass.example/api/interpreter',
    userAgent: 'test-agent/1.0',
    fetch: async (_url, init) => {
      const query = new URLSearchParams(String(init!.body)).get('data')!;
      queries.push(query);
      return Response.json({ elements: answer(query) });
    },
  });
  return { source, queries };
}

/** Etwa 220 × 250 km */
const BADEN_WUERTTEMBERG: Bbox = [7.51, 47.53, 10.5, 49.79];
/** Etwa 640 × 870 km */
const GERMANY: Bbox = [5.87, 47.27, 15.04, 55.1];

/** Jede Seite ist entweder außen oder zugleich die Seite einer Nachbarkachel. */
function expectNoGaps(tiles: string[][], [, , maxLon, maxLat]: Bbox) {
  for (const [south, west, north, east] of tiles) {
    expect(
      Number(north) === maxLat || tiles.some((t) => t[0] === north && t[1] === west),
    ).toBe(true);
    expect(Number(east) === maxLon || tiles.some((t) => t[1] === east && t[0] === south)).toBe(
      true,
    );
  }
}

test('ein großes Gebiet wird in Kacheln ohne Lücke abgesucht', async () => {
  const { source, queries } = recorder();
  await source.loadTransit([{ any: [{ route: ['tram'] }], none: [] }], BADEN_WUERTTEMBERG);
  const tiles = queries.map((q) => /\(([\d.,]+)\);\)->\.r/.exec(q)![1].split(','));
  expect(tiles).toHaveLength(9);
  expectNoGaps(tiles, BADEN_WUERTTEMBERG);
});

test('Flüsse und Grenzen eines ganzen Landes kommen Kachel für Kachel', async () => {
  const load = async (bbox: Bbox) => {
    const { source, queries } = recorder();
    const wanted = (key: string, withCourse: boolean): PlaceRequest => ({
      filter: { any: [{ [key]: ['a'] }, { [key]: ['b'] }], none: [] },
      bbox,
      withCourse,
    });
    await source.loadPlaces([wanted('waterway', true), wanted('leisure', false)]);
    const courses = queries.filter((q) => q.includes('geom'));
    expect(queries.length - courses.length).toBe(1);
    return courses;
  };
  expect(await load(BADEN_WUERTTEMBERG)).toHaveLength(1);

  const courses = await load(GERMANY);
  expect(courses).toHaveLength(9);
  for (const rule of ['"a"', '"b"']) {
    const tiles = courses.map((q) =>
      new RegExp(`way\\["waterway"=${rule}\\]\\(([\\d.,]+)\\)`).exec(q)![1].split(','),
    );
    expectNoGaps(tiles, GERMANY);
  }
  // Der Verlauf endet am Rand des Rechtecks und nicht an der Kachel.
  for (const query of courses) expect(query).toContain('geom(47.27000,5.87000,55.10000,15.04000)');
});

test('Linien und Grenzen kommen in Päckchen, jede nur einmal', async () => {
  const { source, queries } = recorder((query) =>
    query.includes('out ids;')
      ? Array.from({ length: 450 }, (_, i) => ({ type: 'relation', id: i + 1 }))
      : [],
  );
  await source.loadTransit([{ any: [{ route: ['bus'] }], none: [] }], BADEN_WUERTTEMBERG);
  const packages = queries.flatMap(
    (q) => /rel\(id:([\d,]+)\)/.exec(q)?.[1].split(',').length ?? [],
  );
  expect(packages).toEqual([200, 200, 50]);
});

test('fehlende Namen kommen in Päckchen, jeder nur einmal', async () => {
  const elements: OverpassElement[] = [
    { type: 'node', id: 1, lat: 49, lon: 8.4, tags: { railway: 'halt', name: 'Kelterstraße' } },
    { type: 'node', id: 2, lat: 49, lon: 8.5, tags: { highway: 'bus_stop', name: 'Kelter' } },
    { type: 'node', id: 3, lat: 49, lon: 8.4, tags: { railway: 'switch', name: 'W 12' } },
  ];
  const { source, queries } = recorder(() => elements);
  const near = Array.from({ length: 250 }, (_, i): LonLat => [8 + i / 1000, 49]);
  expect(await source.loadNames(near, 200)).toEqual([
    { name: 'Kelterstraße', position: [8.4, 49], station: true },
    { name: 'Kelter', position: [8.5, 49], station: false },
  ]);
  expect(queries.map((q) => q.match(/node\(around:210,/g)!.length)).toEqual([100, 100, 50]);
  expect(queries[2]).toContain('node(around:210,49.000000,8.249000)["name"]');
});

test('eine Linie, die versehentlich als Bahnsteig eingetragen ist, wird keine Haltestelle', async () => {
  const bounds = { minlat: 49, minlon: 8.4, maxlat: 49.01, maxlon: 8.41 };
  const elements: OverpassElement[] = [
    { type: 'relation', id: 1, tags: { type: 'route', route: 'bus' }, bounds },
    { type: 'relation', id: 2, tags: { public_transport: 'platform' }, bounds },
    { type: 'way', id: 3, tags: { highway: 'platform' }, bounds },
  ];
  const { source } = recorder((query) => (query.includes('out ids;') ? elements : []));
  const { stops } = await source.loadTransit(
    [{ any: [{ route: ['bus'] }], none: [] }],
    [8.4, 49, 8.41, 49.01],
  );
  expect([...stops.keys()]).toEqual(['r2', 'w3']);
});
