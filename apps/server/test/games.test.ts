import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import {
  elapsed,
  gameTimeIn,
  PROTOCOL_VERSION,
  type GameList,
  type JoinInfo,
  type Region,
  type RegionEdits,
} from '@app/spiel';
import {
  GameServer,
  HOUR,
  MINUTE,
  Phone,
  type ManualTime,
} from '../../../tests/helpers/game-server.ts';
import { config } from '../../../tests/helpers/job.ts';

let directory: string;
let server: GameServer;
let time: ManualTime;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'spiel-'));
  server = await GameServer.start(directory);
  time = server.time;
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

interface Setup {
  code: string;
  keys: { anna: string; ben: string; cem: string; dora: string };
  anna: Phone;
  ben: Phone;
  cem: Phone;
  dora: Phone;
}

/** Anna (Host) und Ben sind Team Rot, Cem und Dora Team Blau. */
async function lobby(changes: Parameters<GameServer['createGame']>[0] = {}): Promise<Setup> {
  const { code, key } = await server.createGame(changes);
  const ben = await server.join(code, 'Ben', { id: 't1' });
  const cem = await server.join(code, 'Cem', { name: 'Blau' });
  const dora = await server.join(code, 'Dora', { id: 't2' });
  return {
    code,
    keys: { anna: key, ben, cem, dora },
    anna: await server.connect(key),
    ben: await server.connect(ben),
    cem: await server.connect(cem),
    dora: await server.connect(dora),
  };
}

/** Team Blau versteckt sich, die Versteckzeit hat gerade begonnen. */
async function round(changes: Parameters<typeof lobby>[0] = {}): Promise<Setup> {
  const setup = await lobby(changes);
  expect(await setup.anna.do({ type: 'startRound', team: 't2' })).toBeNull();
  return setup;
}

/** Gezählte Zeit in Minuten, wie sie auf diesem Handy steht */
function counted(phone: Phone): number {
  const { view } = phone;
  if (view.role === 'lobby') throw new Error('Es läuft keine Runde.');
  return elapsed(view.round.counted, gameTimeIn(view.clock, time.now())) / MINUTE;
}

const phaseOf = (phone: Phone) => (phone.view.role === 'lobby' ? null : phone.view.round.phase);

describe('Beitritt', () => {
  test('mit dem Spielcode, ohne Konto', async () => {
    const { code, ben, cem } = await lobby();
    expect(code).toMatch(/^\d{6}$/);
    expect(ben.view).toMatchObject({ role: 'lobby', me: { name: 'Ben', team: 't1', host: false } });
    expect(cem.view.players.map((p) => p.name)).toEqual(['Anna', 'Ben', 'Cem', 'Dora']);
    const info = JSON.parse((await server.fetch(`/api/join/${code}`)).body) as JoinInfo;
    expect(info).toMatchObject({
      region: 'Testdorf',
      hidingTeam: null,
      teams: [
        { name: 'Rot', members: ['Anna', 'Ben'] },
        { name: 'Blau', members: ['Cem', 'Dora'] },
      ],
    });
  });

  test('vergebene Namen und falsche Angaben werden erklärt', async () => {
    const { code } = await lobby();
    const attempt = (body: unknown) => server.fetch('/api/join', { body });
    const taken = await attempt({ code, name: 'ben', team: { id: 't1' } });
    expect(taken.status).toBe(409);
    expect(taken.body).toContain('„ben“ gibt es schon.');
    expect((await attempt({ code, name: ' ', team: { id: 't1' } })).body).toContain('Der Name fehlt');
    expect((await attempt({ code, name: 'Eva', team: { id: 't9' } })).body).toContain('gibt es nicht mehr');
  });

  test('wer Spielcodes durchprobiert, wird gebremst', async () => {
    const { code } = await server.createGame();
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 20; i++) expect((await server.fetch(`/api/join/${wrong}`)).status).toBe(404);
    expect((await server.fetch(`/api/join/${code}`)).status).toBe(429);
    time.advance(10 * MINUTE);
    expect((await server.fetch(`/api/join/${code}`)).status).toBe(200);
  });

  test('wer als Host angemeldet ist, bekommt auch im Spiel Host-Rechte', async () => {
    const { code } = await server.createGame();
    const body = { code, name: 'Anna Handy', team: { id: 't1' } };
    const { key } = await server.asHost<{ key: string }>('/api/join', { body });
    expect((await server.connect(key)).view.me.host).toBe(true);
  });

  test('anlegen, auflisten und löschen darf nur der Host', async () => {
    const { code, cem } = await round();
    await cem.choose('n1');
    for (const [method, path] of [['GET', '/api/games'], ['POST', '/api/games'], ['DELETE', '/api/games/x']]) {
      expect((await server.fetch(path, { method })).status).toBe(401);
    }
    const { games: [game], finished } = await server.asHost<GameList>('/api/games');
    expect(finished).toEqual([]);
    expect(game).toEqual({
      id: expect.any(String) as string,
      code,
      region: 'Testdorf',
      size: 'S',
      testMode: false,
      createdAt: '2026-12-28T09:00:00.000Z',
      players: 4,
      phase: 'hiding',
      ended: false,
    });
    await server.asHost(`/api/games/${game.id}`, { method: 'DELETE' });
    await cem.closed;
    expect(cem.goodbye).toBe('unknown');
    expect(await server.asHost('/api/games')).toEqual({ games: [], finished: [] });
    expect((await server.fetch(`/api/join/${code}`)).status).toBe(404);
  });
});

