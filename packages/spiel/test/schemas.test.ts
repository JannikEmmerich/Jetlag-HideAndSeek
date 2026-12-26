import { describe, expect, test } from 'vitest';
import { centreJob, rectangle } from '../../../tests/helpers/job.ts';
import { tinyRegion } from '../../../tests/helpers/region.ts';
import {
  areaSchema,
  circlePolygon,
  describeIssues,
  jobSchema,
  MAX_AREA_KM2,
  regionSchema,
  slug,
  type Region,
} from '../src/index.ts';

function problems(schema: typeof regionSchema | typeof jobSchema | typeof areaSchema, data: unknown) {
  const result = schema.safeParse(data);
  return result.success ? [] : describeIssues(result.error);
}

describe('Umriss', () => {
  test('nimmt Flächen an, auch mit Löchern und Inseln', () => {
    expect(problems(areaSchema, rectangle(8.3, 48.9, 8.5, 49.1))).toEqual([]);
    const outer = circlePolygon([8.4, 49], 5000)[0];
    const hole = circlePolygon([8.4, 49], 1000)[0];
    const island = circlePolygon([8.6, 49], 1000)[0];
    expect(problems(areaSchema, [[outer, hole], [island]])).toEqual([]);
  });

  test.each([
    ['fehlt', [], 'Die Fläche fehlt'],
    ['offen', [[[[8, 49], [8.1, 49], [8.1, 49.1], [8, 49.1]]]], '0 › 0: Eine Fläche ist nicht geschlossen'],
    ['zu wenig Ecken', [[[[8, 49], [8.1, 49], [8, 49]]]], '0 › 0: Eine Fläche braucht mindestens drei Ecken'],
    ['zu klein', rectangle(8, 49, 8.0001, 49.0001), 'Die Fläche ist zu klein'],
  ])('%s', (_name, area, message) => {
    expect(problems(areaSchema, area)).toContain(message);
  });

  test('zu groß, mit Angabe der Größe und der Grenze', () => {
    const rad = Math.PI / 180;
    const km2 = 6371.0088 ** 2 * (10 * rad) * (Math.sin(55 * rad) - Math.sin(45 * rad));
    const [size, limit] = [km2, MAX_AREA_KM2].map((n) => Math.round(n).toLocaleString('de-DE'));
    expect(problems(areaSchema, rectangle(5, 45, 15, 55))).toEqual([
      `Die Fläche ist mit ${size} km² zu groß, möglich sind höchstens ${limit} km²`,
    ]);
  });

  test('vertauschte oder unsinnige Koordinaten fallen auf', () => {
    expect(problems(areaSchema, rectangle(8, 86, 9, 88)).length).toBeGreaterThan(0);
    expect(problems(areaSchema, rectangle(190, 49, 191, 50)).length).toBeGreaterThan(0);
  });
});

describe('Auftrag', () => {
  test('der Auftrag aus der App ist gültig', () => {
    expect(problems(jobSchema, JSON.parse(JSON.stringify(centreJob())))).toEqual([]);
  });

  test('ohne oder mit unbekanntem Verkehrsmittel nicht', () => {
    expect(problems(jobSchema, centreJob({ selectedModes: [] }))).toEqual([
      'selectedModes: Wähle mindestens ein Verkehrsmittel',
    ]);
    expect(problems(jobSchema, centreJob({ selectedModes: ['seilbahn'] }))).toEqual([
      'Ein ausgewähltes Verkehrsmittel ist unbekannt',
    ]);
  });
});

describe('Gebietsdatei', () => {
  test('das Testgebiet ist gültig', () => {
    expect(problems(regionSchema, tinyRegion())).toEqual([]);
  });

  const broken: [string, (region: Region) => void, string][] = [
    ['fehlende Linie', (r) => r.lines.pop(), 'Eine Haltestelle verweist auf eine Linie, die in der Datei fehlt'],
    ['fehlende Haltestelle', (r) => r.stations.shift(), 'Eine Linie verweist auf eine Haltestelle, die in der Datei fehlt'],
    ['doppelte Haltestelle', (r) => r.stations.push(r.stations[0]), 'Eine Haltestelle kommt doppelt vor'],
    ['doppelte Linie', (r) => r.lines.push(r.lines[0]), 'Eine Linie kommt doppelt vor'],
    ['unbekanntes Verkehrsmittel', (r) => r.modes.pop(), 'Ein Verkehrsmittel fehlt in der Datei'],
    ['unbekannter Ortstyp', (r) => r.placeTypes.pop(), 'Ein Ort hat einen Ortstyp, der in der Datei fehlt'],
  ];
  test.each(broken)('%s', (_name, damage, message) => {
    const region = structuredClone(tinyRegion());
    damage(region);
    expect(problems(regionSchema, region)).toContain(message);
  });

  test('Meldungen sind deutsch, nennen die Stelle und bleiben kurz', () => {
    const region = structuredClone(tinyRegion()) as any;
    region.name = '';
    region.stations[1].stops[0].lat = 'hier';
    expect(problems(regionSchema, region)).toEqual([
      'name: Der Name fehlt',
      expect.stringMatching(/^stations › 1 › stops › 0 › lat: Ungültige Eingabe/),
    ]);
    const empty = regionSchema.safeParse({});
    expect(describeIssues(empty.error!, 3)).toHaveLength(4);
    expect(describeIssues(empty.error!, 3).at(-1)).toMatch(/^und \d+ weitere Fehler$/);
  });
});

test('Dateinamen aus Ortsnamen', () => {
  expect(slug('Groß-Gerau (Süd)')).toBe('gross-gerau-sued');
  expect(slug('  Österreich & Zürich ')).toBe('oesterreich-zuerich');
  expect(slug('Kraków/Besançon')).toBe('krakow-besancon');
  expect(slug('東京')).toBe('gebiet');
});
