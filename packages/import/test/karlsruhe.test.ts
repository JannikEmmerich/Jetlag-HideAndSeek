import { beforeAll, describe, expect, test } from 'vitest';
import {
  activeStations,
  defaultEdits,
  distance,
  regionSchema,
  type ImportJob,
  type Region,
} from '@app/spiel';
import {
  centreJob,
  CENTRE,
  config,
  EXTRACT,
  PFORZHEIM,
  rectangle,
} from '../../../tests/helpers/job.ts';
import { answerFromRecording } from '../../../tests/helpers/overpass-recording.ts';
import {
  AreaIndex,
  assemblePolygons,
  buildAdminLevels,
  ExtractSource,
  OverpassSource,
  runImport,
} from '../src/index.ts';

/** Echte Daten: Karlsruhe vom Hauptbahnhof bis zum Schloss, siehe tests/daten/README.md. */

const fromExtract = async (job: ImportJob) => runImport(job, await ExtractSource.open(EXTRACT, job));
const fromOverpass = (job: ImportJob) =>
  runImport(
    job,
    new OverpassSource({
      endpoint: 'https://overpass.example/api/interpreter',
      userAgent: 'test-agent/1.0',
      fetch: async (_url, init) => answerFromRecording(String(init!.body)),
    }),
  );

let extract: Region;
let overpass: Region;
beforeAll(async () => {
  [extract, overpass] = await Promise.all([fromExtract(centreJob()), fromOverpass(centreJob())]);
});

const byName = (region: Region, name: string) => {
  const found = region.stations.filter((s) => s.name === name);
  expect(found, name).toHaveLength(1);
  return found[0];
};
const lineRefs = (region: Region, name: string) => {
  const served = new Set(byName(region, name).stops.flatMap((s) => s.lines));
  return region.lines.filter((l) => served.has(l.id)).map((l) => l.ref);
};

