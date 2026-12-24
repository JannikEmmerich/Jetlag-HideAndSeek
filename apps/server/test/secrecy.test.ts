import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, test } from 'vitest';
import type { LonLat } from '@app/spiel';
import {
  GameServer,
  ManualTime,
  MINUTE,
  repeatableRandom,
  type HttpAnswer,
  type Phone,
} from '../../../tests/helpers/game-server.ts';
import { cameraPhoto } from '../../../tests/helpers/photo.ts';

/**
 * Der Beweis zur Geheimhaltung: Zwei Partien laufen mit gleicher Uhr, gleichen Kennungen
 * und gleichen Aktionen der Suchenden. Nur das versteckte Team verhält sich anders. Alles,
 * was Suchende vom Server bekommen, muss Byte für Byte gleich sein.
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

/** Was das versteckte Team zu welcher Spielminute tut */
interface Hiding {
  minute2?: (cem: Phone, dora: Phone) => Promise<unknown>;
  minute10: (cem: Phone, dora: Phone) => Promise<unknown>;
  minute33?: (cem: Phone, dora: Phone) => Promise<unknown>;
  /** Die Antwort ist in beiden Partien dieselbe. Davor versucht das Team Verschiedenes. */
  beforeAnswer?: (cem: Phone, dora: Phone) => Promise<unknown>;
  /** Wo die Kamera das Foto aufgenommen haben will */
  photo: Buffer;
  /** Cems Handy verliert zwischen Minute 12 und 14 das Netz. */
  cemOffline?: boolean;
}

interface Transcript {
  /** WebSocket-Nachrichten je Person, die nicht versteckt ist */
  messages: Record<string, string[]>;
  http: HttpAnswer[];
  /** Zum Vergleich: was Dora aus dem versteckten Team bekam */
  dora: string;
}