describe('Verbindung', () => {
  test('ein unbekannter Schlüssel und eine alte Oberfläche werden abgewiesen', async () => {
    const { key } = await server.createGame();
    expect((await Phone.open(server, 'falsch')).goodbye).toBe('unknown');
    expect((await Phone.open(server, key, 0)).goodbye).toBe('outdated');
  });

  test('ohne Anmeldung gibt es keine Antwort', async () => {
    const early = await Phone.dial(server);
    early.send({ t: 'ping', sent: 1 });
    await early.closed;
    const nonsense = await Phone.dial(server);
    nonsense.send('kein JSON');
    await nonsense.closed;
    const incomplete = await Phone.dial(server);
    incomplete.send('{"t":"do","id":"a"}');
    await incomplete.closed;
    const silent = await Phone.dial(server);
    time.advance(10_000);
    await silent.closed;
    const all = [early, nonsense, incomplete, silent];
    expect(all.flatMap((p) => p.received)).toEqual([]);
  });

  test('in der Lobby ist zu sehen, wer gerade da ist', async () => {
    const { anna, ben, cem } = await lobby();
    expect(anna.view).toMatchObject({ online: ['p1', 'p2', 'p3', 'p4'] });
    await cem.close();
    expect(anna.view).toMatchObject({ online: ['p1', 'p2', 'p4'] });
    // Ben verliert das Netz, sein Handy meldet sich nicht ab.
    server.phones.splice(server.phones.indexOf(ben), 1);
    await server.pass(MINUTE);
    expect(anna.view).toMatchObject({ online: ['p1', 'p4'] });
  });

  test('wer entfernt wird, verliert die Verbindung und den Zugang', async () => {
    const { anna, ben, keys } = await lobby();
    await anna.do({ type: 'removePlayer', player: 'p2' });
    await ben.closed;
    expect(ben.goodbye).toBe('unknown');
    expect((await Phone.open(server, keys.ben)).goodbye).toBe('unknown');
    const path = `/api/play/region/${anna.view.map.region}`;
    expect((await server.fetch(path, { key: keys.anna })).status).toBe(200);
    expect((await server.fetch(path, { key: keys.ben })).status).toBe(403);
  });
});

