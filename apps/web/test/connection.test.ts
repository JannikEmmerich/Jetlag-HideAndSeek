import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PhotoRequest, Position, Topic } from '@app/spiel';
import { deadZone, type DeadZone } from '../../../tests/helpers/dead-zone.ts';
import { GameServer, MINUTE, type ManualTime } from '../../../tests/helpers/game-server.ts';
import { cameraPhoto } from '../../../tests/helpers/photo.ts';
import { GameConnection } from '../src/game/connection.ts';
import { ApiError } from '../src/lib/api.ts';

/** Die Verbindung im Handy gegen den echten Server, dazwischen eine Leitung mit Funkloch. */

const TIMING = {
  pingMs: 60,
  answerMs: 120,
  checkMs: 80,
  actionMs: 400,
  photoMs: 30,
  retryMs: [20, 40],
};

class Storage {
  readonly items = new Map<string, string>();
  readonly space: number;
  constructor(space = Infinity) {
    this.space = space;
  }
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => {
    if (value.length > this.space) throw new Error('Der Speicher ist voll.');
    this.items.set(key, value);
  };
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
  const connection = new GameConnection({
    key,
    url,
    storage,
    timing: TIMING,
    sendPhoto: (request, photo) => sendPhoto(key, request, photo),
  });
  open.push(connection);
  return connection;
}

