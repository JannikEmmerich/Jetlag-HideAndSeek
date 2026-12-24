import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Position } from '@app/spiel';
import { deadZone, type DeadZone } from '../../../tests/helpers/dead-zone.ts';
import { GameServer, MINUTE, type ManualTime } from '../../../tests/helpers/game-server.ts';
import { GameConnection } from '../src/game/connection.ts';

/** Die Verbindung im Handy gegen den echten Server, dazwischen eine Leitung mit Funkloch. */

const TIMING = { pingMs: 60, answerMs: 120, checkMs: 80, actionMs: 400, retryMs: [20, 40] };

class Storage {
  readonly items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
  removeItem = (key: string) => void this.items.delete(key);
}

let directory: string;
let server: GameServer;
let time: ManualTime;
let zone: DeadZone;
let keys: { anna: string; ben: string; cem: string };
const open: GameConnection[] = [];

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'handy-'));
  server = await GameServer.start(directory);
  time = server.time;
  zone = await deadZone(() => server.url);
  const { code, key } = await server.createGame();
  keys = {
    anna: key,
    ben: await server.join(code, 'Ben', { id: 't1' }),
    cem: await server.join(code, 'Cem', { name: 'Blau' }),
  };
});
afterEach(async () => {
  for (const connection of open.splice(0)) connection.close();
  await zone.close();
  await server.stop();
  rmSync(directory, { recursive: true });
});

function phone(key: string, storage = new Storage()): GameConnection {
  const url = `${zone.url.replace('http', 'ws')}/api/ws`;
  const connection = new GameConnection({ key, url, storage, timing: TIMING });
  open.push(connection);
  return connection;
}

const until = (check: () => void) => vi.waitFor(check, { timeout: 3_000, interval: 5 });
const online = (connection: GameConnection) =>
  until(() => expect(connection.getSnapshot().online).toBe(true));
const offline = (connection: GameConnection) =>
  until(() => expect(connection.getSnapshot().online).toBe(false));

/** Startet eine Runde, in der sich Cem versteckt. */
async function startRound(): Promise<void> {
  const anna = await server.connect(keys.anna);
  expect(await anna.do({ type: 'startRound', team: 't2' })).toBeNull();
}

const roundOf = (connection: GameConnection) => {
  const { view } = connection.getSnapshot();
  if (!view || view.role === 'lobby') throw new Error('Es läuft keine Runde.');
  return view.round;
};
const stationOf = (connection: GameConnection) => {
  const { view } = connection.getSnapshot();
  return view?.role === 'hider' ? view.round.station?.name : undefined;
};

describe('Verbindung', () => {
  test('holt den Stand und führt Aktionen aus', async () => {
    const ben = phone(keys.ben);
    expect(ben.getSnapshot()).toMatchObject({ view: null, online: false });
    await online(ben);
    expect(ben.getSnapshot().view!.me.name).toBe('Ben');
    expect(await ben.do({ type: 'rename', name: 'Benno' })).toBe(true);
    expect(ben.getSnapshot().view!.me.name).toBe('Benno');
    expect(await ben.do({ type: 'rename', name: 'Anna' })).toBe(false);
    expect(ben.getSnapshot().problem).toContain('„Anna“ gibt es schon.');
    ben.dismissProblem();
    expect(ben.getSnapshot().problem).toBeNull();
  });

  test('gleicht die Uhr mit dem Server ab', async () => {
    const ben = phone(keys.ben);
    await online(ben);
    // Der Testserver lebt in einer anderen Zeit als dieser Rechner.
    await until(() => expect(Math.abs(ben.now() - time.now())).toBeLessThan(200));
  });

  test('merkt ein Funkloch von selbst und kommt danach zurück', async () => {
    const ben = phone(keys.ben);
    await online(ben);
    zone.enter();
    await offline(ben);
    await startRound();
    expect(ben.getSnapshot().view!.role).toBe('lobby');
    zone.leave();
    await online(ben);
    expect(ben.getSnapshot().view!.role).toBe('seeker');
  });

  test('überlebt einen Neustart des Servers', async () => {
    const ben = phone(keys.ben);
    await online(ben);
    await server.stop();
    await offline(ben);
    server = await GameServer.start(directory, time);
    await startRound();
    await online(ben);
    expect(ben.getSnapshot().view!.role).toBe('seeker');
  });

  test('gibt auf, wenn die Person nicht mehr dabei ist', async () => {
    const ben = phone(keys.ben);
    await online(ben);
    const anna = await server.connect(keys.anna);
    await anna.do({ type: 'removePlayer', player: 'p2' });
    await until(() => expect(ben.getSnapshot()).toMatchObject({ ended: 'unknown', online: false }));
    const stranger = phone('kein-schluessel');
    await until(() => expect(stranger.getSnapshot().ended).toBe('unknown'));
  });
});

