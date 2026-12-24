import { describe, expect, test } from 'vitest';
import { approachOf, extendTrack, type LonLat, type Track } from '@app/spiel';
import { shifted } from '../../../../tests/helpers/world.ts';

const CENTRE: LonLat = [8.4, 49];
const ZONE = { centre: CENTRE, radiusM: 400 };
const SECOND = 1000;

/** So viele Meter östlich der Haltestelle */
const east = (meters: number) => shifted(CENTRE, 0, meters);

/** Alle zehn Sekunden ein Standort. `speed` ist das Tempo der Spieluhr. */
function walk(
  positions: LonLat[],
  { everyS = 10, speed = 1, track = [], from = 0 }: {
    everyS?: number;
    speed?: number;
    track?: Track;
    from?: number;
  } = {},
): Track {
  return positions.reduce<Track>((known, position, i) => {
    const at = from + i * everyS * SECOND;
    return extendTrack(known, { at, game: at * speed, position });
  }, track);
}

const staying = (count: number, meters = 100) => Array.from({ length: count }, () => east(meters));
const ready = (...tracks: Track[]) => approachOf(tracks, ZONE, tracks[0].at(-1)!.at).ready;

describe('Hinweis auf die Endphase', () => {
  test('kommt nach 90 Sekunden in der Zone', () => {
    expect(ready(walk(staying(9)))).toBe(false);
    expect(ready(walk(staying(10)))).toBe(true);
  });

  test('erst wenn alle Suchenden mit aktuellem Standort da sind', () => {
    const inside = walk(staying(10));
    const outside = walk(staying(10, 500));
    const now = 90 * SECOND;
    expect(approachOf([inside, inside, outside], ZONE, now)).toEqual({
      ready: false,
      count: { inside: 2, total: 3, unknown: 0 },
    });
    expect(approachOf([inside, [], inside], ZONE, now)).toEqual({
      ready: true,
      count: { inside: 2, total: 2, unknown: 1 },
    });
  });

  test('ein alter Standort zählt nicht mehr, und ohne Standorte gibt es keinen Hinweis', () => {
    const track = walk(staying(10));
    expect(approachOf([track], ZONE, 150 * SECOND).ready).toBe(true);
    expect(approachOf([track], ZONE, 150 * SECOND + 1)).toEqual({
      ready: false,
      count: { inside: 0, total: 0, unknown: 1 },
    });
    expect(approachOf([], ZONE, 0).ready).toBe(false);
  });

  test('wer noch in der Bahn sitzt, ist nicht angekommen', () => {
    // Mit 30 km/h quer durch eine große Zone
    const track = walk(Array.from({ length: 13 }, (_, i) => east(i * 83 - 500)));
    expect(approachOf([track], { centre: CENTRE, radiusM: 800 }, 120 * SECOND).ready).toBe(false);
    // Danach zu Fuß weiter
    const later = walk(staying(13, 496), { track, from: 130 * SECOND });
    expect(approachOf([later], { centre: CENTRE, radiusM: 800 }, 250 * SECOND).ready).toBe(true);
  });

  test('zu Fuß stört nicht, auch nicht mit ungenauer Ortung', () => {
    // 5 km/h, dazu springt die Ortung um 20 m hin und her.
    const track = walk(Array.from({ length: 13 }, (_, i) => east(i * 14 + (i % 2) * 20)));
    expect(ready(track)).toBe(true);
  });

  test('wer die Zone zwischendurch verlässt, fängt von vorn an', () => {
    const left = walk([...staying(8), east(450), ...staying(9)]);
    expect(ready(left)).toBe(false);
    expect(ready(walk(staying(1), { track: left, from: 180 * SECOND }))).toBe(true);
  });

  test('nach einer langen Lücke fängt es von vorn an', () => {
    const before = walk(staying(5));
    const after = walk(staying(5), { track: before, from: 200 * SECOND });
    expect(ready(after)).toBe(false);
  });

  test('im Zeitraffer reichen wenige Standorte, in der Pause vergeht keine Zeit', () => {
    expect(ready(walk(staying(2), { everyS: 2, speed: 60 }))).toBe(true);
    expect(ready(walk(staying(100), { speed: 0 }))).toBe(false);
  });

  test('nach einer Pause zählt die Zeit davor weiter', () => {
    const before = walk(staying(6));
    const pause = Array.from({ length: 60 }, (_, i) => ({ at: (60 + 10 * i) * SECOND, game: 50_000 }));
    const paused = pause.reduce<Track>(
      (track, sample) => extendTrack(track, { ...sample, position: east(100) }),
      before,
    );
    const track = [1, 2, 3, 4].reduce<Track>(
      (known, i) =>
        extendTrack(known, {
          at: (650 + 10 * i) * SECOND,
          game: 50_000 + 10 * i * SECOND,
          position: east(100),
        }),
      paused,
    );
    expect(ready(track)).toBe(true);
    // Gespeichert bleibt nur, was für den Hinweis zählt.
    expect(track.length).toBeLessThan(15);
  });

  test('auch bei vielen Standorten bleibt die Spur kurz', () => {
    expect(walk(staying(2000), { everyS: 0.5 }).length).toBeLessThan(60);
  });
});
