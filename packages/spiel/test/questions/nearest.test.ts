import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { Dice } from '../../../../tests/helpers/world.ts';
import {
  distance,
  Nearest,
  toVec,
  vecDistanceToSegment,
  type LonLat,
} from '../../src/index.ts';

describe('Nächster Ort', () => {
  test('findet dasselbe wie ein Vergleich mit allen', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const dice = new Dice(seed);
        const spot = (): LonLat => [dice.number(8, 9), dice.number(48, 49)];
        /** Mal ein einzelner Punkt, mal eine lange Linie */
        const lines = Array.from({ length: dice.whole(1, 60) }, () => {
          let p = spot();
          const line = [p];
          for (let k = dice.pick([0, 0, 1, 7, 8, 9, 40]); k > 0; k--) {
            line.push((p = dice.near(p, 3000)));
          }
          return line;
        });
        const nearest = new Nearest(lines, (line) => [line]);
        for (let i = 0; i < 20; i++) {
          const p = dice.number() < 0.5 ? spot() : dice.near(dice.pick(dice.pick(lines)), 500);
          const away = (line: LonLat[]) =>
            line.length === 1
              ? distance(p, line[0])
              : Math.min(
                  ...line.slice(1).map((b, k) => vecDistanceToSegment(toVec(p), toVec(line[k]), toVec(b))),
                );
          const found = nearest.find(toVec(p))!;
          expect(found.distanceM).toBe(Math.min(...lines.map(away)));
          expect(away(found.value)).toBe(found.distanceM);
          // Hier fängt die Suche beim letzten Treffer an, gern auch ganz woanders.
          expect(nearest.distance(toVec(p))).toBe(found.distanceM);
        }
      }),
    );
  });

  test('ohne Orte gibt es keinen nächsten', () => {
    const nothing = new Nearest<LonLat>([], (p) => [[p]]);
    expect(nothing.find(toVec([8, 49]))).toBeNull();
    expect(nothing.distance(toVec([8, 49]))).toBe(Infinity);
  });
});