describe('Überlastung', () => {
  /** Kein Handy schickt je so viel auf einmal. */
  function flood(phone: Phone): void {
    for (let i = 0; i < 1000; i++) {
      const action = { type: 'rename', name: `Ben ${i}` } as const;
      phone.send({ t: 'do', id: `flut-${i}`, madeAt: time.now(), action });
    }
  }
  const actionsOf = (player: string) =>
    server.db.prepare('SELECT count(*) FROM game_actions WHERE player = ?').pluck().get(player);

  test('wer den Server mit Aktionen überschüttet, wird getrennt, die anderen spielen weiter', async () => {
    const { keys, anna, ben } = await lobby();
    flood(ben);
    await ben.closed;
    expect(actionsOf('p2')).toBeLessThanOrEqual(500);
    expect(await anna.do({ type: 'startRound', team: 't2' })).toBeNull();

    // Kein Abschied für immer: Nach einer Weile geht es ganz normal weiter.
    expect(ben.goodbye).toBeNull();
    await server.pass(MINUTE);
    const back = await server.connect(keys.ben);
    expect(await back.do({ type: 'pause' })).toBeNull();
  });

  test('alle Verbindungen und Anfragen einer Person zählen zusammen', async () => {
    const { keys, ben, cem } = await lobby();
    const access = async (key: string) => (await server.fetch('/api/play/access', { key })).status;
    expect(await access(keys.ben)).toBe(200);
    flood(ben);
    await ben.closed;
    expect(await access(keys.ben)).toBe(429);
    const again = await Phone.dial(server);
    again.send({ t: 'hello', version: PROTOCOL_VERSION, key: keys.ben });
    await again.closed;
    expect(again.received).toEqual([]);

    expect(await access(keys.cem)).toBe(200);
    expect(await cem.do({ type: 'rename', name: 'Cemal' })).toBeNull();
  });

  test('große Nachrichten zählen mehr', async () => {
    const { ben } = await lobby();
    const stations = Array.from({ length: 5000 }, (_, i) => `n${10 ** 10 + i}`);
    for (let i = 0; i < 20; i++) {
      const action = { type: 'markStations', round: 1, stations, excluded: true } as const;
      ben.send({ t: 'do', id: `groß-${i}`, madeAt: time.now(), action });
    }
    await ben.closed;
    expect(actionsOf('p2')).toBeLessThan(10);
  });

  test('öffnet jemand zu viele Verbindungen, endet die älteste', async () => {
    const { keys, ben, cem } = await lobby();
    const more = [];
    for (let i = 0; i < 5; i++) more.push(await server.connect(keys.ben));
    await ben.closed;
    expect([...more, cem].map((phone) => phone.isOpen)).toEqual(Array(6).fill(true));
  });

  test('liest ein Handy nichts mehr, sammelt der Server nicht endlos Nachrichten dafür', async () => {
    const { anna, ben } = await lobby();
    const waiting = vi.spyOn(WebSocket.prototype, 'bufferedAmount', 'get');
    onTestFinished(() => waiting.mockRestore());
    waiting.mockReturnValue(5 * 1024 * 1024);
    anna.send({ t: 'do', id: 'a', madeAt: time.now(), action: { type: 'rename', name: 'Anne' } });
    await ben.closed;
    expect(ben.goodbye).toBeNull();
  });

  test('ständiges Beitreten wird gebremst', async () => {
    const { code } = await server.createGame();
    const attempt = async () =>
      (await server.fetch('/api/join', { body: { code, name: 'Anna', team: { id: 't1' } } })).status;
    for (let i = 0; i < 100; i++) expect(await attempt()).toBe(409);
    expect(await attempt()).toBe(429);
    time.advance(MINUTE);
    expect(await attempt()).toBe(409);
  });
});

describe('Aktionen', () => {
  test('kommt eine doppelt an, zählt sie einmal, auch nach einem Neustart', async () => {
    const { keys, anna, ben } = await round();
    const id = 'aktion-0001';
    expect(await ben.do({ type: 'pause' }, { id })).toBeNull();
    expect(await anna.do({ type: 'resume' })).toBeNull();
    expect(await ben.do({ type: 'pause' }, { id })).toBeNull();
    expect(ben.view.paused).toBeNull();
    server = await server.restart();
    const again = await server.connect(keys.ben);
    expect(await again.do({ type: 'pause' }, { id })).toBeNull();
    expect(again.view.paused).toBeNull();
  });

  test('eine abgelehnte wird beim zweiten Mal nicht doch noch ausgeführt', async () => {
    const { anna, ben } = await lobby();
    const id = 'aktion-0002';
    const refused = 'Eine Pause gibt es nur während einer Runde.';
    expect(await ben.do({ type: 'pause' }, { id })).toBe(refused);
    await anna.do({ type: 'startRound', team: 't2' });
    expect(await ben.do({ type: 'pause' }, { id })).toBe(refused);
    expect(ben.view.paused).toBeNull();
  });

  test('falsche Angaben werden beantwortet statt verschluckt', async () => {
    const { anna } = await lobby();
    expect(await anna.do({ type: 'rename', name: '' })).toContain('Der Name fehlt');
    expect(await anna.do({ type: 'fliegen' } as never)).toEqual(expect.any(String));
    expect(anna.isOpen).toBe(true);
  });
});

