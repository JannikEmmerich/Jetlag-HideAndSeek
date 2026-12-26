import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  bboxesOverlap,
  distance,
  toVec,
  type LonLat,
  type PlaceTypeConfig,
} from '@app/spiel';
import { rectangle } from '../../../tests/helpers/job.ts';
import { at } from '../../../tests/helpers/raw.ts';
import {
  AreaIndex,
  farthestNearest,
  importPlaces,
  matchesFilter,
  MAX_BUFFER_KM,
  OUTSIDE_KM,
  type OsmSource,
  type PlaceRequest,
  type RawPlace,
} from '../src/index.ts';

/** Etwa 7 × 11 km */
const area = new AreaIndex(rectangle(8.35, 48.95, 8.45, 49.05));

const museum = (bufferKm: number, id = 'museum'): PlaceTypeConfig => ({
  id,
  name: 'Museum',
  plural: 'Museen',
  reference: 'point',
  bufferKm,
  filter: { any: [{ tourism: [id] }], none: [] },
});
const river: PlaceTypeConfig = {
  id: 'fluss',
  name: 'Fluss',
  plural: 'Flüsse',
  reference: 'course',
  bufferKm: 5,
  filter: { any: [{ waterway: ['river'] }], none: [] },
};

/** Eine Quelle, die wie Overpass nur liefert, was das abgefragte Rechteck berührt. */
class World implements OsmSource {
  readonly kind = 'overpass' as const;
  readonly name = 'Testwelt';
  readonly dataTime = null;
  readonly requests: PlaceRequest[][] = [];
  private readonly places: RawPlace[];
  private readonly coverage: number;

  constructor(places: RawPlace[], coverage = Infinity) {
    this.places = places;
    this.coverage = coverage;
  }

  async loadPlaces(requests: PlaceRequest[]): Promise<RawPlace[]> {
    this.requests.push(requests);
    return this.places.filter((p) =>
      requests.some((r) => matchesFilter(r.filter, p.tags) && bboxesOverlap(p.bbox, r.bbox)),
    );
  }

  coverageKm(_area: AreaIndex, maxKm: number): number {
    return Math.min(maxKm, this.coverage);
  }

  loadTransit(): never {
    throw new Error('wird hier nicht gebraucht');
  }

  loadNames(): never {
    throw new Error('wird hier nicht gebraucht');
  }

  loadBoundaries(): never {
    throw new Error('wird hier nicht gebraucht');
  }
}

let nextId = 1;
const place = ([lon, lat]: LonLat, name?: string, sizeDeg = 0, type = 'museum'): RawPlace => ({
  id: `w${nextId++}`,
  tags: name === undefined ? { tourism: type } : { tourism: type, name },
  bbox: [lon - sizeDeg, lat - sizeDeg, lon + sizeDeg, lat + sizeDeg],
  ways: [],
});
const flow = (line: LonLat[], name?: string): RawPlace => {
  const lons = line.map((p) => p[0]);
  const lats = line.map((p) => p[1]);
  const id = nextId++;
  return {
    id: `w${id}`,
    tags: name === undefined ? { waterway: 'river' } : { waterway: 'river', name },
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    ways: [{ id, line }],
  };
};

