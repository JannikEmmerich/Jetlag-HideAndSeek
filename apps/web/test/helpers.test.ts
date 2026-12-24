import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AppInfo, LonLat } from '@app/spiel';
import { isReachable, joinLink, personalLink } from '../src/game/links.ts';
import { positionOn } from '../src/game/walk.ts';
import { formatAge, formatCode, formatDistance, formatDuration } from '../src/lib/format.ts';
import { canKeepAwake, isInstalled, isIos } from '../src/lib/platform.ts';
import { fold, matches } from '../src/lib/search.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Anzeige', () => {
  test('Dauern', () => {
    expect(formatDuration(59_999)).toBe('0:59');
    expect(formatDuration(29 * MINUTE + 5 * SECOND)).toBe('29:05');
    expect(formatDuration(HOUR + 2 * MINUTE + 3 * SECOND)).toBe('1:02:03');
    expect(formatDuration(-5000)).toBe('0:00');
    // Ein Countdown steht erst auf null, wenn er wirklich um ist.
    expect(formatDuration(1, Math.ceil)).toBe('0:01');
    expect(formatDuration(30 * MINUTE - 1, Math.ceil)).toBe('30:00');
  });

  test('Alter eines Standorts', () => {
    expect([-2000, 4000, 40_000, 89_000, 91_000, 89 * MINUTE, 3 * HOUR].map(formatAge)).toEqual([
      'gerade eben',
      'gerade eben',
      'vor 40 s',
      'vor 89 s',
      'vor 2 min',
      'vor 89 min',
      'vor 3 h',
    ]);
  });

  test('Entfernungen und Spielcode', () => {
    // Zwischen Zahl und Einheit bricht die Zeile nie um.
    expect([7.4, 99, 123, 994, 1250, 12_340, 123_456].map(formatDistance)).toEqual([
      '7\u00a0m',
      '99\u00a0m',
      '120\u00a0m',
      '990\u00a0m',
      '1,3\u00a0km',
      '12,3\u00a0km',
      '123\u00a0km',
    ]);
    expect(formatCode('012345')).toBe('012 345');
  });
});

test('die Suche verzeiht Groß- und Kleinschreibung, Akzente, ß und die Reihenfolge', () => {
  const found = (name: string, query: string) => matches(fold(name), query);
  expect(found('Durlacher Straße', 'strasse durl')).toBe(true);
  expect(found('Mühlburger Tor', 'MUHLB')).toBe(true);
  expect(found('Entenfang', 'enten fang')).toBe(true);
  expect(found('Entenfang', 'enten tor')).toBe(false);
});

describe('Simulierter Weg im Testmodus', () => {
  const from: LonLat = [8, 49];
  // Ein Grad nach Norden sind gut 111 km.
  const to: LonLat = [8, 50];
  const walk = { from, to, since: HOUR, speedKmh: 111.2 };

  test('folgt der Spieluhr', () => {
    expect(positionOn(walk, HOUR)).toEqual(from);
    expect(positionOn(walk, 1.5 * HOUR)[1]).toBeCloseTo(49.5, 2);
    expect(positionOn(walk, 1.5 * HOUR)[0]).toBe(8);
    expect(positionOn(walk, 3 * HOUR)).toEqual(to);
    // Die Uhren zweier Geräte gehen nie ganz gleich.
    expect(positionOn(walk, HOUR - SECOND)).toEqual(from);
  });

  test('ohne Tempo steht die Figur sofort am Ziel', () => {
    expect(positionOn({ ...walk, speedKmh: null }, HOUR)).toEqual(to);
    expect(positionOn({ ...walk, to: from }, HOUR)).toEqual(from);
  });
});

test('Links nennen die Adresse, die andere Geräte erreichen', () => {
  vi.stubGlobal('window', { location: { origin: 'http://localhost:3000' } });
  const info = { lanOrigin: 'http://192.168.0.5:3000' } as AppInfo;
  expect(joinLink(info, '012345')).toBe('http://192.168.0.5:3000/b/012345');
  expect(isReachable(joinLink(info, '012345'))).toBe(true);
  expect(personalLink({ ...info, lanOrigin: null }, 'abc')).toBe('http://localhost:3000/start/abc');
  expect(isReachable('http://localhost:3000/b/012345')).toBe(false);
});

describe('Geräte', () => {
  const device = (
    userAgent: string,
    { installed = false, wakeLock = true, platform = '', maxTouchPoints = 0 } = {},
  ) => {
    const able = wakeLock ? { wakeLock: {} } : {};
    vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints, ...able });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: installed }) });
  };
  const iphone = (version: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X)`;

  test('iPhone und iPad werden erkannt, auch wenn sich ein iPad als Mac ausgibt', () => {
    device(iphone('26_1'));
    expect([isIos(), isInstalled()]).toEqual([true, false]);
    device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 5 });
    expect(isIos()).toBe(true);
    device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel' });
    expect(isIos()).toBe(false);
    device('Mozilla/5.0 (Linux; Android 16; Pixel 7)', { installed: true });
    expect([isIos(), isInstalled()]).toEqual([false, true]);
  });

  test('in der installierten App hält erst iOS 18.4 das Display wach', () => {
    const versions = ['16_7', '18_3', '18_4', '26_0'];
    const awake = (installed: boolean) =>
      versions.map((version) => {
        device(iphone(version), { installed });
        return canKeepAwake();
      });
    expect(awake(true)).toEqual([false, false, true, true]);
    expect(awake(false)).toEqual([true, true, true, true]);
    device(iphone('26_0'), { wakeLock: false });
    expect(canKeepAwake()).toBe(false);
  });
});
