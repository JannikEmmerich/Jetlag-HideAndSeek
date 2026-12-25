import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  areaTester,
  bboxOf,
  bboxOfVisible,
  circlePolygon,
  densify,
  distance,
  EARTH_RADIUS_M,
  emptyBbox,
  expandBbox,
  extentM,
  inBbox,
  meanOf,
  middleOf,
  pointInPolygon,
  polygonAreaM2,
  ringAreaM2,
  simplifyArea,
  simplifyLine,
  splitAtGaps,
  toVec,
  vecDistance,
  vecDistanceToSegment,
  type Bbox,
  type LonLat,
  type PolygonCoords,
  type Ring,
} from '../src/index.ts';

const RAD = Math.PI / 180;
const number = (min: number, max: number) => fc.double({ min, max, noNaN: true });
/** Punkte im Gebiet um Karlsruhe */
const nearKarlsruhe = fc.tuple(number(8.2, 8.7), number(48.8, 49.2)) as fc.Arbitrary<LonLat>;

function star(center: LonLat, radii: number[]): Ring {
  const ring = radii.map((r, i): LonLat => {
    const angle = (i / radii.length) * 2 * Math.PI;
    return [center[0] + r * Math.cos(angle), center[1] + r * Math.sin(angle)];
  });
  return [...ring, ring[0]];
}

describe('Entfernung', () => {
  test('stimmt mit bekannten Werten überein', () => {
    expect(distance([0, 0], [0, 90])).toBeCloseTo((EARTH_RADIUS_M * Math.PI) / 2, 3);
    expect(distance([179.5, 0], [-179.5, 0])).toBeCloseTo(EARTH_RADIUS_M * RAD, 3);
  });

  test('stimmt mit der Haversine-Formel überein', async () => {
    const haversine = ([lon1, lat1]: LonLat, [lon2, lat2]: LonLat) => {
      const h =
        Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
        Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
      return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
    };
    await fc.assert(
      fc.property(nearKarlsruhe, nearKarlsruhe, (a, b) => {
        expect(Math.abs(distance(a, b) - haversine(a, b))).toBeLessThan(0.001);
      }),
    );
  });

  test('der Abstand zur Strecke ist der kleinste Abstand zu ihren Punkten', async () => {
    await fc.assert(
      fc.property(nearKarlsruhe, nearKarlsruhe, nearKarlsruhe, (p, a, b) => {
        const [vp, va, vb] = [p, a, b].map(toVec);
        const exact = vecDistanceToSegment(vp, va, vb);
        const steps = 400;
        let sampled = Infinity;
        for (let i = 0; i <= steps; i++) {
          // Zwischenpunkte auf dem Großkreis. Die gerade Linie im Gradnetz liegt daneben.
          const [x, y, z] = va.map((value, k) => value + ((vb[k] - value) * i) / steps);
          const size = Math.hypot(x, y, z);
          sampled = Math.min(sampled, vecDistance(vp, [x / size, y / size, z / size]));
        }
        expect(exact).toBeLessThanOrEqual(sampled + 1e-6);
        expect(exact).toBeGreaterThanOrEqual(sampled - distance(a, b) / steps - 1e-6);
      }),
    );
  });

  test('stimmt auch neben Strecken, die nur Millimeter lang sind', async () => {
    const angle = number(0, 2 * Math.PI);
    await fc.assert(
      fc.property(nearKarlsruhe, angle, number(0.001, 5), number(0, 0.3), (a, w, metres, away) => {
        const [east, north] = [Math.cos(w), Math.sin(w)];
        const cosLat = Math.cos(a[1] * RAD);
        const b: LonLat = [a[0] + (east * metres) / 111_195 / cosLat, a[1] + (north * metres) / 111_195];
        const p: LonLat = [a[0] - (north * away) / cosLat, a[1] + east * away];
        const [vp, va, vb] = [p, a, b].map(toVec);
        const exact = vecDistanceToSegment(vp, va, vb);
        const ends = [vecDistance(vp, va), vecDistance(vp, vb)];
        expect(exact).toBeLessThanOrEqual(Math.min(...ends) + 1e-6);
        expect(exact).toBeGreaterThanOrEqual(Math.max(...ends) - distance(a, b) - 1e-6);
      }),
    );
  });
});