describe('Runde', () => {
  test('die Suchzeit beginnt von selbst, alle Handys bekommen es mit', async () => {
    const { anna, cem, dora } = await round();
    expect(anna.view).toMatchObject({ role: 'seeker', round: { hidingTeam: 't2', phase: 'hiding' } });
    await cem.choose('n1');
    expect(dora.station).toBe('Anger');
    await server.pass(29 * MINUTE);
    expect(phaseOf(anna)).toBe('hiding');
    await server.pass(MINUTE);
    expect([anna, cem, dora].map(phaseOf)).toEqual(['seeking', 'seeking', 'seeking']);
    await server.pass(12 * MINUTE);
    expect([anna, cem].map(counted)).toEqual([12, 12]);
  });

  test('eine Pause hält alles an', async () => {
    const { anna, ben, cem } = await round();
    await cem.choose('n1');
    await server.pass(20 * MINUTE);
    await ben.do({ type: 'pause' });
    expect(cem.view.paused).toEqual({ by: 'p2' });
    await server.pass(HOUR);
    expect(phaseOf(anna)).toBe('hiding');
    await cem.do({ type: 'resume' });
    await server.pass(15 * MINUTE);
    expect(counted(anna)).toBe(5);
  });

  test('ein Neustart mitten in der Runde kostet nichts, auch wenn währenddessen die Frist ablief', async () => {
    const { keys, cem } = await round();
    const started = time.now();
    await cem.choose('n2');
    await server.pass(25 * MINUTE);
    server = await server.restart(20 * MINUTE);
    const last = server.db.prepare('SELECT at, event FROM game_events ORDER BY seq DESC').get();
    expect(last).toEqual({ at: started + 30 * MINUTE, event: '{"type":"searchStarted"}' });
    const [anna, dora] = [await server.connect(keys.anna), await server.connect(keys.dora)];
    expect(phaseOf(anna)).toBe('seeking');
    expect(counted(anna)).toBe(15);
    expect(dora.station).toBe('Bahnhof');
    await server.pass(MINUTE);
    expect(counted(dora)).toBe(16);
  });

  test('ein Neustart während der Pause ändert nichts', async () => {
    const { keys, ben } = await round();
    await server.pass(10 * MINUTE);
    await ben.do({ type: 'pause' });
    server = await server.restart(5 * HOUR);
    const anna = await server.connect(keys.anna);
    expect(anna.view.paused).toEqual({ by: 'p2' });
    await anna.do({ type: 'resume' });
    await server.pass(19 * MINUTE);
    expect(phaseOf(anna)).toBe('hiding');
    await server.pass(MINUTE);
    expect(phaseOf(anna)).toBe('seeking');
  });

  test('im Funkloch rechtzeitig gewählt zählt, auch wenn der Server es erst später erfährt', async () => {
    const { keys, anna, cem, dora } = await round();
    await cem.close();
    await server.pass(20 * MINUTE);
    const tapped = time.now();
    await server.pass(25 * MINUTE);
    expect(anna.view).toMatchObject({ round: { stationMissing: true } });
    expect(counted(anna)).toBe(0);
    const back = await server.connect(keys.cem);
    expect(await back.choose('n3', tapped)).toBeNull();
    expect(dora.station).toBe('Friedhof');
    expect(counted(anna)).toBe(15);
  });

  test('im Testmodus läuft die Zeit auf Wunsch schneller', async () => {
    const { anna, ben, cem } = await round({ testMode: true });
    await cem.choose('n1');
    await ben.do({ type: 'setSpeed', speed: 60 });
    await server.pass(30_000);
    expect(phaseOf(anna)).toBe('seeking');
    await server.pass(10_000);
    expect(counted(anna)).toBe(10);
  });

  /** Ein Gebiet, an dem der Host vor dem Spiel etwas geändert hat */
  async function editedRegion(changes: Partial<RegionEdits>): Promise<string> {
    const region = await server.addRegion();
    const { edits } = JSON.parse(
      (await server.fetch(`/api/regions/${region}`, { host: true })).body,
    ) as { edits: RegionEdits };
    await server.asHost(`/api/regions/${region}/edits`, {
      method: 'PUT',
      body: { ...edits, ...changes },
    });
    return region;
  }

  test('Haltestellen, die der Host gestrichen hat, stehen nicht zur Wahl', async () => {
    const { cem } = await round({ region: await editedRegion({ stationsOff: ['n1'] }) });
    expect(await cem.choose('n1')).toBe('Diese Haltestelle spielt nicht mit.');
    expect(await cem.choose('n2')).toBeNull();
  });

  test('umbenannte, abgetrennte und zusammengelegte Haltestellen gelten auch im Spiel', async () => {
    // Der Bus hält jetzt an einer eigenen Haltestelle, und der Friedhof gehört zum Anger.
    const region = await editedRegion({
      stationNames: { n1: 'Dorfanger', x1: 'Busbahnhof' },
      stopsMoved: { n22: 'x1', n3: 'n1' },
    });
    const { cem } = await round({ region });
    expect(await cem.choose('x1')).toBeNull();
    expect(cem.station).toBe('Busbahnhof');
    expect(await cem.choose('n1')).toBeNull();
    expect(cem.station).toBe('Dorfanger');
    expect(await cem.choose('n3')).toBe('Diese Haltestelle spielt nicht mit.');
  });
});

