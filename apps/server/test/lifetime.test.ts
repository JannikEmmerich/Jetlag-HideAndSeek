import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { GameList, JoinInfo } from '@app/spiel';
import { GameServer, HOUR, MINUTE, Phone } from '../../../tests/helpers/game-server.ts';

let directory: string;
let server: GameServer;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'ende-'));
  server = await GameServer.start(directory);
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

const DAY = 24 * HOUR;

/** Anna sucht, Cem versteckt sich am Anger. Die Suche läuft. */
async function searching() {
  const { code, key } = await server.createGame();
  const keys = { anna: key, cem: await server.join(code, 'Cem', { name: 'Blau' }) };
  const anna = await server.connect(keys.anna);
  const cem = await server.connect(keys.cem);
  await anna.do({ type: 'startRound', team: 't2' });
  await cem.choose('n1');
  await server.pass(30 * MINUTE);
  return { code, keys, anna, cem };
}

/** Wie `searching`, danach ist Cem gefunden und hat seine Zeitboni eingetragen. */
async function played() {
  const setup = await searching();
  const { anna, cem } = setup;
  await server.pass(10 * MINUTE);
  await anna.do({ type: 'claimFound', round: 1 });
  await cem.do({ type: 'answerClaim', round: 1, accept: true });
  await cem.do({ type: 'setBonus', round: 1, minutes: 12 });
  return setup;
}

/** Ohne Handys, denn sonst müssten sie sich alle paar Sekunden melden. */
async function everyoneLeaves(): Promise<void> {
  for (const phone of server.phones.splice(0)) await phone.close();
}

const list = () => server.asHost<GameList>('/api/games');
const count = (table: string) => server.db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

/** Was davon irgendwo in den Dateien der Datenbank steht, auch in gelöschten Teilen */
function onDisk<T extends string | Buffer>(wanted: T[]): T[] {
  const files = readdirSync(directory).filter((name) => name.startsWith('spiel.db'));
  const content = files.map((name) => readFileSync(join(directory, name)));
  return wanted.filter((piece) => content.some((data) => data.includes(piece)));
}

describe('Ende von selbst', () => {
  test('nach 48 Stunden, in denen nichts passiert', async () => {
    const { anna } = await searching();
    await anna.moveTo(8.03, 49.03);
    const last = server.time.now();
    await everyoneLeaves();
    // Ein Handy, das nur noch seinen Standort schickt, hält kein Spiel am Leben.
    server.time.advance(2 * DAY - 1);
    expect((await list()).games).toMatchObject([{ phase: 'seeking', ended: false }]);
    server.time.advance(1);
    expect((await list()).games).toMatchObject([{ phase: null, ended: true }]);
    const event = server.db.prepare('SELECT at, event FROM game_events ORDER BY seq DESC').get();
    expect(event).toEqual({ at: last + 2 * DAY, event: '{"type":"gameEnded"}' });
    expect(count('positions')).toBe(0);
  });

  test('vor der ersten Runde erst nach zwei Wochen, damit Einladungen früh rausgehen können', async () => {
    await server.createGame();
    server.time.advance(14 * DAY - 1);
    expect((await list()).games).toMatchObject([{ ended: false }]);
    server.time.advance(1);
    expect((await list()).games).toMatchObject([{ ended: true }]);
    server.time.advance(DAY);
    // Es wurde nie gespielt, also bleibt auch keine Zeit.
    expect(await list()).toEqual({ games: [], finished: [] });
  });

  test('ein Spiel, das zu Ende ist, nimmt niemanden mehr auf, eine neue Runde setzt es fort', async () => {
    const { code, anna } = await played();
    await anna.do({ type: 'endGame' });
    const info = JSON.parse((await server.fetch(`/api/join/${code}`)).body) as JoinInfo;
    expect(info.ended).toBe(true);
    await expect(server.join(code, 'Eva', { id: 't1' })).rejects.toThrow('schon zu Ende');
    await anna.do({ type: 'startRound', team: 't1' });
    await everyoneLeaves();
    server.time.advance(DAY + HOUR);
    expect((await list()).games).toMatchObject([{ phase: 'seeking', ended: false }]);
  });
});

