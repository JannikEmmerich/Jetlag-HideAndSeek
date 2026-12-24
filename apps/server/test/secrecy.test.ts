import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, test } from 'vitest';
import type { LonLat } from '@app/spiel';
import {
  GameServer,
  MINUTE,
  type HttpAnswer,
  type Phone,
} from '../../../tests/helpers/game-server.ts';
import { cameraPhoto } from '../../../tests/helpers/photo.ts';
import type { Delivered, PushDevice } from '../../../tests/helpers/push.ts';

/**
 * Der Beweis zur Geheimhaltung: Zwei Partien laufen mit gleicher Uhr, gleichen Kennungen
 * und gleichen Aktionen der Suchenden. Nur das versteckte Team verhält sich anders. Alles,
 * was Suchende bis zum Rundenende vom Server bekommen, muss Byte für Byte gleich sein, über
 * die offene Verbindung, beim Abrufen und als Push-Nachricht.
 */

/** Alle Adressen, die auch ohne Host-Rechte etwas herausgeben */
const OPEN_PATHS = [
  '/api/info',
  '/api/join/:code',
  '/api/play/access',
  '/api/play/region/:region',
  '/api/play/edits/:edits',
  '/api/play/photos/:photo',
  '/api/manifest',
  '/api/manifest/:key',
];

const directories: string[] = [];
function newDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'geheim-'));
  directories.push(directory);
  return directory;
}
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
});

/** Was Personen bekommen haben, die nicht versteckt sind */
interface Transcript {
  /** WebSocket-Nachrichten je Person im Wortlaut */
  messages: Record<string, string[]>;
  http: HttpAnswer[];
  push: Delivered[];
}

/** Eine Partie: Anna und Ben suchen, Cem und Dora verstecken sich, Eva wartet auf ein Team. */
class Recording {
  readonly seen: Transcript = { messages: {}, http: [], push: [] };
  /** Zum Vergleich: alles, was Dora aus dem versteckten Team bekam */
  dora = '';
  keys = { anna: '', ben: '', cem: '', dora: '' };
  phones!: { anna: Phone; ben: Phone; cem: Phone; dora: Phone };
  doraDevice!: PushDevice;
  code = '';
  server: GameServer;
  private readonly watched: { name: string; phone: Phone }[] = [];
  private readonly hidden = new Set<string>();

  private constructor(server: GameServer) {
    this.server = server;
  }

  static async start(): Promise<Recording> {
    const recording = new Recording(await GameServer.start(newDirectory()));
    const { server } = recording;
    const { code, key } = await server.createGame({ testMode: true });
    recording.code = code;
    recording.keys = {
      anna: key,
      ben: await server.join(code, 'Ben', { id: 't1' }),
      cem: await server.join(code, 'Cem', { name: 'Blau' }),
      dora: await server.join(code, 'Dora', { id: 't2' }),
    };
    const { anna, ben, cem, dora } = recording.keys;
    for (const key of [anna, ben]) await server.subscribe(key);
    recording.doraDevice = await server.subscribe(dora);
    recording.hidden.add((await server.subscribe(cem)).target.endpoint);
    recording.hidden.add(recording.doraDevice.target.endpoint);
    await recording.connect();
    await recording.phones.anna.do({ type: 'startRound', team: 't2' }, { id: 'anna-start' });
    return recording;
  }

  async watch(name: string, key: string): Promise<Phone> {
    const phone = await this.server.connect(key);
    (this.seen.messages[name] ??= []).push('verbunden');
    this.watched.push({ name, phone });
    return phone;
  }

  private async connect(): Promise<void> {
    const { anna, ben, cem, dora } = this.keys;
    this.phones = {
      anna: await this.watch('Anna', anna),
      ben: await this.watch('Ben', ben),
      cem: await this.server.connect(cem),
      dora: await this.server.connect(dora),
    };
  }

  /** Der Server startet neu, danach verbinden sich alle wieder. */
  async restart(): Promise<void> {
    this.collect();
    this.server = await this.server.restart();
    await this.connect();
  }

  /** Was das versteckte Team tut, ohne dass es jemand merken darf */
  async secretly(act?: (cem: Phone, dora: Phone) => Promise<unknown>): Promise<void> {
    const { cem, dora } = this.phones;
    await this.server.quietly(async () => act?.(cem, dora));
  }