describe('Standorte', () => {
  const placeOf = (phone: Phone, player: string) => phone.positions.get(player)?.position;

  test('Suchende sehen sich gegenseitig, das versteckte Team sieht sie auch', async () => {
    const { anna, ben, cem } = await round();
    await anna.moveTo(8.03, 49.03);
    for (const phone of [anna, ben, cem]) expect(placeOf(phone, 'p1')).toEqual([8.03, 49.03]);
    await ben.moveTo(8.04, 49.04, { source: 'manual', accuracyM: null });
    expect(cem.positions.get('p2')).toMatchObject({ source: 'manual', accuracyM: null });
  });

  test('vom versteckten Team nimmt der Server keine an, und in der Lobby von niemandem', async () => {
    const { anna, ben, cem } = await lobby();
    await ben.moveTo(8.03, 49.03);
    await anna.do({ type: 'startRound', team: 't2' });
    await cem.moveTo(8.01, 49.01);
    expect(anna.positions.size).toBe(0);
    expect(cem.positions.size).toBe(0);
    expect(server.db.prepare('SELECT * FROM positions').all()).toEqual([]);
  });

  test('das versteckte Team sieht sie nur, wenn das eingeschaltet ist', async () => {
    const { anna, ben, cem } = await lobby();
    const settings = { ...config.sizes.S, seekersVisible: false };
    await anna.do({ type: 'changeSettings', size: 'S', settings });
    await anna.do({ type: 'startRound', team: 't2' });
    await ben.moveTo(8.03, 49.03);
    expect(anna.positions.size).toBe(1);
    expect(cem.positions.size).toBe(0);
    expect(cem.received.some((text) => text.includes('8.03'))).toBe(false);
  });

  test('bleiben über Funkloch und Neustart erhalten, mit ihrem Alter', async () => {
    const { keys, ben } = await round();
    await ben.moveTo(8.03, 49.03);
    await ben.close();
    server = await server.restart(10 * MINUTE);
    const anna = await server.connect(keys.anna);
    expect(time.now() - anna.positions.get('p2')!.at).toBe(10 * MINUTE);
  });

  test('ältere verdrängen keine neueren, und eine vorgehende Uhr macht keine frischer', async () => {
    const { anna, ben } = await round();
    await ben.moveTo(8.03, 49.03, { at: time.now() + HOUR });
    expect(anna.positions.get('p2')!.at).toBe(time.now());
    await ben.moveTo(8.05, 49.05, { at: time.now() - MINUTE });
    expect(placeOf(anna, 'p2')).toEqual([8.03, 49.03]);
  });

  test('wer ins versteckte Team wechselt, verschwindet von der Karte', async () => {
    const { anna, ben, cem } = await round();
    await anna.moveTo(8.03, 49.03);
    await ben.moveTo(8.04, 49.04);
    await ben.do({ type: 'joinTeam', team: 't2' });
    expect(anna.positions.has('p2')).toBe(true);
    await cem.do({ type: 'answerRequest', player: 'p2', accept: true });
    expect([...anna.positions.keys()]).toEqual(['p1']);
    await ben.moveTo(8.01, 49.01);
    expect([...anna.positions.keys()]).toEqual(['p1']);
  });

  test('am Rundenende und spätestens nach 24 Stunden sind sie gelöscht', async () => {
    const { anna, ben } = await round();
    const stored = () => server.db.prepare('SELECT player FROM positions').pluck().all();
    await ben.moveTo(8.03, 49.03);
    expect(stored()).toEqual(['p2']);
    await anna.do({ type: 'abortRound' });
    expect(stored()).toEqual([]);

    await anna.do({ type: 'startRound', team: 't2' });
    await ben.moveTo(8.03, 49.03);
    for (const phone of [...server.phones]) await phone.close();
    time.advance(24 * HOUR - 1);
    expect(stored()).toEqual(['p2']);
    time.advance(1);
    expect(stored()).toEqual([]);
  });
});

