import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  multiPolygonAreaM2,
  pointInPolygon,
  type AdminLevelConfig,
  type LonLat,
  type Ring,
} from '@app/spiel';
import { rectangle } from '../../../tests/helpers/job.ts';
import {
  AreaIndex,
  assemblePolygons,
  assembleRings,
  buildAdminLevels,
  type RawBoundary,
} from '../src/index.ts';

const area = new AreaIndex(rectangle(8.4, 49, 8.5, 49.1));
const districts: AdminLevelConfig[] = [{ id: 'stadtteil', name: 'Stadtteil', levels: [9, 10] }];

let nextWay = 1;
/** Rechteck als Grenze aus vier einzelnen Wegen */
function boundary(
  id: number,
  name: string,
  level: number,
  [west, south, east, north]: [number, number, number, number],
): RawBoundary {
  const corners: LonLat[] = [[west, south], [east, south], [east, north], [west, north], [west, south]];
  return {
    id,
    tags: { name, admin_level: String(level), boundary: 'administrative' },
    ways: corners.slice(1).map((corner, i) => ({
      id: nextWay++,
      inner: false,
      line: [corners[i], corner],
    })),
  };
}

describe('Ringe zusammensetzen', () => {
  test('Reihenfolge und Richtung der Teilstücke sind egal', async () => {
    const corners = Array.from({ length: 12 }, (_, i): LonLat => {
      const angle = (i / 12) * 2 * Math.PI;
      return [8 + Math.cos(angle), 49 + Math.sin(angle)];
    });
    const pieces = corners.map((p, i) => [p, corners[(i + 1) % 12]]);
    await fc.assert(
      fc.property(
        fc.shuffledSubarray(pieces, { minLength: 12 }),
        fc.array(fc.boolean(), { minLength: 12, maxLength: 12 }),
        (shuffled, flips) => {
          const lines = shuffled.map((line, i) => (flips[i] ? [...line].reverse() : line));
          const { rings, open } = assembleRings(lines);
          expect(open).toBe(0);
          expect(rings).toHaveLength(1);
          expect(rings[0]).toHaveLength(13);
          expect(rings[0][0]).toEqual(rings[0][12]);
          expect(new Set(rings[0].map(String)).size).toBe(12);
        },
      ),
    );
  });

  test('fehlt ein Teilstück, gilt der Ring als offen', () => {
    const { rings, open } = assembleRings([[[8, 49], [9, 49]], [[9, 49], [9, 50]]]);
    expect(rings).toEqual([]);
    expect(open).toBe(1);
  });

  test('Löcher landen in der richtigen Fläche, doppelte Wege stören nicht', () => {
    const outer = boundary(1, 'Umland', 8, [8, 49, 9, 50]);
    const hole = boundary(2, 'Stadt', 8, [8.4, 49.4, 8.6, 49.6]);
    const { polygons, complete } = assemblePolygons(
      {
        ...outer,
        ways: [...outer.ways, outer.ways[0], ...hole.ways.map((w) => ({ ...w, inner: true }))],
      },
      1,
    );
    expect(complete).toBe(true);
    expect(polygons).toHaveLength(1);
    expect(polygons[0]).toHaveLength(2);
    expect(pointInPolygon([8.5, 49.5], polygons[0])).toBe(false);
    expect(pointInPolygon([8.1, 49.1], polygons[0])).toBe(true);
  });
});

