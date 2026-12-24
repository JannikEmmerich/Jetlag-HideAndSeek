import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  elapsed,
  gameTime,
  startClock,
  startWatch,
  stopWatch,
  whenReached,
  withSpeed,
} from '@app/spiel';

const START = 1_000_000;

describe('Spieluhr', () => {
  test('steht bei Pause still und läuft danach weiter', () => {
    let clock = startClock(START);
    clock = withSpeed(clock, START + 10_000, 0);
    clock = withSpeed(clock, START + 70_000, 1);
    expect(gameTime(clock, START + 9_000)).toBe(9_000);
    expect(gameTime(clock, START + 40_000)).toBe(10_000);
    expect(gameTime(clock, START + 75_000)).toBe(15_000);
  });

  test('eine Frist verschiebt sich um die Pause, während der Pause steht sie nicht fest', () => {
    const running = startClock(START);
    expect(whenReached(running, 30_000)).toBe(START + 30_000);
    const paused = withSpeed(running, START + 10_000, 0);
    expect(whenReached(paused, 30_000)).toBeNull();
    const resumed = withSpeed(paused, START + 60_000, 1);
    expect(whenReached(resumed, 30_000)).toBe(START + 80_000);
  });

  test('im Zeitraffer', () => {
    const clock = withSpeed(startClock(START), START, 60);
    expect(gameTime(clock, START + 1_000)).toBe(60_000);
    expect(whenReached(clock, 30 * 60_000)).toBe(START + 30_000);
  });

  test('vor dem Beginn steht sie auf null', () => {
    expect(gameTime(startClock(START), START - 5_000)).toBe(0);
  });

  test('zum angekündigten Zeitpunkt ist die Frist wirklich erreicht, eine Millisekunde vorher nicht', async () => {
    const change = fc.record({
      after: fc.integer({ min: 0, max: 3_600_000 }),
      speed: fc.constantFrom(0, 1, 5, 7, 20, 60),
    });
    await fc.assert(
      fc.property(fc.array(change), fc.integer({ min: 1, max: 86_400_000 }), (changes, target) => {
        let at = START;
        let clock = startClock(at);
        for (const { after, speed } of changes) clock = withSpeed(clock, (at += after), speed);
        clock = withSpeed(clock, at, 13);
        const reached = whenReached(clock, target)!;
        expect(gameTime(clock, reached)).toBeGreaterThanOrEqual(target);
        if (reached > at) expect(gameTime(clock, reached - 1)).toBeLessThan(target);
      }),
    );
  });
});

describe('Stoppuhr', () => {
  test('zählt nur, solange sie läuft', () => {
    let watch = startWatch([], 10);
    expect(elapsed(watch, 15)).toBe(5);
    watch = stopWatch(watch, 20);
    expect(elapsed(watch, 60)).toBe(10);
    watch = startWatch(watch, 60);
    expect(elapsed(watch, 100)).toBe(50);
    // Das Handy schätzt die Uhr des Servers und liegt manchmal knapp davor.
    expect(elapsed(watch, 59)).toBe(10);
  });

  test('läuft sie schon, ändert ein zweiter Start nichts', () => {
    const watch = startWatch([], 10);
    expect(startWatch(watch, 50)).toBe(watch);
  });

  test('zeigt auch, was sie früher anzeigte, und lässt sich rückwirkend anhalten', () => {
    const watch = startWatch(stopWatch(startWatch([], 10), 20), 60);
    expect([5, 15, 40, 70].map((game) => elapsed(watch, game))).toEqual([0, 5, 10, 20]);
    for (const game of [5, 10, 15, 40, 70]) {
      expect(elapsed(stopWatch(watch, game), 1000)).toBe(elapsed(watch, game));
    }
  });
});