describe('Persönlicher Link', () => {
  test('sagt nur, wem er gehört', async () => {
    const { keys, code } = await round();
    const answer = await server.fetch('/api/play/access', { key: keys.cem });
    expect(JSON.parse(answer.body)).toEqual({ name: 'Cem', code, region: 'Testdorf' });
    expect((await server.fetch('/api/play/access', { key: 'falsch' })).status).toBe(403);
    expect((await server.fetch('/api/play/access')).status).toBe(403);
  });
});

describe('Gebietsdaten', () => {
  test('bekommt nur, wer mitspielt, und nur das Gebiet dieses Spiels', async () => {
    const { keys, ben } = await lobby();
    const other = await server.addRegion();
    const { region, edits } = ben.view.map;
    const path = `/api/play/region/${region}`;
    const answer = await server.fetch(path, { key: keys.ben });
    expect((JSON.parse(answer.body) as Region).stations).toHaveLength(3);
    expect(answer.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect((await server.fetch(path)).status).toBe(403);
    expect((await server.fetch(path, { key: 'falsch' })).status).toBe(403);
    expect((await server.fetch(`/api/play/region/${other}`, { key: keys.ben })).status).toBe(404);
    const own = await server.fetch(`/api/play/edits/${edits}`, { key: keys.ben });
    expect(JSON.parse(own.body)).toMatchObject({ modes: ['tram', 'bus'] });
  });

  test('Änderungen in der Prüfansicht gelten ab der nächsten Runde', async () => {
    const region = await server.addRegion();
    const { keys, anna, cem } = await round({ region });
    const before = cem.view.map;
    const edits = JSON.parse(
      (await server.fetch(`/api/play/edits/${before.edits}`, { key: keys.cem })).body,
    ) as RegionEdits;
    await server.asHost(`/api/regions/${region}/edits`, {
      method: 'PUT',
      body: { ...edits, stationsOff: ['n1'] },
    });
    expect(await cem.choose('n1')).toBeNull();
    await anna.do({ type: 'abortRound' });
    await anna.do({ type: 'startRound', team: 't2' });
    const after = cem.view.map;
    expect(after.region).toBe(before.region);
    expect(after.edits).not.toBe(before.edits);
    expect(await cem.choose('n1')).toBe('Diese Haltestelle spielt nicht mit.');
    const load = (id: string) => server.fetch(`/api/play/edits/${id}`, { key: keys.cem });
    expect((await load(before.edits)).status).toBe(404);
    expect(JSON.parse((await load(after.edits)).body)).toMatchObject({ stationsOff: ['n1'] });
  });

  test('ein Gebiet lässt sich nicht löschen, solange ein Spiel es braucht', async () => {
    const region = await server.addRegion();
    const { code } = await server.createGame({ region });
    const remove = () => server.fetch(`/api/regions/${region}`, { method: 'DELETE', host: true });
    const refused = await remove();
    expect(refused.status).toBe(409);
    expect(refused.body).toContain(`Dieses Gebiet gehört zum Spiel ${code}.`);
    const { games: [{ id }] } = await server.asHost<GameList>('/api/games');
    await server.asHost(`/api/games/${id}`, { method: 'DELETE' });
    expect((await remove()).status).toBe(200);
  });
});