describe('Pufferprüfung', () => {
  test('reicht der Puffer, bleibt es bei einer Abfrage', async () => {
    const world = new World([place(at(0), 'Mitte')]);
    const { placeTypes, notes } = await importPlaces(world, [museum(15)], area);
    expect(world.requests).toHaveLength(1);
    // Die Ecken des Gebiets liegen 6,6 km von der Mitte entfernt.
    expect(placeTypes[0]).toMatchObject({ bufferKm: 15, complete: true });
    expect(placeTypes[0].maxDistanceKm).toBeGreaterThan(6.6);
    expect(placeTypes[0].maxDistanceKm).toBeLessThan(7);
    expect(notes).toEqual([]);
  });

  test('liegt der nächste Ort weit draußen, wird einmal nachgeladen, nur für diesen Typ', async () => {
    // Von der Ostseite des Gebiets ist „Ost“ näher, der erste Puffer kennt aber nur „West“.
    const world = new World([
      place(at(-9_000), 'West'),
      place(at(14_000), 'Ost'),
      place(at(0), 'Zoo', 0, 'zoo'),
    ]);
    const reloaded: string[][] = [];
    const { places, placeTypes } = await importPlaces(
      world,
      [museum(8), museum(15, 'zoo')],
      area,
      (types) => reloaded.push(types.map((t) => t.id)),
    );
    expect(reloaded).toEqual([['museum']]);
    expect(world.requests.map((r) => r.length)).toEqual([2, 1]);
    expect(places.map((p) => p.name)).toEqual(['Ost', 'West', 'Zoo']);
    expect(placeTypes[0].complete).toBe(true);
    expect(placeTypes[0].bufferKm).toBeGreaterThan(14);
  });

  test('ohne jeden Treffer sucht der Import bis zur Obergrenze', async () => {
    const world = new World([]);
    const { placeTypes, notes } = await importPlaces(world, [museum(10)], area);
    expect(world.requests).toHaveLength(2);
    expect(placeTypes[0]).toMatchObject({ maxDistanceKm: null, complete: false });
    expect(notes).toEqual([
      {
        kind: 'info',
        text: `Nichts gefunden im Umkreis von ${MAX_BUFFER_KM} km: Museen. Fragen danach bringen hier nichts.`,
      },
    ]);
  });

  test.each([
    [3.7, 'reicht nur etwa 3 km über das Gebiet hinaus'],
    [0.4, 'endet etwa am Rand des Gebiets'],
  ])('endet der Auszug nach %s km, steht das dabei', async (coverage, text) => {
    const world = new World([place(at(0), 'Mitte')], coverage);
    const { placeTypes, notes } = await importPlaces(world, [museum(15)], area);
    expect(placeTypes[0]).toMatchObject({ bufferKm: coverage, complete: false });
    expect(notes[0].kind).toBe('warning');
    expect(notes[0].text).toContain(text);
  });

  test('der nächste Ort ist überall derselbe, als wären alle Orte der Welt geladen', async () => {
    // Orte bis 60 km entfernt, der erste Puffer ist mit 1 km viel zu klein.
    const spot = fc.tuple(
      fc.integer({ min: -60_000, max: 60_000 }),
      fc.integer({ min: -60_000, max: 60_000 }),
    );
    // Mitspielende stehen im Gebiet oder ein Stück davor. Noch weiter draußen gilt es nicht mehr.
    const player = fc
      .tuple(fc.integer({ min: -6_000, max: 6_000 }), fc.integer({ min: -8_000, max: 8_000 }))
      .filter(([x, y]) => area.distanceTo(at(x, y)) <= OUTSIDE_KM * 1000);
    await fc.assert(
      fc.asyncProperty(
        fc.array(spot, { minLength: 1, maxLength: 25 }),
        fc.array(player, { minLength: 1, maxLength: 20 }),
        async (spots, players) => {
          const all = spots.map(([x, y]) => place(at(x, y)));
          const { places, placeTypes } = await importPlaces(new World(all), [museum(1)], area);
          expect(placeTypes[0].complete).toBe(true);
          const loaded = places.map((p): LonLat => [p.lon, p.lat]);
          const nearest = (from: LonLat, to: LonLat[]) => Math.min(...to.map((p) => distance(from, p)));
          for (const [x, y] of players) {
            const from = at(x, y);
            const best = nearest(from, spots.map(([a, b]) => at(a, b)));
            // Gespeichert wird auf 6 Nachkommastellen gerundet.
            expect(Math.abs(nearest(from, loaded) - best)).toBeLessThan(0.2);
          }
        },
      ),
      {
        numRuns: 60,
        // Der ungünstigste Fall ist immer dabei: Jemand steht 2 km vor der Ecke im Nordosten,
        // ein Ort liegt am anderen Ende des Gebiets, einer weit draußen und knapp näher.
        examples: [[[[0, -5_500], [8_508, 20_279]], [[4_277, 7_459]]]],
      },
    );
  });

  test('größter Abstand zum nächsten Punkt, verglichen mit einfachem Ausprobieren', async () => {
    const points = fc.array(
      fc.tuple(fc.integer({ min: -9e4, max: 9e4 }), fc.integer({ min: -9e4, max: 9e4 })),
      { minLength: 1, maxLength: 30 },
    );
    const vectors = (list: LonLat[]) => Float64Array.from(list.flatMap((p) => toVec(p)));
    await fc.assert(
      fc.property(points, points, (a, b) => {
        const from = a.map(([x, y]) => at(x, y));
        const to = b.map(([x, y]) => at(x, y));
        const expected = Math.max(
          ...from.map((p) => Math.min(...to.map((q) => distance(p, q)))),
        );
        expect(Math.abs(farthestNearest(vectors(from), vectors(to)) - expected)).toBeLessThan(0.5);
      }),
    );
  });
});

test('ein ganzes Land mit langem Umriss und sehr vielen Orten', async () => {
  // Der Umriss von Deutschland hat 160.000 Punkte.
  const ring = Array.from({ length: 200_001 }, (_, i): LonLat => {
    const angle = ((i % 200_000) / 100_000) * Math.PI;
    return at(5_000 * Math.cos(angle), 5_000 * Math.sin(angle));
  });
  const all = Array.from({ length: 150_000 }, (_, i) => place(at((i % 400) * 10, i / 100)));
  const { places } = await importPlaces(new World(all), [museum(10)], new AreaIndex([[ring]]));
  expect(places).toHaveLength(all.length);
});