describe('Rechtecke und Flächen', () => {
  test('das vergrößerte Rechteck enthält den ganzen Umkreis', async () => {
    await fc.assert(
      fc.property(number(-170, 170), number(-70, 70), number(10, 150_000), (lon, lat, radius) => {
        const box = expandBbox([lon, lat, lon, lat], radius * 1.0001);
        const [ring] = circlePolygon([lon, lat], radius);
        expect(ring.every((p) => inBbox(p, box))).toBe(true);
      }),
    );
  });

  test('von Linien zählt nur das Stück im Ausschnitt', async () => {
    const view: Bbox = [8.3, 48.9, 8.5, 49.1];
    const line = fc.array(nearKarlsruhe, { minLength: 2, maxLength: 4 });
    await fc.assert(
      fc.property(line, (points) => {
        const seen = bboxOfVisible([points], view) ?? emptyBbox();
        const inside = bboxOf(densify(points, 20).filter((p) => inBbox(p, view)));
        // Zwischen zwei Punkten der dichten Linie darf es etwas weiter gehen.
        const [low, high] = [inside.map((x) => x - 0.0004), inside.map((x) => x + 0.0004)];
        if (inside[0] <= inside[2]) {
          seen.forEach((x, i) => expect(x >= low[i] && x <= high[i]).toBe(true));
        } else if (seen[0] <= seen[2]) {
          // Nur eine Ecke gestreift
          expect(Math.max(seen[2] - seen[0], seen[3] - seen[1])).toBeLessThan(0.0004);
        }
      }),
    );
    expect(bboxOfVisible([[[8, 49], [9, 49]], [[8.4, 50], [8.4, 51]]], view)).toEqual([8.3, 49, 8.5, 49]);
    expect(bboxOfVisible([[[8, 48], [8, 50]]], view)).toBeNull();
  });

  test('alle Punkte des Kreises haben denselben Abstand zur Mitte', () => {
    const [ring] = circlePolygon([8.4, 49], 400);
    for (const p of ring) expect(distance([8.4, 49], p)).toBeCloseTo(400, 3);
  });

  test('der schnelle Flächentest urteilt wie der einfache, auch mit Loch', async () => {
    const radii = fc.array(number(0.02, 0.2), { minLength: 5, maxLength: 60 });
    await fc.assert(
      fc.property(radii, fc.array(nearKarlsruhe, { minLength: 30, maxLength: 30 }), (r, points) => {
        const polygon: PolygonCoords = [
          star([8.45, 49], r),
          star([8.45, 49], r.map((x) => x / 3)),
        ];
        const contains = areaTester([polygon]);
        for (const p of points) expect(contains(p)).toBe(pointInPolygon(p, polygon));
      }),
    );
  });

  test('der Name eines Gebiets steht im Schwerpunkt der größten Teilfläche', async () => {
    const small: PolygonCoords = [star([9, 50], [0.001, 0.001, 0.001])];
    await fc.assert(
      fc.property(nearKarlsruhe, nearKarlsruhe, nearKarlsruhe, (a, b, c) => {
        const triangle: PolygonCoords = [[a, b, c, a]];
        fc.pre(polygonAreaM2(triangle) > 1e6);
        const [lon, lat] = middleOf([small, triangle]);
        expect(lon).toBeCloseTo((a[0] + b[0] + c[0]) / 3, 6);
        expect(lat).toBeCloseTo((a[1] + b[1] + c[1]) / 3, 6);
      }),
    );
  });

  test('Flächeninhalt eines Gradfelds und Abzug von Löchern', () => {
    const field: Ring = [[8, 48], [9, 48], [9, 49], [8, 49], [8, 48]];
    const exact = EARTH_RADIUS_M ** 2 * RAD * (Math.sin(49 * RAD) - Math.sin(48 * RAD));
    expect(ringAreaM2(field)).toBeCloseTo(exact, -2);
    const hole: Ring = [[8.4, 48.4], [8.6, 48.4], [8.6, 48.6], [8.4, 48.6], [8.4, 48.4]];
    expect(polygonAreaM2([field, hole])).toBeCloseTo(exact - ringAreaM2(hole), -2);
  });
});