describe('Aktionen im Funkloch', () => {
  test('eine Pause ohne Netz wird nach kurzer Zeit als gescheitert gemeldet', async () => {
    await startRound();
    const ben = phone(keys.ben);
    await online(ben);
    zone.enter();
    expect(await ben.do({ type: 'pause' })).toBe(false);
    expect(ben.getSnapshot().problem).toContain('Keine Verbindung.');
    zone.leave();
    await online(ben);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ben.getSnapshot().view!.paused).toBeNull();
  });

  test('ein kurzer Aussetzer schadet nicht: Die Aktion kommt genau einmal an', async () => {
    const ben = phone(keys.ben);
    await online(ben);
    zone.enter();
    const renamed = ben.do({ type: 'rename', name: 'Benno' });
    setTimeout(zone.leave, 150);
    expect(await renamed).toBe(true);
    const events = server.db.prepare('SELECT event FROM game_events').pluck().all() as string[];
    expect(events.filter((e) => e.includes('playerRenamed'))).toHaveLength(1);
  });

  test('die Haltestelle wartet, bis wieder Netz da ist, auch über ein Neuladen hinweg', async () => {
    await startRound();
    const storage = new Storage();
    const cem = phone(keys.cem, storage);
    await online(cem);
    zone.enter();
    void cem.do({ type: 'chooseStation', round: 1, station: 'n1' });
    void cem.do({ type: 'chooseStation', round: 1, station: 'n2' });
    expect(cem.getSnapshot().unsentStation).toBe('n2');
    await offline(cem);
    cem.close();

    // Neu geladen, noch immer ohne Netz: Der letzte Stand ist sofort wieder da.
    const reloaded = phone(keys.cem, storage);
    expect(reloaded.getSnapshot().view!.role).toBe('hider');
    expect(reloaded.getSnapshot().unsentStation).toBe('n2');
    time.advance(40 * MINUTE);
    zone.leave();
    await online(reloaded);
    await until(() => expect(stationOf(reloaded)).toBe('Bahnhof'));
    expect(reloaded.getSnapshot().unsentStation).toBeNull();
    // Getippt wurde vor dem Ende der Versteckzeit, also zählt die Zeit ab deren Ende.
    expect(roundOf(reloaded)).toMatchObject({ phase: 'seeking', counted: { since: 30 * MINUTE } });
  });
});

describe('Standorte', () => {
  const here = (lon: number): Position => ({
    at: time.now(),
    position: [lon, 49.03],
    accuracyM: 8,
    source: 'gps',
  });

  test('der letzte wird nach dem Funkloch nachgereicht', async () => {
    await startRound();
    const [anna] = server.phones;
    const ben = phone(keys.ben);
    await online(ben);
    ben.sendPosition(here(8.03));
    await until(() => expect(anna.positions.get('p2')?.position).toEqual([8.03, 49.03]));
    zone.enter();
    await offline(ben);
    time.advance(20_000);
    ben.sendPosition(here(8.04));
    ben.sendPosition(here(8.05));
    zone.leave();
    await until(() => expect(anna.positions.get('p2')?.position).toEqual([8.05, 49.03]));
  });

  test('der eigene Standort verlässt das Handy im versteckten Team nicht', async () => {
    await startRound();
    const cem = phone(keys.cem);
    await online(cem);
    const sent = vi.spyOn(WebSocket.prototype, 'send');
    cem.sendPosition(here(8.01));
    expect(await cem.do({ type: 'pause' })).toBe(true);
    expect(sent.mock.calls.map(([data]) => String(data)).join()).not.toContain('8.01');
    expect(sent).toHaveBeenCalled();
    sent.mockRestore();
  });

  test('ohne Bewegung wird die Verbindung nicht für tot gehalten', async () => {
    await startRound();
    const ben = phone(keys.ben);
    await online(ben);
    let interruptions = 0;
    ben.subscribe(() => (interruptions += ben.getSnapshot().online ? 0 : 1));
    // Derselbe Standort noch einmal: Der Server hat darauf nichts zu sagen.
    const position = here(8.03);
    for (let i = 0; i < 20; i++) {
      ben.sendPosition(position);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(interruptions).toBe(0);
  });
});