describe('Orte', () => {
  test('gleichnamige Teile in der Nähe sind ein Ort, der größte zählt', async () => {
    const small = place(at(0), 'Stadtmuseum', 0.0001);
    const big = place(at(250), 'Stadtmuseum', 0.001);
    const other = place(at(3000), 'Stadtmuseum');
    const { places, notes } = await importPlaces(new World([small, big, other]), [museum(15)], area);
    expect(places.map((p) => p.id).sort()).toEqual([big.id, other.id].sort());
    expect(notes[0].text).toMatch(/^Ein Ort war in OSM mehrfach eingetragen/);
  });

  test('namenlose bleiben einzeln, innen und außen ist vermerkt', async () => {
    const world = new World([place(at(0)), place(at(20)), place(at(6000), 'Umland')]);
    const { places } = await importPlaces(world, [museum(15)], area);
    expect(places.map((p) => [p.name, p.inside])).toEqual([
      ['Umland', false],
      [null, true],
      [null, true],
    ]);
  });
});

describe('Verläufe', () => {
  test('ein Fluss zählt mit seiner Linie und endet kurz hinter dem Puffer', async () => {
    // Von Westen nach Osten quer durchs Gebiet, 200 km lang, alle 500 m ein Punkt
    const line = Array.from({ length: 401 }, (_, i) => at(-100_000 + i * 500, 300 * (i % 2)));
    const { courses, placeTypes } = await importPlaces(new World([flow(line, 'Alb')]), [river], area);
    expect(courses).toHaveLength(1);
    expect(placeTypes[0]).toMatchObject({ reference: 'course', complete: true });
    const { bufferKm } = placeTypes[0];
    const { linesInside, linesOutside } = courses[0];
    const lons = [...linesInside, ...linesOutside].flat().map((p) => p[0]);
    expect(Math.min(...lons)).toBeLessThan(area.bbox[0]);
    expect(distance([Math.min(...lons), 49], [area.bbox[0], 49])).toBeLessThan(
      (bufferKm + 1) * 1000,
    );
  });

  test('Teilstücke mit gleichem Namen sind ein Eintrag, Wege doppelter Herkunft zählen einmal', async () => {
    const shared = { id: 900, line: [at(0), at(500, 40), at(1000)] };
    const first = { ...flow(shared.line, 'Pfinz'), ways: [shared] };
    const again = { ...flow(shared.line, 'Pfinz'), ways: [shared] };
    const next = flow([at(1000), at(2000)], 'Pfinz');
    const { courses } = await importPlaces(new World([first, again, next]), [river], area);
    expect(courses).toHaveLength(1);
    expect(courses[0].linesInside).toHaveLength(2);
    expect(courses[0].linesOutside).toEqual([]);
  });

  test('am Rand des Gebiets wird geteilt, die Stücke hängen aneinander', async () => {
    // at() misst von der Mitte des Gebiets aus. Bis zum Ostrand sind es gut 3,6 km.
    const { courses } = await importPlaces(
      new World([flow([at(-1000), at(9000), at(9000, 500), at(-1000, 500)], 'Alb')]),
      [river],
      area,
    );
    const { linesInside, linesOutside } = courses[0];
    expect(linesInside).toHaveLength(2);
    expect(linesOutside).toHaveLength(1);
    const [there, back] = linesInside;
    expect(there.at(-1)).toEqual(linesOutside[0][0]);
    expect(back[0]).toEqual(linesOutside[0].at(-1));
    for (const [lon] of [...there, ...back]) {
      expect(lon).toBeLessThan(area.bbox[2] + 0.0015);
    }
    expect(distance(there.at(-1)!, [area.bbox[2], 49])).toBeGreaterThan(90);
    expect(distance(there.at(-1)!, [area.bbox[2], 49])).toBeLessThan(110);
  });

  test('ein Teich bleibt erhalten, auch wenn er kleiner ist als die Vereinfachung', async () => {
    const pond = flow([at(0), at(3), at(3, 3), at(0, 3), at(0)], 'Froschteich');
    const { courses } = await importPlaces(new World([pond]), [river], area);
    expect(courses.map((c) => [c.name, c.linesInside.length])).toEqual([['Froschteich', 1]]);
  });

  test('ein Grenzfluss zählt zum Gebiet, auch wenn er knapp daneben fließt', async () => {
    const [, south, east, north] = area.bbox;
    const beside = (metres: number) => {
      const lon = east + metres / 73_000;
      return flow([[lon, south], [lon, (south + north) / 2], [lon, north]], `Fluss ${metres}`);
    };
    const { courses } = await importPlaces(new World([beside(60), beside(400)]), [river], area);
    expect(courses.map((c) => [c.name, c.linesInside.length, c.linesOutside.length])).toEqual([
      ['Fluss 60', 1, 0],
      ['Fluss 400', 0, 1],
    ]);
  });
});
