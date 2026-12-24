import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { elapsed, gameTime, startClock, whenReached, withSpeed } from '@app/spiel';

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

test('Stoppuhr', () => {
  expect(elapsed({ done: 5, since: null }, 100)).toBe(5);
  expect(elapsed({ done: 5, since: 60 }, 100)).toBe(45);
  // Das Handy schätzt die Uhr des Servers und liegt manchmal knapp davor.
  expect(elapsed({ done: 5, since: 101 }, 100)).toBe(5);
});
