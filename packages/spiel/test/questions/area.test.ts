import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { Dice, shifted } from '../../../../tests/helpers/world.ts';
import {
  cellOf,
  farFrom,
  Nearest,
  toVec,
  within,
  zoneTouches,
  type LonLat,
} from '../../src/index.ts';

/**
 * Lagen, in denen der Randabstand kleiner ist als der Weg bis zur Fläche. Bei zufälligen
 * Fragen kommen sie selten vor, deshalb sind sie hier nachgestellt und von Hand gerechnet.
 */

/** So genau muss es stimmen, in Metern. Etwas mehr als der Spielraum in `zoneTouches`. */
const EXACT_M = 3;

/** Prüft viele Zonen, irgendwo in Baden-Württemberg und verschieden groß. */
async function forManyZones(
  check: (dice: Dice, somewhere: LonLat, radiusM: number) => void,
): Promise<void> {
  await fc.assert(
    fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
      const dice = new Dice(seed);
      check(dice, [dice.number(7.6, 10.4), dice.number(47.6, 49.7)], dice.number(100, 2000));
    }),
    { numRuns: 500 },
  );
}

describe('Berührt eine Zone die Fläche?', () => {
  test('auch die kleinste Fläche wird gefunden, egal wo sie in der Zone liegt', async () => {
    await forManyZones((dice, centre, radiusM) => {
      const { margin } = within(toVec(dice.near(centre, radiusM)), 2);
      // Einen Kreis müsste niemand suchen. Mit `near` geschieht es trotzdem.
      expect(zoneTouches({ margin, near: () => margin }, toVec(centre), radiusM)).toBe(true);
    });
  });

  test('beide Seiten einer Zelle sind nah, ihre Spitze aber nicht', async () => {
    await forManyZones((dice, tip, radiusM) => {
      const direction = dice.number(0, 2 * Math.PI);
      const halfAngle = dice.number(0.1, 1.4);
      // Alle drei Orte sind gleich weit von der Spitze weg, also treffen sich dort die Grenzen.
      const site = (angle: number) => toVec(shifted(tip, direction + angle, 3000));
      const cell = cellOf(site(0), [site(2 * halfAngle), site(-2 * halfAngle)]);

      const away = dice.number(0, 3 * radiusM);
      const turned = dice.number(0, Math.PI);
      const centre = shifted(tip, direction + turned, away);
      const beside = turned - halfAngle;
      const wayM = beside <= 0 ? 0 : beside < Math.PI / 2 ? away * Math.sin(beside) : away;
      if (Math.abs(wayM - radiusM) < EXACT_M) return;
      expect(zoneTouches(cell, toVec(centre), radiusM)).toBe(wayM < radiusM);
    });
  });

  test('mehrere Orte decken die Zone nur gemeinsam ab', async () => {
    await forManyZones((dice, centre, radiusM) => {
      const count = dice.whole(3, 8);
      const off = radiusM * dice.number(0.2, 1.5);
      const places = Array.from({ length: count }, (_, i) =>
        shifted(centre, (i / count) * 2 * Math.PI, off),
      );
      // Am weitesten weg von allen ist die Mitte oder der Rand genau zwischen zwei Orten.
      const between = off ** 2 + radiusM ** 2 - 2 * off * radiusM * Math.cos(Math.PI / count);
      const farthest = Math.max(off, Math.sqrt(between));
      const targets = new Nearest(places, (place) => [[place]]);
      const touches = (distanceM: number) =>
        zoneTouches(farFrom(targets, distanceM), toVec(centre), radiusM);
      expect([touches(farthest - EXACT_M), touches(farthest + EXACT_M)]).toEqual([true, false]);
    });
  });
});