  /** Lässt eine Person alles öffnen, was der Server ohne Host-Rechte anbietet. */
  async openEverything(who: 'anna' | 'ben' | { key: string; phone: Phone }, photo = 'keines') {
    const { key, phone } =
      typeof who === 'string' ? { key: this.keys[who], phone: this.phones[who] } : who;
    const values: Record<string, string> = { code: this.code, key, photo, ...phone.view.map };
    for (const path of OPEN_PATHS) {
      const url = path.replace(/:(\w+)/, (_, name) => values[name]);
      const answer = await this.server.fetch(url, { key });
      expect(answer.status, path).toBe(url.endsWith('/keines') ? 404 : 200);
      this.seen.http.push(answer);
    }
  }

  /** Suchende laufen zu einer Stelle und bleiben dort eine Weile. */
  async walk(place: LonLat, ms: number): Promise<void> {
    const { anna, ben } = this.phones;
    for (let left = ms; left > 0; left -= 10_000) {
      await anna.moveTo(...place);
      await ben.moveTo(...place);
      await this.server.pass(10_000);
    }
  }

  /** Bis hierher muss alles gleich sein. */
  collect(): void {
    for (const { name, phone } of this.watched.splice(0)) {
      this.seen.messages[name].push(...phone.received);
    }
    this.dora += this.phones.dora.received.join('\n');
    // Der Ausweis des Servers enthält eine Unterschrift, die jedes Mal anders ausfällt.
    this.seen.push = this.server.push.delivered
      .filter(({ url }) => !this.hidden.has(url))
      .map(({ headers: { Authorization: _, ...headers }, ...rest }) => ({ ...rest, headers }));
  }

  /** Bestätigt „Gefunden“ und liefert, was Anna danach zu sehen bekommt. */
  async reveal(): Promise<string> {
    const { anna, cem } = this.phones;
    const before = anna.received.length;
    await cem.do({ type: 'answerClaim', round: 1, accept: true });
    await this.server.stop();
    return anna.received.slice(before).join('\n');
  }
}

/** Was das versteckte Team zu welcher Spielminute tut */
interface Hiding {
  minute2?: (cem: Phone, dora: Phone) => Promise<unknown>;
  minute10: (cem: Phone, dora: Phone) => Promise<unknown>;
  minute33?: (cem: Phone, dora: Phone) => Promise<unknown>;
  /** Die Antwort ist in beiden Partien dieselbe. Davor versucht das Team Verschiedenes. */
  beforeAnswer?: (cem: Phone, dora: Phone) => Promise<unknown>;
  beforeEndgame?: (cem: Phone, dora: Phone) => Promise<unknown>;
  /** Wo die Kamera die Fotos aufgenommen haben will */
  photo: Buffer;
  /** Cems Handy verliert zwischen Minute 12 und 14 das Netz. */
  cemOffline?: boolean;
}

const position: LonLat = [8.04, 49.04];