describe('Haltestellen', () => {
  test('Bahnsteige und Richtungshalte sind zusammengefasst', () => {
    expect(extract.stations).toHaveLength(38);
    const single = extract.stations.reduce((n, s) => n + s.stops.length, 0);
    expect(single).toBeGreaterThan(250);
    // Der Marktplatz hat Halte an der Oberfläche und im Tunnel.
    expect(byName(extract, 'Marktplatz').stops.length).toBeGreaterThan(10);
  });

  test('jede hat einen Namen, keiner davon ist ein Gleis', () => {
    for (const { name } of extract.stations) expect(name).not.toMatch(/^(Gleis|Steig|\d)|ohne Namen/);
  });

  test('gleichnamige liegen nicht mehr nah beieinander', () => {
    const names = extract.stations.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('am Hauptbahnhof bleiben Bahn und Stadtbahn getrennt', () => {
    expect(lineRefs(extract, 'Karlsruhe Hauptbahnhof')).toEqual(
      expect.arrayContaining(['S3', 'S6', 'S9', 'S31', 'S32']),
    );
    expect(lineRefs(extract, 'Bahnhofsvorplatz')).toEqual(
      expect.arrayContaining(['2', '3', 'S1', 'S11', 'S4', 'S7', 'S8']),
    );
  });
});

describe('Linien', () => {
  test('S-Linien sind da, egal wie sie in OSM erfasst sind', () => {
    const sbahn = extract.lines.filter((l) => l.modes.includes('sbahn'));
    expect(sbahn.map((l) => l.ref)).toEqual(
      ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S11', 'S12', 'S31', 'S32', 'S51', 'S52'],
    );
    // Stadtbahnen zählen auch als Tram, Züge nicht.
    const both = sbahn.filter((l) => l.modes.includes('tram')).map((l) => l.ref);
    expect(both).toEqual(['S1', 'S2', 'S4', 'S5', 'S7', 'S8', 'S11', 'S12', 'S51', 'S52']);
  });

  test('zwei verschiedene S6 bleiben getrennt', async () => {
    const job = centreJob({
      area: [...CENTRE, ...PFORZHEIM],
      selectedModes: ['sbahn'],
      placeTypes: [],
      adminLevels: [],
    });
    const { lines, stations } = await fromExtract(job);
    const s6 = lines.filter((l) => l.ref === 'S6');
    expect(s6.map((l) => l.label)).toEqual(['S6 (KVV, VPE)', 'S6 (KVV, VRN, RNN)']);
    const stationsOf = (id: string) =>
      stations.filter((s) => s.stops.some((p) => p.lines.includes(id))).map((s) => s.name);
    expect(stationsOf(s6[0].id)).toEqual(['Pforzheim Hauptbahnhof']);
    expect(stationsOf(s6[1].id)).toEqual(['Karlsruhe Hauptbahnhof']);
  });

  test('keine Fahrt springt quer durch die Stadt', () => {
    const active = activeStations(extract, { ...defaultEdits(extract), modes: ['sbahn', 'tram', 'bus'] });
    const position = new Map(active.map((s) => [s.id, s.position]));
    for (const line of extract.lines.filter((l) => l.modes.includes('tram'))) {
      for (const { id, stations } of line.variants) {
        expect(new Set(stations).size).toBe(stations.length);
        for (let i = 1; i < stations.length; i++) {
          const step = distance(position.get(stations[i - 1])!, position.get(stations[i])!);
          expect(step, `${line.label} ${id} nach Halt ${i}`).toBeLessThan(1500);
        }
      }
    }
  });
});

describe('beide Quellen liefern dasselbe', () => {
  test('Haltestellen und Linien', () => {
    expect(overpass.stations.map((s) => [s.id, s.name, s.stops.length])).toEqual(
      extract.stations.map((s) => [s.id, s.name, s.stops.length]),
    );
    expect(overpass.lines).toEqual(extract.lines);
  });

  test('Orte im Umkreis, den der Ausschnitt abdeckt', () => {
    for (const type of ['park', 'bibliothek', 'museum', 'golfplatz']) {
      const names = (r: Region) => r.places.filter((p) => p.type === type).map((p) => p.id).sort();
      expect(names(overpass), type).toEqual(names(extract));
    }
    const rivers = (r: Region) =>
      r.courses.map((c) => [c.name, c.linesInside.length, c.linesOutside.length]);
    expect(rivers(overpass)).toEqual(rivers(extract));
  });

  test('Verwaltungsgrenzen', () => {
    expect(overpass.adminLevels).toEqual(extract.adminLevels);
  });

  test('beide Ergebnisse sind gültige Gebietsdateien', () => {
    for (const region of [extract, overpass]) {
      expect(regionSchema.safeParse(JSON.parse(JSON.stringify(region))).error).toBeUndefined();
    }
    expect(extract.source).toEqual({
      kind: 'extract',
      name: 'karlsruhe.osm.pbf',
      dataTime: '2026-12-19T00:00:00.000Z',
    });
    expect(overpass.source).toMatchObject({ kind: 'overpass', name: 'overpass.example' });
  });
});

describe('Puffer', () => {
  test('das nächste Aquarium liegt weit draußen und wird trotzdem gefunden', () => {
    const aquarium = overpass.placeTypes.find((t) => t.id === 'aquarium')!;
    expect(aquarium.complete).toBe(true);
    // Eingestellt sind 30 km.
    expect(config.placeTypes.find((t) => t.id === 'aquarium')!.bufferKm).toBe(30);
    expect(aquarium.bufferKm).toBeGreaterThan(30);
    expect(overpass.places.some((p) => p.type === 'aquarium' && !p.inside)).toBe(true);
  });

  test('Golfplätze mit zu kleinem Puffer: Der Import sucht weiter außen', async () => {
    const golf = config.placeTypes.find((t) => t.id === 'golfplatz')!;
    const steps: string[] = [];
    const job = centreJob({ placeTypes: [{ ...golf, bufferKm: 2 }], adminLevels: [] });
    const source = await ExtractSource.open(EXTRACT, job);
    const { placeTypes } = await runImport(job, source, { onStep: (s) => steps.push(s) });
    expect(steps).toContain('Puffer reicht nicht, weiter außen suchen: Golfplätze');
    expect(placeTypes[0].maxDistanceKm).toBeGreaterThan(6);
  });

  test('der kleine Ausschnitt gibt zu, wie weit er reicht', () => {
    const warning = extract.notes.find((n) => n.kind === 'warning');
    expect(warning?.text).toMatch(/Der OSM-Auszug reicht nur etwa \d+ km über das Gebiet hinaus/);
  });
});

describe('Stadtteile von ganz Karlsruhe', () => {
  test('27 Flächen ohne Lücke, das unterteilte Wettersbach zählt nicht selbst', async () => {
    const job = centreJob();
    const source = await ExtractSource.open(EXTRACT, job);
    const around: [number, number, number, number] = [8.27, 48.93, 8.55, 49.1];
    const raw = await source.loadBoundaries([6, 9, 10], around);
    const outline = raw.find((b) => b.tags.name === 'Karlsruhe' && b.tags.admin_level === '6')!;
    const city = new AreaIndex(assemblePolygons(outline, 0).polygons);
    // Amtlich sind es 173,4 km².
    expect(Math.abs(city.areaKm2 - 173.4)).toBeLessThan(1);

    const districts = config.countries[0].levels.filter((l) => l.id === 'stadtteil');
    const { adminLevels, notes } = buildAdminLevels(raw, districts, city);
    const names = adminLevels[0].areas.map((a) => a.name);
    expect(names).toHaveLength(27);
    expect(names).toEqual(
      expect.arrayContaining(['Durlach', 'Knielingen', 'Mühlburg', 'Palmbach', 'Grünwettersbach']),
    );
    expect(names).not.toContain('Wettersbach');
    expect(adminLevels[0].coverage).toBe(1);
    expect(notes.map((n) => n.text)).toEqual([
      'Stadtteil: Wettersbach ist weiter unterteilt. Es zählen die kleineren Flächen.',
    ]);
  });
});

describe('Gebiete, die nicht passen', () => {
  test('außerhalb des Auszugs', async () => {
    const berlin = centreJob({ area: rectangle(13.3, 52.4, 13.5, 52.6) });
    await expect(ExtractSource.open(EXTRACT, berlin)).rejects.toThrow(
      'Das Spielgebiet liegt nicht in diesem OSM-Auszug.',
    );
  });

  test('im Rechteck des Auszugs, aber ohne Daten', async () => {
    const forest = centreJob({ area: rectangle(8.1, 48.75, 8.12, 48.76) });
    await expect(ExtractSource.open(EXTRACT, forest)).rejects.toThrow(
      'Das Spielgebiet liegt nicht in diesem OSM-Auszug.',
    );
  });

  test('ohne Haltestellen', async () => {
    const park = centreJob({ area: rectangle(8.4, 49.0165, 8.4015, 49.0175) });
    await expect(fromExtract(park)).rejects.toThrow(/In diesem Gebiet gibt es keine Haltestellen für/);
  });
});
