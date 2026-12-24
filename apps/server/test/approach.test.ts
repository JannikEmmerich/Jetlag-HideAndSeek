import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { Approach, LonLat } from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import { GameServer, MINUTE, type Phone } from '../../../tests/helpers/game-server.ts';

/** Der Hinweis auf die Endphase, so wie ihn der Server aus den Standorten berechnet */

let directory: string;
let server: GameServer;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'hinweis-'));
  server = await GameServer.start(directory);
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

/** Mitten in der Zone am Anger und einen Kilometer daneben */
const INSIDE: LonLat = [8.011, 49.011];
const OUTSIDE: LonLat = [8.01, 49.02];
const SECOND = 1000;

/** Anna, Ben und Eva suchen, Cem versteckt sich am Anger. Die Suche läuft. */
async function searching(settings = {}) {
  const { code, key } = await server.createGame();
  const keys = {
    anna: key,
    ben: await server.join(code, 'Ben', { id: 't1' }),
    eva: await server.join(code, 'Eva', { id: 't1' }),
    cem: await server.join(code, 'Cem', { name: 'Blau' }),
  };
  const [anna, ben, eva, cem] = await Promise.all(Object.values(keys).map((k) => server.connect(k)));
  const device = await server.subscribe(keys.cem);
  const seekerDevice = await server.subscribe(keys.ben);
  const all = { ...config.sizes.S, ...settings };
  await anna.do({ type: 'changeSettings', size: 'S', settings: all });
  await anna.do({ type: 'startRound', team: 't2' });
  expect(approachOf(cem)).toBeNull();
  await cem.choose('n1');
  await server.pass(30 * MINUTE);
  return { anna, ben, eva, cem, device, seekerDevice };
}

function approachOf(phone: Phone): Approach | null {
  const { view } = phone;
  if (view.role !== 'hider') throw new Error(`Das ist ${view.role}.`);
  return view.round.approach;
}

/** Alle zehn Sekunden meldet jedes Handy seinen Standort. */
async function stay(places: [Phone, LonLat][], ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 10 * SECOND) {
    for (const [phone, [lon, lat]] of places) await phone.moveTo(lon, lat);
    await server.pass(10 * SECOND);
  }
}

const reminders = (titles: string[]) => titles.filter((t) => t === 'Endphase möglich').length;

describe('Hinweis auf die Endphase', () => {
  test('zählt, wer da ist, und kommt erst, wenn alle lange genug in der Zone sind', async () => {
    const { anna, ben, eva, cem, device, seekerDevice } = await searching();
    expect(approachOf(cem)).toEqual({ ready: false, count: { inside: 0, total: 0, unknown: 3 } });
    await stay([[anna, INSIDE], [ben, INSIDE], [eva, OUTSIDE]], 2 * MINUTE);
    expect(approachOf(cem)).toEqual({ ready: false, count: { inside: 2, total: 3, unknown: 0 } });
    expect(reminders(device.titles)).toBe(0);

    const all: [Phone, LonLat][] = [[anna, INSIDE], [ben, INSIDE], [eva, INSIDE]];
    await stay(all, 90 * SECOND);
    expect(approachOf(cem)).toMatchObject({ ready: false, count: { inside: 3 } });
    await stay(all, 10 * SECOND);
    expect(approachOf(cem)).toEqual({ ready: true, count: { inside: 3, total: 3, unknown: 0 } });
    expect(reminders(device.titles)).toBe(1);

    // Die Suchenden erfahren davon nichts, weder in der App noch per Push.
    for (const phone of [anna, ben, eva]) expect(phone.received.join()).not.toContain('approach');
    expect(reminders(seekerDevice.titles)).toBe(0);
  });

  test('ein altes Bild vom Standort zählt nicht, auch wenn sich danach niemand mehr meldet', async () => {
    const { anna, ben, eva, cem } = await searching();
    await stay([[anna, INSIDE], [ben, INSIDE], [eva, INSIDE]], 100 * SECOND);
    expect(approachOf(cem)?.ready).toBe(true);
    await server.pass(50 * SECOND);
    expect(approachOf(cem)?.ready).toBe(true);
    server.time.advance(1);
    await server.settle();
    expect(approachOf(cem)).toEqual({ ready: false, count: { inside: 0, total: 0, unknown: 3 } });
  });

  test('ist der Live-Standort abgeschaltet, kommt nur der Hinweis selbst', async () => {
    const { anna, ben, eva, cem, device } = await searching({ seekersVisible: false });
    await stay([[anna, INSIDE], [ben, INSIDE], [eva, OUTSIDE]], 2 * MINUTE);
    expect(approachOf(cem)).toEqual({ ready: false, count: null });
    await stay([[anna, INSIDE], [ben, INSIDE], [eva, INSIDE]], 100 * SECOND);
    expect(approachOf(cem)).toEqual({ ready: true, count: null });
    expect(reminders(device.titles)).toBe(1);
  });

  test('gibt es nur in der Suchzeit', async () => {
    const { anna, cem } = await searching();
    await stay([[anna, INSIDE]], 100 * SECOND);
    expect(approachOf(cem)?.ready).toBe(true);
    await cem.do({ type: 'startEndgame', round: 1 });
    expect(approachOf(cem)).toBeNull();
    await cem.do({ type: 'cancelEndgame', round: 1 });
    expect(approachOf(cem)?.ready).toBe(true);
    await cem.do({ type: 'startMove', round: 1 });
    expect(approachOf(cem)).toBeNull();
  });

  test('das Handy klingelt höchstens alle fünf Minuten', async () => {
    const { anna, cem, device } = await searching();
    await stay([[anna, INSIDE]], 100 * SECOND);
    expect(reminders(device.titles)).toBe(1);
    await stay([[anna, OUTSIDE]], 20 * SECOND);
    await stay([[anna, INSIDE]], 100 * SECOND);
    expect(approachOf(cem)?.ready).toBe(true);
    expect(reminders(device.titles)).toBe(1);
    // Sie sind immer noch da. Dann soll es das Team auch erfahren.
    await stay([[anna, INSIDE]], 4 * MINUTE);
    expect(reminders(device.titles)).toBe(2);
    await stay([[anna, INSIDE]], 10 * MINUTE);
    expect(reminders(device.titles)).toBe(2);
  });
});