async function play(hiding: Hiding): Promise<Transcript> {
  const directory = newDirectory();
  const time = new ManualTime();
  const random = repeatableRandom();
  let server = await GameServer.start(directory, time, random);
  const messages: Record<string, string[]> = {};
  const http: HttpAnswer[] = [];

  const { code, key: anna } = await server.createGame({ testMode: true });
  const keys = {
    anna,
    ben: await server.join(code, 'Ben', { id: 't1' }),
    cem: await server.join(code, 'Cem', { name: 'Blau' }),
    dora: await server.join(code, 'Dora', { id: 't2' }),
  };
  const watched = async (name: string, key: string) => {
    const phone = await server.connect(key);
    (messages[name] ??= []).push('verbunden');
    seekers.push({ name, phone });
    return phone;
  };
  const seekers: { name: string; phone: Phone }[] = [];
  const collect = () => {
    for (const { name, phone } of seekers.splice(0)) messages[name].push(...phone.received);
  };
  const openEverything = async (key: string, phone: Phone, photo = 'keines') => {
    const values: Record<string, string> = { code, key, photo, ...phone.view.map };
    for (const path of OPEN_PATHS) {
      const answer = await server.fetch(path.replace(/:(\w+)/, (_, name) => values[name]), { key });
      expect(answer.status, path).toBe(values[/:(\w+)/.exec(path)?.[1] ?? ''] === 'keines' ? 404 : 200);
      http.push(answer);
    }
  };

  let annaPhone = await watched('Anna', keys.anna);
  let benPhone = await watched('Ben', keys.ben);
  let cem = await server.connect(keys.cem);
  let dora = await server.connect(keys.dora);
  const doraMessages = [dora];

  await annaPhone.do({ type: 'startRound', team: 't2' }, { id: 'anna-start' });
  await annaPhone.moveTo(8.03, 49.03);
  await server.pass(2 * MINUTE);
  await server.quietly(async () => hiding.minute2?.(cem, dora));
  await openEverything(keys.ben, benPhone);

  await server.pass(8 * MINUTE);
  await server.quietly(() => hiding.minute10(cem, dora));
  const eva = await server.join(code, 'Eva', { id: 't2' });
  const evaPhone = await watched('Eva', eva);
  await openEverything(eva, evaPhone);
  await benPhone.do({ type: 'chooseStation', round: 1, station: 'n1' }, { id: 'ben-schummelt' });

  await server.pass(2 * MINUTE);
  if (hiding.cemOffline) await server.quietly(() => cem.close());
  await server.pass(2 * MINUTE);
  if (hiding.cemOffline) cem = await server.connect(keys.cem);
  await benPhone.do({ type: 'pause' }, { id: 'ben-pause' });
  await server.pass(MINUTE);
  await annaPhone.do({ type: 'resume' }, { id: 'anna-weiter' });

  // Der Server startet neu, danach verbinden sich alle wieder.
  collect();
  await server.stop();
  server = await GameServer.start(directory, time, random);
  annaPhone = await watched('Anna', keys.anna);
  benPhone = await watched('Ben', keys.ben);
  await watched('Eva', eva);
  cem = await server.connect(keys.cem);
  dora = await server.connect(keys.dora);
  doraMessages.push(dora);

  await server.pass(18 * MINUTE);
  await benPhone.moveTo(8.04, 49.04);
  await server.quietly(async () => hiding.minute33?.(cem, dora));

  // Zwei Fragen: eine nach der Entfernung und eine nach einem Foto
  const position: LonLat = [8.04, 49.04];
  const radar = { kind: 'radar', radiusM: 5000 } as const;
  await benPhone.do({ type: 'ask', round: 1, topic: radar, position }, { id: 'ben-radar' });
  await server.pass(2 * MINUTE);
  await server.quietly(async () => hiding.beforeAnswer?.(cem, dora));
  await cem.do({ type: 'answer', round: 1, question: 'q1', answer: { choice: 'yes' } });
  const tree = { kind: 'photo', text: 'Ein Baum' } as const;
  await annaPhone.do({ type: 'ask', round: 1, topic: tree, position }, { id: 'anna-foto' });
  await server.sendPhoto(keys.cem, hiding.photo, { question: 'q2' });
  const { answer } = annaPhone.questions[1];
  await openEverything(keys.anna, annaPhone, (answer as { photo: string }).photo);

  await annaPhone.do({ type: 'setSpeed', speed: 20 }, { id: 'anna-raffer' });
  await server.pass(3 * MINUTE);
  await annaPhone.do({ type: 'abortRound' }, { id: 'anna-ende' });
  await openEverything(keys.anna, annaPhone);
  collect();
  await server.stop();
  return { messages, http, dora: doraMessages.flatMap((p) => p.received).join('\n') };
}

test('Suchende bekommen Byte für Byte dasselbe, egal wo sich das Team versteckt und was es tut', async () => {
  const quiet = await play({
    minute10: (cem) => cem.choose('n1'),
    photo: await cameraPhoto([8.01, 49.01]),
  });
  const busy = await play({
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
      await cem.do({ type: 'correct', round: 1, question: 'q1', answer: { choice: 'no' } });
    },
    photo: await cameraPhoto([8.02, 49.02], 'Ein anderes Gerät'),
    cemOffline: true,
  });

  expect(busy.messages).toEqual(quiet.messages);
  expect(busy.http).toEqual(quiet.http);
  expect(JSON.stringify(busy.messages)).toBe(JSON.stringify(quiet.messages));

  // Gegenprobe: Die Suchenden haben etwas bekommen, und das versteckte Team sieht den Unterschied.
  expect(quiet.messages.Anna.length).toBeGreaterThan(20);
  expect(quiet.messages.Anna.join()).toContain('"phase":"seeking"');
  expect(quiet.messages.Anna.join()).toContain('"answer":{"choice":"yes"}');
  expect(quiet.http.filter((a) => a.headers['content-type'] === 'image/jpeg')).toHaveLength(1);
  expect(quiet.dora).toContain('Anger');
  expect(busy.dora).toContain('Bahnhof');
  // Die Haltestellen des Gebiets stehen nur in den Gebietsdaten, die alle laden.
  for (const name of ['Anger', 'Bahnhof', 'Friedhof']) {
    expect(JSON.stringify(quiet.messages)).not.toContain(name);
  }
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
