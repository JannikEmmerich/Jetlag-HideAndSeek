import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { GameList, RegionEdits, RegionSummary } from '@app/spiel';
import { GameServer, HOUR, MINUTE, PASSWORD } from '../../../tests/helpers/game-server.ts';
import { cameraPhoto } from '../../../tests/helpers/photo.ts';
import { restore, save, SAVED_TABLES } from '../src/backup.ts';
import { openDb } from '../src/db.ts';

/** Gehört zu laufenden Spielen oder entsteht von allein neu. */
const LEFT_OUT = [
  'game_actions',
  'game_events',
  'game_keys',
  'games',
  'geocode_cache',
  'host_sessions',
  'photos',
  'positions',
  'push_targets',
  'server_values',
];

let directory: string;
let server: GameServer;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'sicherung-'));
  server = await GameServer.start(directory);
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

const saveNow = () => save(join(directory, 'spiel.db'));
const regions = () => server.asHost<RegionSummary[]>('/api/regions');
const games = () => server.asHost<GameList>('/api/games');
const editsOf = (region: string) =>
  server.asHost<{ edits: RegionEdits }>(`/api/regions/${region}`).then(({ edits }) => edits);

/** Anna sucht Ben, der sich am Anger versteckt. */
async function searching(region: string) {
  const { code, key } = await server.createGame({ region });
  const keys = { anna: key, ben: await server.join(code, 'Ben', { name: 'Blau' }) };
  const anna = await server.connect(keys.anna);
  const ben = await server.connect(keys.ben);
  await anna.do({ type: 'startRound', team: 't2' });
  await ben.choose('n1');
  await server.pass(30 * MINUTE);
  return { code, keys, anna, ben };
}

/** Ein Gebiet, an dem der Host etwas geändert hat, und das Ergebnis eines Spiels darin */
async function regionAndResult(): Promise<string> {
  const region = await server.addRegion();
  const edits = { ...(await editsOf(region)), stationNames: { n1: 'Dorfanger' } };
  await server.asHost(`/api/regions/${region}/edits`, { method: 'PUT', body: edits });
  const { anna, ben } = await searching(region);
  await anna.do({ type: 'claimFound', round: 1 });
  await ben.do({ type: 'answerClaim', round: 1, accept: true });
  await anna.do({ type: 'endGame' });
  for (const phone of server.phones.splice(0)) await phone.close();
  server.time.advance(24 * HOUR);
  return region;
}

/** Fängt mit leerer Datenbank neu an, wie auf einem neuen Server. */
async function moveToNewServer(): Promise<void> {
  await server.stop();
  rmSync(directory, { recursive: true });
  directory = mkdtempSync(join(tmpdir(), 'sicherung-'));
  server = await GameServer.start(directory);
}

test('Gebiete samt Änderungen und Ergebnisse ziehen auf einen neuen Server um', async () => {
  const region = await regionAndResult();
  const before = { regions: await regions(), games: await games(), edits: await editsOf(region) };
  expect(before.games).toMatchObject({ games: [], finished: [{ region: 'Testdorf' }] });
  const { file, counts } = saveNow();
  expect(counts).toEqual({ regions: 1, finished_games: 1 });

  await moveToNewServer();
  // Der neue Server läuft dabei schon und zeigt alles sofort.
  expect(restore(server.db, file)).toEqual({ regions: 1, finished_games: 1 });
  expect({ regions: await regions(), games: await games(), edits: await editsOf(region) }).toEqual(
    before,
  );
  await searching(region);
});

