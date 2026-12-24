import { describe, expect, test } from 'vitest';
import { shifted } from '../../../../tests/helpers/world.ts';
import {
  beyond,
  cellOf,
  closerTo,
  drawExclusions,
  expandBbox,
  intersection,
  pointInPolygon,
  toVec,
  within,
  type Area,
  type LonLat,
} from '../../src/index.ts';

/** Was alle Antworten zusammen ausschließen, an nachrechenbaren Beispielen */

const ZONE_M = 400;
const CENTRE: LonLat = [8.4, 49];
const [EAST, NORTH, WEST, SOUTH] = [0, 1, 2, 3].map((quarter) => (quarter * Math.PI) / 2);
const around = (p: LonLat, radiusM: number) => expandBbox([...p, ...p], radiusM);

/** Ist dieser Ort nach diesen Antworten ausgeschlossen? */
function excludedBy(allowed: Area[], window = around(CENTRE, 10_000)) {
  const { area } = drawExclusions(allowed, ZONE_M, window);
  return (p: LonLat) => area.some((polygon) => pointInPolygon(p, polygon));
}

describe('Alle Ausschlüsse zusammen', () => {
  test('das Team kann zwischen zwei Antworten hin- und herlaufen', () => {
    // Erst höchstens 1 km entfernt, dann weiter weg: Die beiden Flächen überlappen sich nicht.
    // Trotzdem stimmen beide Antworten, wenn der Kreis durch die Zone läuft.
    const excluded = excludedBy([within(toVec(CENTRE), 1000), beyond(toVec(CENTRE), 1000)]);
    const at = (meters: number) => shifted(CENTRE, EAST, meters);
    expect([0, 590].map((m) => excluded(at(m)))).toEqual([true, true]);
    expect([610, 1000, 1390].map((m) => excluded(at(m)))).toEqual([false, false, false]);
    expect([1410, 5000].map((m) => excluded(at(m)))).toEqual([true, true]);
  });

  describe('vor einer spitzen Ecke', () => {
    // Die Zelle des Orts ist ein schmaler Keil. Er beginnt an der Ecke und geht nach Norden.
    const place = shifted(CENTRE, NORTH, 1000);
    const neighbours = (angle: number) =>
      [EAST - angle, WEST + angle].map((to) => toVec(shifted(place, to, 2000 * Math.sin(angle))));
    const tilt = (10 * Math.PI) / 180;
    const wedge = cellOf(toVec(place), neighbours(tilt));
    const spots = Array.from({ length: 41 }, (_, i) => i / 40);
    /** Rund um die Ecke, aber nur dort, wo sie das Nächste an der Zelle ist */
    const ring = (meters: number) => spots.map((x) => shifted(CENTRE, SOUTH + 2.6 * (x - 0.5), meters));
    /** Neben der östlichen Seite */
    const beside = (meters: number) =>
      spots.map((x) => shifted(shifted(CENTRE, NORTH - tilt, 3000 * x), EAST - tilt, meters));

    test('zählt der Weg bis zur Ecke, nicht der bis zu einer Seite', () => {
      const excluded = excludedBy([wedge]);
      expect([place, ...beside(395), ...ring(395)].some(excluded)).toBe(false);
      expect(beside(405).every(excluded)).toBe(true);
      // An der Ecke hält sich die Zeichnung zurück: lieber zu wenig getönt als zu viel.
      expect(ring(500).every(excluded)).toBe(true);
      // Bis zu den gedachten Verlängerungen der Seiten wären es auch hier nur 260 m.
      expect(excluded(shifted(CENTRE, SOUTH, 1500))).toBe(true);
    });

    test('zählt die Ecke auch, wenn dort selbst keine Haltestelle mehr möglich ist', () => {
      const excluded = excludedBy([wedge, beyond(toVec(shifted(CENTRE, NORTH, 500)), 1000)]);
      expect(excluded(CENTRE)).toBe(true);
      expect(excluded(shifted(CENTRE, SOUTH, 300))).toBe(false);
    });

    test('bleibt nicht mehr frei als nötig, auch wenn sie noch so spitz ist', () => {
      // So sieht es in der Endphase aus, wenn zwei Grenzen fast gleich verlaufen.
      const sides = neighbours((2 * Math.PI) / 180).map((other) => closerTo(toVec(place), other));
      const excluded = excludedBy([intersection(sides)]);
      expect(excluded(shifted(CENTRE, SOUTH, 390))).toBe(false);
      expect(excluded(shifted(CENTRE, SOUTH, 500))).toBe(true);
    });

    test('zählt sie auch, wenn sie knapp außerhalb des Ausschnitts liegt', () => {
      const south = around(shifted(CENTRE, SOUTH, 1200), 1000);
      expect(excludedBy([wedge], south)(shifted(CENTRE, SOUTH, 300))).toBe(false);
    });
  });

  test('ohne Antwort ist nichts ausgeschlossen, bei einem Widerspruch alles', () => {
    const nothing = { area: [], lines: [] };
    expect(drawExclusions([], ZONE_M, around(CENTRE, 10_000))).toEqual(nothing);
    const [west, east] = [WEST, EAST].map((angle) => toVec(shifted(CENTRE, angle, 3000)));
    const excluded = excludedBy([within(west, 1000), within(east, 1000)]);
    expect([CENTRE, shifted(CENTRE, WEST, 3000), shifted(CENTRE, NORTH, 9000)].every(excluded)).toBe(true);
  });
});
