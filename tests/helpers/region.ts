import { FORMAT_VERSION, OSM_ATTRIBUTION, REGION_FORMAT, type Region } from '@app/spiel';
import { rectangle } from './job.ts';

/** Ein erfundenes Gebiet mit drei Haltestellen, klein genug, um es im Kopf nachzurechnen. */
export function tinyRegion(changes: Partial<Region> = {}): Region {
  return {
    format: REGION_FORMAT,
    version: FORMAT_VERSION,
    name: 'Testdorf',
    createdAt: '2026-12-01T10:00:00.000Z',
    source: { kind: 'extract', name: 'test.osm.pbf', dataTime: '2026-11-30T00:00:00.000Z' },
    attribution: OSM_ATTRIBUTION,
    area: rectangle(8, 49, 8.1, 49.1),
    areaKm2: 81,
    modes: [
      { id: 'sbahn', name: 'S-Bahn' },
      { id: 'tram', name: 'Tram und Stadtbahn' },
      { id: 'bus', name: 'Bus' },
    ],
    selectedModes: ['tram'],
    lines: [
      line('r1/1', '1', ['tram'], ['n1', 'n2']),
      line('r2/S1', 'S1', ['sbahn', 'tram'], ['n2']),
      line('r3/20', '20', ['bus'], ['n2', 'n3']),
    ],
    stations: [
      { id: 'n1', name: 'Anger', stops: [{ id: 'n1', lon: 8.01, lat: 49.01, lines: ['r1/1'] }] },
      {
        id: 'n2',
        name: 'Bahnhof',
        stops: [
          { id: 'n2', lon: 8.02, lat: 49.02, lines: ['r1/1', 'r2/S1'] },
          { id: 'n22', lon: 8.04, lat: 49.04, lines: ['r3/20'] },
        ],
      },
      { id: 'n3', name: 'Friedhof', stops: [{ id: 'n3', lon: 8.05, lat: 49.05, lines: ['r3/20'] }] },
    ],
    placeTypes: [
      {
        id: 'park',
        name: 'Park',
        plural: 'Parks',
        reference: 'point',
        bufferKm: 10,
        maxDistanceKm: 5,
        complete: true,
      },
      {
        id: 'gewaesser',
        name: 'Gewässer',
        plural: 'Gewässer',
        reference: 'course',
        bufferKm: 5,
        maxDistanceKm: 1,
        complete: true,
      },
    ],
    places: [
      { id: 'w1', type: 'park', name: 'Dorfpark', lon: 8.03, lat: 49.03, inside: true },
      { id: 'w2', type: 'park', name: 'Waldpark', lon: 8.2, lat: 49.03, inside: false },
    ],
    courses: [
      {
        id: 'w3',
        type: 'gewaesser',
        name: 'Bach',
        linesInside: [[[8, 49.05], [8.1, 49.06]]],
        linesOutside: [[[8.1, 49.06], [8.2, 49.06]]],
      },
      {
        id: 'w4',
        type: 'gewaesser',
        name: 'Fluss',
        linesInside: [],
        linesOutside: [[[8.15, 49], [8.15, 49.1]]],
      },
    ],
    adminLevels: [
      {
        id: 'stadtteil',
        name: 'Stadtteil',
        levels: [9, 10],
        coverage: 1,
        areas: [{ id: 'r9', name: 'Oberdorf', area: rectangle(8, 49, 8.1, 49.1) }],
      },
    ],
    notes: [],
    ...changes,
  };
}

function line(id: string, ref: string, modes: string[], stations: string[]): Region['lines'][0] {
  return {
    id,
    ref,
    label: `${ref} (TV)`,
    networks: ['TV'],
    modes,
    colour: null,
    variants: [{ id: `r${ref.replace(/\D/g, '')}0`, from: null, to: null, stations }],
  };
}