describe('Vereinfachen', () => {
  test('kein weggelassener Punkt liegt weiter weg als erlaubt', async () => {
    await fc.assert(
      fc.property(
        fc.array(nearKarlsruhe, { minLength: 2, maxLength: 60 }),
        number(10, 5000),
        (line, tolerance) => {
          const simple = simplifyLine(line, tolerance);
          expect(simple[0]).toEqual(line[0]);
          expect(simple.at(-1)).toEqual(line.at(-1));
          for (const p of line) {
            let nearest = simple.length === 1 ? distance(p, simple[0]) : Infinity;
            for (let i = 1; i < simple.length; i++) {
              const d = vecDistanceToSegment(toVec(p), toVec(simple[i - 1]), toVec(simple[i]));
              nearest = Math.min(nearest, d);
            }
            // Gerechnet wird beim Vereinfachen eben, das macht hier bis zu 1 % aus.
            expect(nearest).toBeLessThanOrEqual(tolerance * 1.01 + 60);
          }
        },
      ),
    );
  });

  test('Flächen bleiben geschlossen, winzige verschwinden', () => {
    const big = circlePolygon([8.4, 49], 5000, 360);
    const tiny = circlePolygon([8.5, 49], 5, 12);
    const result = simplifyArea([big, tiny], 20);
    expect(result).toHaveLength(1);
    const [ring] = result[0];
    expect(ring[0]).toEqual(ring.at(-1));
    expect(ring.length).toBeLessThan(80);
    expect(bboxOf(ring)[0]).toBeCloseTo(bboxOf(big[0])[0], 3);
  });
});

describe('Haufen von Punkten', () => {
  /** Punkte nach Osten, Angaben in Metern */
  const east = (...meters: number[]) =>
    meters.map((m): LonLat => [8.4 + m / (EARTH_RADIUS_M * RAD * Math.cos(49 * RAD)), 49]);

  test('Mitte und größte Ausdehnung', () => {
    expect(meanOf(east(0, 100, 500))[0]).toBeCloseTo(east(200)[0][0], 9);
    expect(extentM(east(100, 0, 500, 40))).toBeCloseTo(500, 1);
    expect(extentM(east(3))).toBe(0);
  });

  test('getrennt wird an Lücken oder einmal an der größten', () => {
    const points = east(0, 900, 30, 960, 5000);
    expect(splitAtGaps(points, 500)).toEqual([[0, 2], [1, 3], [4]]);
    expect(splitAtGaps(points, 10_000)).toEqual([[0, 1, 2, 3, 4]]);
    expect(splitAtGaps(points)).toEqual([[0, 1, 2, 3], [4]]);
    expect(splitAtGaps(east(0))).toEqual([[0]]);
    expect(splitAtGaps([])).toEqual([]);
  });

  test('verschiedene Gruppen liegen immer weiter auseinander als die Lücke', async () => {
    await fc.assert(
      fc.property(fc.array(nearKarlsruhe, { maxLength: 30 }), number(10, 20_000), (points, gap) => {
        const groups = splitAtGaps(points, gap);
        expect(groups.flat().sort((a, b) => a - b)).toEqual([...points.keys()]);
        groups.forEach((group, i) => {
          for (const other of groups.slice(i + 1)) {
            for (const a of group) {
              for (const b of other) expect(distance(points[a], points[b])).toBeGreaterThan(gap);
            }
          }
          // Innerhalb einer Gruppe führt eine Kette kurzer Schritte zu jedem Punkt.
          expect(splitAtGaps(group.map((k) => points[k]), gap)).toHaveLength(1);
        });
      }),
    );
  });
});
