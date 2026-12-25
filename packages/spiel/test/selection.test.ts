import { describe, expect, test } from 'vitest';
import { rectangle } from '../../../tests/helpers/job.ts';
import { tinyRegion } from '../../../tests/helpers/region.ts';
import {
  activeAdminLevels,
  activeCourses,
  activeLineIds,
  activePlaces,
  activePlaceTypes,
  activeStations,
  defaultEdits,
  districtsAt,
  placeKey,
  type AdminLevelInfo,
  type RegionEdits,
} from '../src/index.ts';

const region = tinyRegion();
const edits = (changes: Partial<RegionEdits> = {}): RegionEdits => ({
  ...defaultEdits(region),
  ...changes,
});
const names = (e: RegionEdits, all = false) => activeStations(region, e, all).map((s) => s.name);

describe('Verkehrsmittel', () => {
  test('am Anfang spielt mit, was der Host beim Import gewählt hat', () => {
    expect([...activeLineIds(region, edits())]).toEqual(['r1/1', 'r2/S1']);
    expect(names(edits())).toEqual(['Anger', 'Bahnhof']);
  });

  test('eine Stadtbahn spielt als Tram und als S-Bahn mit', () => {
    expect(activeLineIds(region, edits({ modes: ['sbahn'] }))).toEqual(new Set(['r2/S1']));
    expect(activeLineIds(region, edits({ modes: ['tram'] })).has('r2/S1')).toBe(true);
  });

  test('die Mitte einer Haltestelle hängt davon ab, welche Linien mitspielen', () => {
    const centre = (e: RegionEdits) =>
      activeStations(region, e).find((s) => s.name === 'Bahnhof')!.position;
    expect(centre(edits())).toEqual([8.02, 49.02]);
    expect(centre(edits({ modes: ['bus'] }))).toEqual([8.04, 49.04]);
    const [lon, lat] = centre(edits({ modes: ['tram', 'bus'] }));
    expect(lon).toBeCloseTo(8.03, 9);
    expect(lat).toBeCloseTo(49.03, 9);
  });
});

describe('Streichungen', () => {
  test('ohne ihre letzte Linie fällt eine Haltestelle weg', () => {
    expect(names(edits({ linesOff: ['r1/1'] }))).toEqual(['Bahnhof']);
  });

  test('gestrichene Haltestellen findet der Host wieder', () => {
    const e = edits({ stationsOff: ['n1'] });
    expect(names(e)).toEqual(['Bahnhof']);
    expect(names(e, true)).toEqual(['Anger', 'Bahnhof']);
  });

  test('Orte: einzeln, nach Typ und außerhalb des Gebiets', () => {
    const [park, outside] = region.places;
    const kept = (e: RegionEdits) => activePlaces(region, e).map((p) => p.name);
    expect(kept(edits())).toEqual(['Dorfpark', 'Waldpark']);
    expect(kept(edits({ placesOff: [placeKey(park)] }))).toEqual(['Waldpark']);
    expect(kept(edits({ placesOutside: false }))).toEqual(['Dorfpark']);
    expect(kept(edits({ placeTypesOff: ['park'] }))).toEqual([]);
    // Dieselbe Kennung mit einem anderen Ortstyp ist ein anderer Eintrag.
    expect(kept(edits({ placesOff: [`zoo/${outside.id}`] }))).toHaveLength(2);
    expect(activePlaceTypes(region, edits({ placeTypesOff: ['park'] })).map((t) => t.id)).toEqual([
      'gewaesser',
    ]);
  });

  test('Verläufe: ohne Umland zählen nur die Stücke im Gebiet', () => {
    const kept = (e: RegionEdits) => activeCourses(region, e).map((c) => [c.name, c.lines.length]);
    expect(kept(edits())).toEqual([['Bach', 2], ['Fluss', 1]]);
    expect(kept(edits({ placesOutside: false }))).toEqual([['Bach', 1]]);
    expect(kept(edits({ placesOff: ['gewaesser/w3'] }))).toEqual([['Fluss', 1]]);
    expect(kept(edits({ placeTypesOff: ['gewaesser'] }))).toEqual([]);
  });

  test('Verwaltungsgrenzen', () => {
    expect(activeAdminLevels(region, edits({ adminLevelsOff: ['stadtteil'] }))).toEqual([]);
  });
});

describe('Worin ein Ort liegt', () => {
  const level = (name: string, areas: AdminLevelInfo['areas']): AdminLevelInfo => ({
    ...region.adminLevels[0],
    name,
    areas,
  });
  // Der Kreis besteht aus zwei Teilen, und mitten im ersten liegt eine fremde Stadt.
  const [[around], [apart]] = [rectangle(8, 49, 8.1, 49.1), rectangle(8.3, 49, 8.4, 49.1)];
  const [[city]] = rectangle(8.04, 49.04, 8.06, 49.06);
  const levels = [
    level('Kreis', [
      { id: 'r1', name: 'Landkreis', area: [[...around, city], apart] },
      { id: 'r2', name: 'Stadtkreis', area: [[city]] },
    ]),
    level('Stadtteil', [{ id: 'r3', name: 'Altstadt', area: [[city]] }]),
  ];
  const at = (lon: number, lat: number) =>
    districtsAt(levels, [lon, lat]).map(({ level, name }) => `${level} ${name}`);

  test('das Kleinste steht vorn', () => {
    expect(at(8.05, 49.05)).toEqual(['Stadtteil Altstadt', 'Kreis Stadtkreis']);
  });

  test('Löcher und getrennte Teile zählen richtig, was es dort nicht gibt, fehlt', () => {
    expect(at(8.01, 49.01)).toEqual(['Kreis Landkreis']);
    expect(at(8.35, 49.05)).toEqual(['Kreis Landkreis']);
    expect(at(8.2, 49.05)).toEqual([]);
  });
});
