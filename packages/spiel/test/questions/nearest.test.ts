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

/** Punkte und längere Linien, bunt gemischt */
function someLines(dice: Dice): LonLat[][] {
  return Array.from({ length: dice.whole(1, 40) }, () => {
    const at: LonLat = [dice.number(8, 9), dice.number(48, 49)];
    return dice.number() < 0.5 ? [at] : Array.from({ length: 30 }, () => dice.near(at, 3000));
  });
}

const index = (lines: LonLat[][]) => new Nearest(lines, (line) => [line]);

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
        const nearest = index(lines);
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

  test('sortiert alles nach Entfernung', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const dice = new Dice(seed);
        const lines = someLines(dice);
        const p = toVec([dice.number(8, 9), dice.number(48, 49)]);
        const ranked = index(lines).ranked(p);
        expect(ranked[0]).toEqual(index(lines).find(p));
        expect(new Set(ranked.map((r) => r.value))).toEqual(new Set(lines));
        const away = ranked.map((r) => r.distanceM);
        expect(away).toEqual([...away].sort((a, b) => a - b));
        for (const { value, distanceM } of ranked) {
          expect(index([value]).distance(p)).toBe(distanceM);
        }
      }),
    );
  });

  test('ohne einige davon ist es, als hätte es sie nie gegeben', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const dice = new Dice(seed);
        const lines = someLines(dice);
        const share = dice.pick([0, 0.2, 0.8, 1]);
        const gone = new Set(lines.filter(() => dice.number() < share));
        const all = index(lines);
        const rest = all.without(gone);
        const rebuilt = index(lines.filter((line) => !gone.has(line)));
        expect(rest.values).toEqual(rebuilt.values);
        for (let i = 0; i < 10; i++) {
          const p = toVec([dice.number(8, 9), dice.number(48, 49)]);
          expect(rest.find(p)).toEqual(rebuilt.find(p));
          expect(rest.distance(p)).toBe(rebuilt.distance(p));
          expect(rest.ranked(p)).toEqual(rebuilt.ranked(p));
          // Den anderen fehlt danach nichts.
          expect(all.distance(p)).toBe(index(lines).distance(p));
        }
      }),
    );
  });

  test('ohne Orte gibt es keinen nächsten', () => {
    const nothing = new Nearest<LonLat>([], (p) => [[p]]);
    expect(nothing.find(toVec([8, 49]))).toBeNull();
    expect(nothing.ranked(toVec([8, 49]))).toEqual([]);
    expect(nothing.distance(toVec([8, 49]))).toBe(Infinity);
  });
});