describe('Löschen', () => {
  test('24 Stunden nach dem Ende bleiben nur Teamnamen und Zeiten', async () => {
    const { code, keys, anna } = await played();
    await anna.do({ type: 'endGame' });
    const endedAt = server.time.now();
    await everyoneLeaves();
    server.time.advance(DAY - 1);
    expect((await list()).games).toHaveLength(1);
    // Wer die App noch offen hat, bekommt es gleich mit.
    const late = await server.connect(keys.cem);
    server.time.advance(1);
    await late.closed;
    expect(late.goodbye).toBe('unknown');

    const { games, finished } = await list();
    expect(games).toEqual([]);
    expect(finished).toEqual([
      {
        id: expect.any(String) as string,
        region: 'Testdorf',
        endedAt: new Date(endedAt).toISOString(),
        results: [
          {
            round: 1,
            team: { id: 't2', name: 'Blau', colour: expect.any(Number) as number },
            timeMs: 10 * MINUTE,
            bonusMinutes: 12,
          },
        ],
      },
    ]);
    expect((await server.fetch(`/api/join/${code}`)).status).toBe(404);
    expect((await Phone.open(server, keys.anna)).goodbye).toBe('unknown');

    await server.asHost(`/api/games/${finished[0].id}`, { method: 'DELETE' });
    expect(await list()).toEqual({ games: [], finished: [] });
  });

  test('auch in den Dateien der Datenbank steht danach nichts mehr davon', async () => {
    const { keys, anna, cem } = await searching();
    const device = await server.subscribe(keys.anna);
    await anna.moveTo(8.031234, 49.03);
    const topic = { kind: 'free', text: 'Siehst du Wasser?', draw: 1, keep: 1 } as const;
    await anna.do({ type: 'ask', round: 1, topic, position: [8.035678, 49.03] });
    await cem.do({ type: 'answer', round: 1, question: 'q1', answer: { text: 'Ja, einen Brunnen' } });
    // Rauschen, damit jedes Stück des Fotos einmalig ist
    const noise = { raw: { width: 200, height: 200, channels: 3 as const } };
    const file = await sharp(randomBytes(200 * 200 * 3), noise).jpeg().toBuffer();
    await server.sendPhoto(keys.cem, file, { type: 'sendCurse', text: 'Baut das nach' });
    const photo = server.db.prepare('SELECT data FROM photos').pluck().get() as Buffer;
    // Die Datenbank verteilt große Inhalte auf mehrere Stellen.
    const pieces = [700, 9_000, 20_000].map((start) => photo.subarray(start, start + 50));

    const texts = [
      '8.031234',
      'Siehst du Wasser',
      'Brunnen',
      '8.035678',
      'Baut das nach',
      '"Anger"',
      '"Cem"',
      device.target.endpoint,
      device.target.keys.auth,
    ];
    expect(onDisk(texts)).toEqual(texts);
    expect(onDisk(pieces)).toEqual(pieces);

    // Am Ende der Runde verschwinden Fotos und Live-Standorte.
    await anna.do({ type: 'claimFound', round: 1 });
    await cem.do({ type: 'answerClaim', round: 1, accept: true });
    expect(onDisk(texts)).toEqual(texts.slice(1));
    expect(onDisk(pieces)).toEqual([]);

    await anna.do({ type: 'endGame' });
    await everyoneLeaves();
    server.time.advance(DAY);
    expect(onDisk(texts)).toEqual([]);
    expect(onDisk(['Blau'])).toEqual(['Blau']);
    const tables = ['games', 'game_events', 'game_actions', 'game_keys', 'push_targets'];
    for (const table of tables) expect(count(table), table).toBe(0);
  });

  test('war der Server zu der Zeit aus, holt er es beim Start nach', async () => {
    const { anna } = await played();
    await anna.do({ type: 'endGame' });
    server = await server.restart(DAY + HOUR);
    expect(await list()).toMatchObject({ games: [], finished: [{ region: 'Testdorf' }] });

    await searching();
    server = await server.restart(50 * HOUR);
    expect((await list()).games).toMatchObject([{ ended: true }]);
    server = await server.restart(22 * HOUR);
    expect((await list()).games).toEqual([]);

    await searching();
    server = await server.restart(80 * HOUR);
    expect((await list()).games).toEqual([]);
  });
});
