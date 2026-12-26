import { describe, expect, test } from 'vitest';
import { openDb } from '../src/db.ts';
import { Nominatim } from '../src/nominatim.ts';

/** Uhr zum Vorstellen. Schlafen dauert keine echte Zeit. */
function setup(answer: (url: URL) => Response = () => Response.json([])) {
  let time = 1_000_000;
  const requests: { at: number; url: URL; headers: Headers }[] = [];
  const nominatim = new Nominatim({
    url: 'https://suche.example/nominatim',
    userAgent: 'test-agent/1.0',
    db: openDb(':memory:'),
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    fetch: async (url, init) => {
      requests.push({ at: time, url: new URL(String(url)), headers: new Headers(init?.headers) });
      time += 50;
      return answer(new URL(String(url)));
    },
  });
  return { nominatim, requests, advance: (ms: number) => (time += ms) };
}

const hit = {
  osm_type: 'relation',
  osm_id: 62518,
  lat: '49.0068',
  lon: '8.4034',
  name: 'Karlsruhe',
  display_name: 'Karlsruhe, Baden-Württemberg, Deutschland',
  boundingbox: ['48.94', '49.09', '8.27', '8.54'],
  address: { city: 'Karlsruhe', country: 'Deutschland', country_code: 'de' },
};

describe('Nutzungsregeln', () => {
  test('höchstens eine Anfrage pro Sekunde, auch wenn mehrere gleichzeitig suchen', async () => {
    const { nominatim, requests } = setup();
    await Promise.all(['a1', 'b2', 'c3', 'd4'].map((q) => nominatim.search(q)));
    expect(requests).toHaveLength(4);
    for (let i = 1; i < requests.length; i++) {
      expect(requests[i].at - requests[i - 1].at).toBeGreaterThanOrEqual(1000);
    }
  });

  test('auch nach einer gescheiterten Anfrage', async () => {
    const { nominatim, requests } = setup(() => new Response('', { status: 500 }));
    const results = await Promise.allSettled([nominatim.search('a1'), nominatim.search('b2')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(requests[1].at - requests[0].at).toBeGreaterThanOrEqual(1000);
  });

  test('meldet sich mit eigenem User-Agent, sucht auf Deutsch', async () => {
    const { nominatim, requests } = setup();
    await nominatim.search('  Karlsruhe   Durlach ');
    expect(requests[0].headers.get('user-agent')).toBe('test-agent/1.0');
    expect(requests[0].url.pathname).toBe('/nominatim/search');
    expect(Object.fromEntries(requests[0].url.searchParams)).toEqual({
      q: 'Karlsruhe Durlach',
      format: 'jsonv2',
      addressdetails: '1',
      limit: '8',
      'accept-language': 'de',
    });
  });

  test('dieselbe Suche fragt 30 Tage lang nicht noch einmal nach', async () => {
    const { nominatim, requests, advance } = setup(() => Response.json([hit]));
    const first = await nominatim.search('Karlsruhe');
    expect(await nominatim.search('  karlsruhe ')).toEqual(first);
    expect(requests).toHaveLength(1);
    advance(31 * 86_400_000);
    await nominatim.search('Karlsruhe');
    expect(requests).toHaveLength(2);
  });

  test('Fehler landen nicht im Zwischenspeicher', async () => {
    let broken = true;
    const { nominatim } = setup(() =>
      broken ? new Response('', { status: 503 }) : Response.json([hit]),
    );
    await expect(nominatim.search('Karlsruhe')).rejects.toThrow(
      'Die Ortssuche (suche.example) hat die Anfrage abgelehnt (HTTP 503).',
    );
    broken = false;
    expect(await nominatim.search('Karlsruhe')).toHaveLength(1);
  });
});

describe('Ergebnisse', () => {
  test('Treffer', async () => {
    const { nominatim } = setup(() =>
      Response.json([
        hit,
        { ...hit, osm_type: 'node', osm_id: 5, name: '', address: undefined },
        { ...hit, osm_id: undefined },
      ]),
    );
    expect(await nominatim.search('Karlsruhe')).toEqual([
      {
        osm: 'R62518',
        name: 'Karlsruhe',
        detail: 'Baden-Württemberg, Deutschland',
        position: [8.4034, 49.0068],
        bbox: [8.27, 48.94, 8.54, 49.09],
        mayHaveOutline: true,
        country: 'de',
      },
      expect.objectContaining({ osm: 'N5', name: 'Karlsruhe', mayHaveOutline: false, country: null }),
    ]);
  });

  const ring = [[8, 49], [8.1, 49], [8.1, 49.1], [8, 49]];
  test.each([
    ['Polygon', { type: 'Polygon', coordinates: [ring] }, [[ring]]],
    ['MultiPolygon', { type: 'MultiPolygon', coordinates: [[ring]] }, [[ring]]],
    ['Punkt', { type: 'Point', coordinates: [8, 49] }, null],
    ['offene Linie', { type: 'LineString', coordinates: ring }, null],
  ])('Umriss: %s', async (_name, geojson, area) => {
    const { nominatim } = setup(() => Response.json([{ name: 'Ort', display_name: 'Ort, Land', geojson }]));
    expect(await nominatim.outline('R1')).toEqual({ name: 'Ort', area });
  });

  test.each([
    ['zu groß', [[0, 40], [40, 40], [40, 60], [0, 60], [0, 40]], /Die Fläche ist mit [\d.]+ km² zu groß/],
    ['fehlerhaft', [[8, 49], [8, 49]], /Eine Fläche braucht mindestens drei Ecken/],
  ])('Umriss: %s, dann steht der Grund da und nicht, dass es keinen gibt', async (_name, bad, reason) => {
    const geojson = { type: 'Polygon', coordinates: [bad] };
    const { nominatim } = setup(() => Response.json([{ name: 'Ort', display_name: 'Ort, Land', geojson }]));
    const outline = nominatim.outline('R1');
    await expect(outline).rejects.toThrow('„Ort“ geht nicht als Spielgebiet. ');
    await expect(outline).rejects.toThrow(reason);
  });

  test('unbekannter Ort und unlesbare Antwort', async () => {
    await expect(setup().nominatim.outline('R1')).rejects.toThrow('Diesen Ort kennt der Suchdienst nicht mehr.');
    const { nominatim } = setup(() => new Response('<html>'));
    await expect(nominatim.search('Karlsruhe')).rejects.toThrow('keine lesbaren Daten');
  });
});