/** Eine ganze Runde mit Versteckzeit, Fragen, Fluch, Endphase und „Gefunden“ */
async function playRound(hiding: Hiding) {
  const game = await Recording.start();
  const { keys, code } = game;
  await game.phones.anna.moveTo(8.03, 49.03);
  await game.server.pass(2 * MINUTE);
  await game.secretly(hiding.minute2);
  await game.openEverything('ben');

  await game.server.pass(8 * MINUTE);
  await game.secretly(hiding.minute10);
  const eva = await game.server.join(code, 'Eva', { id: 't2' });
  await game.openEverything({ key: eva, phone: await game.watch('Eva', eva) });
  const cheating = { type: 'chooseStation', round: 1, station: 'n1' } as const;
  await game.phones.ben.do(cheating, { id: 'ben-schummelt' });

  await game.server.pass(2 * MINUTE);
  if (hiding.cemOffline) await game.server.quietly(() => game.phones.cem.close());
  await game.server.pass(2 * MINUTE);
  if (hiding.cemOffline) game.phones.cem = await game.server.connect(keys.cem);
  await game.phones.ben.do({ type: 'pause' }, { id: 'ben-pause' });
  await game.server.pass(MINUTE);
  await game.phones.anna.do({ type: 'resume' }, { id: 'anna-weiter' });
  await game.restart();
  await game.watch('Eva', eva);

  const { anna, ben, cem } = game.phones;
  await game.server.pass(18 * MINUTE);
  await ben.moveTo(8.04, 49.04);
  await game.secretly(hiding.minute33);

  // Zwei Fragen: eine nach der Entfernung und eine nach einem Foto
  const radar = { kind: 'radar', radiusM: 5000 } as const;
  await ben.do({ type: 'ask', round: 1, topic: radar, position }, { id: 'ben-radar' });
  await game.server.pass(2 * MINUTE);
  await game.secretly(hiding.beforeAnswer);
  await cem.do({ type: 'answer', round: 1, question: 'q1', answer: { choice: 'yes' } });
  const tree = { kind: 'photo', text: 'Ein Baum' } as const;
  await anna.do({ type: 'ask', round: 1, topic: tree, position }, { id: 'anna-foto' });
  await game.server.sendPhoto(keys.cem, hiding.photo, { question: 'q2' });
  const { photo } = anna.questions[1].answer as { photo: string };
  await game.openEverything('anna', photo);

  // Die Suchenden stehen am Anger. Nur wer sich dort versteckt, bekommt den Hinweis.
  const curse = { type: 'sendCurse', text: 'Nur noch rückwärts gehen', minutes: 5 };
  await game.server.sendPhoto(keys.cem, hiding.photo, curse);
  await game.walk([8.011, 49.011], 2 * MINUTE);
  await game.secretly(hiding.beforeEndgame);
  await cem.do({ type: 'startEndgame', round: 1 });
  await ben.do({ type: 'ask', round: 1, topic: radar, position }, { id: 'ben-nochmal' });
  await game.secretly(hiding.beforeAnswer);
  await cem.do({ type: 'answer', round: 1, question: 'q3', answer: { choice: 'no' } });
  await anna.do({ type: 'claimFound', round: 1 }, { id: 'anna-gefunden' });
  await cem.do({ type: 'answerClaim', round: 1, accept: false });

  await anna.do({ type: 'setSpeed', speed: 20 }, { id: 'anna-raffer' });
  await game.server.pass(3 * MINUTE);
  await ben.do({ type: 'claimFound', round: 1 }, { id: 'ben-gefunden' });
  await game.openEverything('ben');
  game.collect();
  return { game, revealed: await game.reveal() };
}

/** Eine Runde, in der das Team vom Anger wegzieht. `move` sucht die neue Haltestelle aus. */
async function playMove(move: (cem: Phone, dora: Phone) => Promise<unknown>) {
  const game = await Recording.start();
  const { anna, cem } = game.phones;
  await cem.choose('n1');
  await game.server.pass(35 * MINUTE);
  const radar = { kind: 'radar', radiusM: 5000 } as const;
  await anna.do({ type: 'ask', round: 1, topic: radar, position }, { id: 'anna-radar' });
  await cem.do({ type: 'answer', round: 1, question: 'q1', answer: { choice: 'yes' } });
  await cem.do({ type: 'startMove', round: 1 });
  await game.server.pass(2 * MINUTE);
  await game.secretly(move);
  await game.openEverything('ben');
  await game.server.pass(10 * MINUTE);
  // Die Mitte des Bahnhofs liegt zwischen seinen beiden Halten.
  await game.walk([8.031, 49.031], 2 * MINUTE);
  await cem.do({ type: 'startEndgame', round: 1 });
  await anna.do({ type: 'claimFound', round: 1 }, { id: 'anna-gefunden' });
  await game.openEverything('anna');
  game.collect();
  return { game, revealed: await game.reveal() };
}

const HINT = 'Endphase möglich';