describe('Ebenen übereinanderlegen', () => {
  const build = (raw: RawBoundary[], configs = districts) => buildAdminLevels(raw, configs, area);
  const west = boundary(1, 'West', 9, [8.4, 49, 8.45, 49.1]);
  const east = boundary(2, 'Ost', 9, [8.45, 49, 8.5, 49.1]);

  test('jeder Punkt gehört zur kleinsten Fläche, aus der größeren wird sie ausgeschnitten', () => {
    const village = boundary(3, 'Dorf', 10, [8.46, 49.02, 8.48, 49.04]);
    const { adminLevels } = build([west, east, village]);
    const [level] = adminLevels;
    expect(level.coverage).toBe(1);
    expect(level.areas.map((a) => a.name)).toEqual(['Dorf', 'Ost', 'West']);
    const owners = (p: LonLat) =>
      level.areas.filter((a) => a.area.some((polygon) => pointInPolygon(p, polygon))).map((a) => a.name);
    expect(owners([8.47, 49.03])).toEqual(['Dorf']);
    expect(owners([8.47, 49.08])).toEqual(['Ost']);
    expect(owners([8.42, 49.03])).toEqual(['West']);
    // Zusammen ergeben die Flächen wieder das ganze Gebiet.
    const total = level.areas.reduce((sum, a) => sum + multiPolygonAreaM2(a.area), 0);
    expect(total / 1e6).toBeCloseTo(area.areaKm2, 1);
  });

  test('ist eine Fläche ganz unterteilt, zählen nur ihre Teile', () => {
    const north = boundary(4, 'Ost-Nord', 10, [8.45, 49.05, 8.5, 49.1]);
    const south = boundary(5, 'Ost-Süd', 10, [8.45, 49, 8.5, 49.05]);
    const { adminLevels, notes } = build([west, east, north, south]);
    expect(adminLevels[0].areas.map((a) => a.name)).toEqual(['Ost-Nord', 'Ost-Süd', 'West']);
    expect(notes).toEqual([
      { kind: 'info', text: 'Stadtteil: Ost ist weiter unterteilt. Es zählen die kleineren Flächen.' },
    ]);
  });

  test('Lücken stehen als Warnung da', () => {
    const { adminLevels, notes } = build([west]);
    expect(adminLevels[0].coverage).toBeCloseTo(0.5, 2);
    expect(notes[0]).toMatchObject({ kind: 'warning' });
    expect(notes[0].text).toMatch(/decken nur (50|49,\d) % des Gebiets ab/);
  });

  test('liegt alles in einer Fläche oder in keiner, entfällt die Frage', () => {
    const city = boundary(6, 'Großstadt', 9, [8, 48, 9, 50]);
    expect(build([city])).toEqual({
      adminLevels: [],
      notes: [
        {
          kind: 'info',
          text: 'Stadtteil: Das ganze Gebiet liegt in „Großstadt“. Die Frage danach entfällt.',
        },
      ],
    });
    expect(build([]).notes[0].text).toBe(
      'Stadtteil: Im Gebiet verläuft keine solche Grenze. Die Frage danach entfällt.',
    );
  });

  test('ein Nachbar, der den Rand nur streift, zählt nicht', () => {
    const neighbour = boundary(7, 'Nachbarort', 9, [8.5 - 0.0002, 49, 8.6, 49.1]);
    const { adminLevels } = build([west, east, neighbour]);
    expect(adminLevels[0].areas.map((a) => a.name)).toEqual(['Ost', 'West']);
  });

  test('eine Grenze mit Lücke im Gebiet wird gemeldet, eine weit weg nicht', () => {
    const broken = { ...east, ways: east.ways.slice(1) };
    // Der erste fehlende Weg liegt auf dem Rand, die übrigen laufen durchs Gebiet.
    const inside = boundary(8, 'Innen', 10, [8.42, 49.02, 8.44, 49.04]);
    const { notes } = build([west, broken, { ...inside, ways: inside.ways.slice(1) }]);
    expect(notes.at(-1)!.text).toMatch(/unvollständig .*: .*Innen/);
    const far = boundary(9, 'Fern', 9, [9, 50, 9.1, 50.1]);
    expect(
      build([west, east, { ...far, ways: far.ways.slice(1) }]).notes.some((n) => /unvollständig/.test(n.text)),
    ).toBe(false);
  });

  test('ein Nachbar mit Lücke, der nur am Rand entlangläuft, ist kein Grund zur Sorge', () => {
    const county = boundary(11, 'Landkreis', 9, [8.5, 48.5, 9, 49.5]);
    const { notes } = build([west, east, { ...county, ways: county.ways.slice(0, 3) }]);
    expect(notes).toEqual([]);
    const [side] = [county.ways[3].line];
    expect(side.every((p) => p[0] === 8.5)).toBe(true);
  });

  test('winzige Flächen zwischen den Gitterpunkten gehen nicht verloren', () => {
    const kiosk = boundary(10, 'Winzling', 10, [8.4701, 49.0301, 8.4704, 49.0303]);
    const { adminLevels } = build([west, east, kiosk]);
    expect(adminLevels[0].areas.map((a) => a.name)).toContain('Winzling');
  });
});

test('das Gitter liegt im Gebiet und ist so dicht wie angekündigt', () => {
  const ring: Ring = [[8.4, 49], [8.5, 49], [8.45, 49.1], [8.4, 49]];
  const triangle = new AreaIndex([[ring]]);
  const { points, spacingM } = triangle.grid(2000);
  expect(points.length).toBeGreaterThan(1800);
  expect(points.length).toBeLessThan(2200);
  expect(points.every((p) => triangle.contains(p))).toBe(true);
  expect(spacingM).toBeCloseTo(Math.sqrt((triangle.areaKm2 * 1e6) / 2000), 6);
});