test('von einem laufenden Spiel steht nichts in der Sicherung', async () => {
  const { keys, ben, anna } = await searching(await regionAndResult());
  await anna.moveTo(8.031234, 49.03);
  await ben.do({ type: 'sendCurse', round: 1, text: 'Hüpft auf einem Bein', minutes: null });
  await server.sendPhoto(keys.ben, await cameraPhoto([8.03, 49.03]), { type: 'sendCurse', text: 'Da' });
  const { target } = await server.subscribe(keys.anna);
  const { file } = saveNow();
  const live = server.db.serialize();
  for (const text of ['"Ben"', '8.031234', 'Hüpft', target.endpoint]) {
    expect([text, live.includes(text), file.includes(text)]).toEqual([text, true, false]);
  }

  const db = new Database(file);
  const tables = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .pluck()
    .all() as string[];
  // Eine neue Tabelle fällt hier auf, bis feststeht, ob sie in die Sicherung gehört.
  expect(tables).toEqual([...LEFT_OUT, ...SAVED_TABLES].sort());
  const rows = (name: string, from = db) => from.prepare(`SELECT count(*) FROM ${name}`).pluck().get();
  const used = LEFT_OUT.filter((table) => rows(table, server.db) !== 0);
  expect(used).toEqual(LEFT_OUT.filter((table) => table !== 'geocode_cache'));
  for (const table of LEFT_OUT) expect(rows(table), table).toBe(0);
  for (const table of SAVED_TABLES) expect(rows(table), table).toBe(1);
});

test('Wiederherstellen ergänzt nur und ändert nichts, was schon da ist', async () => {
  const region = await regionAndResult();
  const { file } = saveNow();
  await server.asHost(`/api/regions/${region}`, { method: 'PATCH', body: { name: 'Neuer Name' } });
  const extra = await server.addRegion();
  expect(restore(server.db, file)).toEqual({ regions: 0, finished_games: 0 });
  expect((await regions()).map(({ id, name }) => [id, name]).sort()).toEqual(
    [[region, 'Neuer Name'], [extra, 'Testdorf']].sort(),
  );
});

test('mit einer falschen Datei passiert nichts', async () => {
  await regionAndResult();
  const { file } = saveNow();
  const newer = new Database(file);
  newer.pragma('user_version = 999');
  const attempts: [Buffer, string][] = [
    [Buffer.alloc(0), 'Die Sicherung ist leer.'],
    [Buffer.from('Hallo '.repeat(1000)), 'Das ist keine Sicherung dieser App'],
    [newer.serialize(), 'stammt von einer neueren Version der App'],
  ];
  await moveToNewServer();
  for (const [content, message] of attempts) {
    expect(() => restore(server.db, content)).toThrow(message);
  }
  expect(await regions()).toEqual([]);
});

test('auf der Kommandozeile, auch wenn der Server aus ist', async () => {
  const script = fileURLToPath(new URL('../src/backup-cli.ts', import.meta.url));
  const run = (command: string, folder: string, input?: Buffer) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, command], {
      cwd: directory,
      input,
      env: { HOST_PASSWORT: PASSWORD, DATEN_ORDNER: folder, NODE_NO_WARNINGS: '1' },
    });
    return { status, stdout, message: stderr.toString() };
  };
  await regionAndResult();
  const running = run('sichern', directory);
  expect(running).toMatchObject({ status: 0, message: 'Gesichert: 1 Gebiet, 1 Ergebnis\n' });
  await server.stop();
  expect(existsSync(join(directory, 'spiel.db-wal'))).toBe(false);
  expect(run('sichern', directory).stdout.equals(running.stdout)).toBe(true);

  const fresh = mkdtempSync(join(tmpdir(), 'sicherung-'));
  try {
    expect(run('wiederherstellen', fresh, Buffer.from('Hallo'))).toMatchObject({
      status: 1,
      message: 'Das ist keine Sicherung dieser App, oder sie ist beschädigt.\n',
    });
    const back = run('wiederherstellen', fresh, running.stdout);
    expect(back.message).toBe(
      'Ergänzt: 1 Gebiet, 1 Ergebnis. Was schon da war, ist unverändert.\n',
    );
    const db = openDb(join(fresh, 'spiel.db'));
    expect(db.prepare('SELECT name FROM regions').pluck().all()).toEqual(['Testdorf']);
    db.close();
  } finally {
    rmSync(fresh, { recursive: true });
  }
  server = await GameServer.start(directory, server.surroundings);
});