describe('Suchende bekommen Byte für Byte dasselbe, egal wo sich das Team versteckt und was es tut', () => {
  test('eine ganze Runde lang, mit Fragen, Fluch, Endphase und „Gefunden“', async () => {
    const quiet = await playRound({
      minute10: (cem) => cem.choose('n1'),
      photo: await cameraPhoto([8.01, 49.01]),
    });
    const busy = await playRound({
      minute2: (_cem, dora) => dora.choose('n3'),
      async minute10(cem, dora) {
        await cem.choose('n1');
        await dora.choose('n2');
        await dora.do({ type: 'renameTeam', team: 't2', name: 'Rot' });
        await cem.moveTo(8.02, 49.02);
      },
      async minute33(cem) {
        await cem.choose('n1');
        await cem.moveTo(8.021, 49.021);
        cem.send({ t: 'ping', sent: 1 });
      },
      async beforeAnswer(cem, dora) {
        await dora.do({ type: 'answer', round: 1, question: 'q1', answer: { text: 'vielleicht' } });
        await cem.do({ type: 'correct', round: 1, question: 'q9', answer: { choice: 'no' } });
      },
      async beforeEndgame(cem, dora) {
        await cem.do({ type: 'cancelEndgame', round: 1 });
        await dora.do({ type: 'sendCurse', round: 1, text: ' ', minutes: null });
        await dora.do({ type: 'answerClaim', round: 1, accept: false });
        await cem.choose('n3');
      },
      photo: await cameraPhoto([8.02, 49.02], 'Ein anderes Gerät'),
      cemOffline: true,
    });

    const { seen } = quiet.game;
    expect(busy.game.seen).toEqual(seen);
    expect(JSON.stringify(busy.game.seen)).toBe(JSON.stringify(seen));

    // Gegenprobe: Die Suchenden haben etwas bekommen, und das versteckte Team sieht den Unterschied.
    expect(seen.messages.Anna.length).toBeGreaterThan(40);
    const annas = seen.messages.Anna.join();
    for (const text of ['"phase":"endgame"', '"answer":{"choice":"yes"}', '"curses":[{"id":"c1"']) {
      expect(annas).toContain(text);
    }
    expect(seen.http.filter((a) => a.headers['content-type'] === 'image/jpeg')).toHaveLength(1);
    const titles = new Set(seen.push.map(({ message }) => message.title));
    for (const title of ['Neue Antwort', 'Neuer Fluch', 'Die Endphase läuft', 'Gefunden?']) {
      expect(titles).toContain(title);
    }
    expect(quiet.game.dora).toContain('Anger');
    expect(busy.game.dora).toContain('Bahnhof');
    expect(quiet.game.doraDevice.titles).toContain(HINT);
    expect(busy.game.doraDevice.titles).not.toContain(HINT);

    // Die Haltestellen des Gebiets stehen nur in den Gebietsdaten, die alle laden.
    for (const name of ['Anger', 'Bahnhof', 'Friedhof']) {
      expect(JSON.stringify([seen.messages, seen.push])).not.toContain(name);
    }
    // Erst wenn „Gefunden“ bestätigt ist, wird aufgelöst.
    expect(quiet.revealed).toContain('"station":"Anger"');
    expect(busy.revealed).toContain('"station":"Bahnhof"');
  });

  test('beim Umzug, von dem sie nur die alte Haltestelle erfahren', async () => {
    const quick = await playMove((cem) => cem.choose('n2'));
    const undecided = await playMove(async (cem, dora) => {
      await cem.choose('n1');
      await dora.choose('n2');
      await cem.choose('n3');
      await cem.moveTo(8.05, 49.05);
    });

    const { seen } = quick.game;
    expect(undecided.game.seen).toEqual(seen);
    expect(JSON.stringify(undecided.game.seen)).toBe(JSON.stringify(seen));
    const everything = JSON.stringify([seen.messages, seen.push]);
    expect(everything).toContain('"phase\\":\\"moving');
    expect(everything).toContain('Das versteckte Team zieht um');
    expect(everything).toContain('Anger');
    expect(everything).not.toMatch(/Bahnhof|Friedhof/);
    expect(quick.game.doraDevice.titles).toContain(HINT);
    expect(undecided.game.doraDevice.titles).not.toContain(HINT);
    expect(quick.revealed).toContain('"station":"Bahnhof"');
    expect(undecided.revealed).toContain('"station":"Friedhof"');
  });
});

test('jede Adresse des Servers kommt in diesem Vergleich vor oder verlangt Host-Rechte', async () => {
  const server = await GameServer.start(newDirectory());
  const { key } = await server.createGame();
  const open: string[] = [];
  for (const path of readablePaths(server.app)) {
    if ((await server.fetch(path, { key })).status !== 401) open.push(path);
  }
  await server.stop();
  expect(open.sort()).toEqual([...OPEN_PATHS].sort());
});

/** Alle Adressen, die der Server zum Lesen anbietet */
function readablePaths(app: FastifyInstance): string[] {
  const parents: string[] = [];
  const paths: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const found = /^(\W*)[├└]── (\S+) \((.+)\)$/.exec(line);
    if (!found) continue;
    const [, indent, part, methods] = found;
    const depth = indent.length / 4;
    parents[depth] = (parents[depth - 1] ?? '') + part;
    if (methods.split(', ').includes('GET')) paths.push(parents[depth]);
  }
  return paths;
}