/** Auch Fotos nehmen den Weg durch das Funkloch. */
async function sendPhoto(key: string, request: PhotoRequest, photo: string): Promise<string | null> {
  const query = new URLSearchParams(Object.entries(request).map(([k, v]) => [k, String(v)]));
  const response = await fetch(`${zone.url}/api/play/photos?${query.toString()}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/octet-stream' },
    body: Buffer.from(photo.split(',')[1], 'base64'),
    signal: AbortSignal.timeout(500),
  });
  const { error, message } = (await response.json()) as { error: string | null; message?: string };
  if (!response.ok) throw new ApiError(response.status, message ?? '');
  return error;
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
  if (view?.role !== 'seeker' && view?.role !== 'hider') throw new Error('Es läuft keine Runde.');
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
    server = await GameServer.start(directory, server.surroundings);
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
    expect(roundOf(reloaded)).toMatchObject({
      phase: 'seeking',
      counted: [{ from: 30 * MINUTE, to: null }],
    });
  });
});

describe('Antworten', () => {
  const RADAR: Topic = { kind: 'radar', radiusM: 1000 };
  const PHOTO: Topic = { kind: 'photo', text: 'Ein Straßenschild' };
  let photo: string;

  beforeEach(async () => {
    photo = `data:image/jpeg;base64,${(await cameraPhoto([8.01, 49.01])).toString('base64')}`;
    await startRound();
    const cem = await server.connect(keys.cem);
    expect(await cem.choose('n1')).toBeNull();
    await cem.close();
    await server.pass(30 * MINUTE);
  });

  const ask = async (topic: Topic) => {
    const [anna] = server.phones;
    const position: Position['position'] = [8.02, 49.02];
    expect(await anna.do({ type: 'ask', round: 1, topic, position })).toBeNull();
  };
  const answers = (connection: GameConnection) =>
    roundOf(connection).questions.map((question) => question.answer);

  test('warten, bis wieder Netz da ist, auch über ein Neuladen hinweg', async () => {
    const storage = new Storage();
    const cem = phone(keys.cem, storage);
    await online(cem);
    await ask(RADAR);
    await until(() => expect(roundOf(cem).questions).toHaveLength(1));
    zone.enter();
    void cem.do({ type: 'answer', round: 1, question: 'q1', answer: { choice: 'yes' } });
    void cem.do({ type: 'answer', round: 1, question: 'q1', answer: { choice: 'no' } });
    const unsentAnswer = { question: 'q1', answer: { choice: 'no' } };
    expect(cem.getSnapshot()).toMatchObject({ unsentAnswer });
    await offline(cem);
    cem.close();

    const reloaded = phone(keys.cem, storage);
    expect(reloaded.getSnapshot()).toMatchObject({ unsentAnswer });
    // Inzwischen läuft die Antwortzeit ab. Getippt wurde rechtzeitig, und nur das zählt.
    await server.pass(6 * MINUTE);
    expect(server.phones[0].questions[0]).toMatchObject({ status: 'open', late: true });
    zone.leave();
    await until(() => expect(answers(reloaded)).toEqual([{ choice: 'no' }]));
    expect(roundOf(reloaded).questions[0].late).toBe(false);
    expect(reloaded.getSnapshot().unsentAnswer).toBeNull();
  });

  test('ein Foto geht am WebSocket vorbei und kommt auch nach einem Funkloch an', async () => {
    const cem = phone(keys.cem);
    await online(cem);
    await ask(PHOTO);
    await until(() => expect(roundOf(cem).questions).toHaveLength(1));
    const sent = vi.spyOn(WebSocket.prototype, 'send');
    zone.enter();
    const done = cem.do({ type: 'answer', round: 1, question: 'q1', answer: { photo } });
    expect(cem.getSnapshot().unsentAnswer?.answer).toEqual({ photo });
    await offline(cem);
    zone.leave();
    expect(await done).toBe(true);
    await until(() => expect(answers(cem)).toEqual([{ photo: expect.any(String) as string }]));
    expect(cem.getSnapshot()).toMatchObject({ unsentAnswer: null, problem: null });
    expect(Math.max(...sent.mock.calls.map(([data]) => String(data).length))).toBeLessThan(500);
    sent.mockRestore();
  });

  test('ein Foto gilt erst als gesendet, wenn es auch im Stand zu sehen ist', async () => {
    const cem = phone(keys.cem);
    await online(cem);
    await ask(PHOTO);
    await until(() => expect(roundOf(cem).questions).toHaveLength(1));
    // Der Server bestätigt es über eine andere Leitung. Die ist hier schneller.
    zone.delaySockets(30);
    expect(await cem.do({ type: 'answer', round: 1, question: 'q1', answer: { photo } })).toBe(true);
    expect(answers(cem)).toEqual([{ photo: expect.any(String) as string }]);
  });

  test('ersetzte Fotos warten auch, jedes zu seiner Frage', async () => {
    const cem = phone(keys.cem);
    await online(cem);
    for (const question of ['q1', 'q2']) {
      await ask({ ...PHOTO, text: `Foto zu ${question}` });
      await until(() => expect(roundOf(cem).questions.at(-1)?.id).toBe(question));
      expect(await cem.do({ type: 'answer', round: 1, question, answer: { photo } })).toBe(true);
    }
    await until(() => expect(answers(cem)).not.toContain(null));
    const before = answers(cem);
    zone.enter();
    const done = ['q1', 'q2'].map((question) =>
      cem.do({ type: 'correct', round: 1, question, answer: { photo } }),
    );
    // Länger, als andere Aktionen auf Netz warten
    await new Promise((resolve) => setTimeout(resolve, TIMING.actionMs + 100));
    expect(cem.getSnapshot().problem).toBeNull();
    zone.leave();
    expect(await Promise.all(done)).toEqual([true, true]);
    await until(() => {
      const after = answers(cem);
      expect(after[0]).not.toEqual(before[0]);
      expect(after[1]).not.toEqual(before[1]);
    });
  });

  test('lehnt der Server ein Foto ab, sagt die App warum und versucht es nicht weiter', async () => {
    const cem = phone(keys.cem);
    await online(cem);
    await ask(PHOTO);
    await until(() => expect(roundOf(cem).questions).toHaveLength(1));
    const broken = `data:image/jpeg;base64,${Buffer.from('kein Bild').toString('base64')}`;
    const answer = { photo: broken };
    expect(await cem.do({ type: 'answer', round: 1, question: 'q1', answer })).toBe(false);
    expect(cem.getSnapshot().problem).toMatch(/Bild|Foto/);
    expect(cem.getSnapshot().unsentAnswer).toBeNull();
  });

  test('passt ein Foto nicht in den Speicher, übersteht der Rest trotzdem ein Neuladen', async () => {
    const storage = new Storage(8_000);
    const cem = phone(keys.cem, storage);
    await online(cem);
    await ask(PHOTO);
    await until(() => expect(roundOf(cem).questions).toHaveLength(1));
    zone.enter();
    void cem.do({ type: 'chooseStation', round: 1, station: 'n2' });
    void cem.do({ type: 'answer', round: 1, question: 'q1', answer: { photo } });
    cem.close();
    expect(phone(keys.cem, storage).getSnapshot()).toMatchObject({
      unsentStation: 'n2',
      unsentAnswer: null,
    });
  });
});

describe('„Gefunden“ und Flüche', () => {
  beforeEach(async () => {
    await startRound();
    const cem = await server.connect(keys.cem);
    expect(await cem.choose('n1')).toBeNull();
    await cem.close();
    await server.pass(30 * MINUTE);
  });

  test('„Gefunden“ zählt ab dem Antippen, auch wenn es erst viel später ankommt', async () => {
    await server.pass(MINUTE);
    const storage = new Storage();
    const ben = phone(keys.ben, storage);
    await online(ben);
    zone.enter();
    void ben.do({ type: 'claimFound', round: 1 });
    expect(ben.getSnapshot().unsentClaim).toBe(true);
    await offline(ben);
    ben.close();

    const reloaded = phone(keys.ben, storage);
    expect(reloaded.getSnapshot().unsentClaim).toBe(true);
    // Noch einmal tippen ändert daran nichts.
    await server.pass(3 * MINUTE);
    void reloaded.do({ type: 'claimFound', round: 1 });
    await server.pass(4 * MINUTE);
    zone.leave();
    await until(() => expect(roundOf(reloaded).claim).toMatchObject({ side: 'seeker' }));
    const [{ from, to }] = roundOf(reloaded).counted;
    expect(from).toBe(30 * MINUTE);
    expect(to).toBeGreaterThanOrEqual(31 * MINUTE);
    expect(to).toBeLessThan(32 * MINUTE);
    await until(() => expect(reloaded.getSnapshot().unsentClaim).toBe(false));
  });

  test('mehrere Flüche kommen alle an, auch der mit Foto', async () => {
    const photo = `data:image/jpeg;base64,${(await cameraPhoto([8.01, 49.01])).toString('base64')}`;
    const storage = new Storage();
    const cem = phone(keys.cem, storage);
    await online(cem);
    zone.enter();
    const curse = { type: 'sendCurse', round: 1, minutes: null } as const;
    void cem.do({ ...curse, text: 'Rückwärts gehen' });
    void cem.do({ ...curse, text: 'So einen Turm bauen', photo });
    void cem.do({ ...curse, text: 'Nur flüstern', minutes: 10 });
    const texts = ['Rückwärts gehen', 'So einen Turm bauen', 'Nur flüstern'];
    expect(cem.getSnapshot().unsentCurses).toEqual(texts);
    await offline(cem);
    cem.close();

    const reloaded = phone(keys.cem, storage);
    expect(reloaded.getSnapshot().unsentCurses).toEqual(texts);
    zone.leave();
    await until(() => expect(reloaded.getSnapshot().unsentCurses).toEqual([]));
    const { curses } = roundOf(reloaded);
    expect(curses.map((c) => c.text).sort()).toEqual([...texts].sort());
    expect(curses.map((c) => c.photo !== null)).toEqual(
      curses.map((c) => c.text === 'So einen Turm bauen'),
    );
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
