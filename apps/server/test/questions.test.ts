import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from 'vitest';
import {
  PHOTO_UPLOAD_MS,
  type Action,
  type GameList,
  type SeekerView,
  type Topic,
} from '@app/spiel';
import {
  GameServer,
  MINUTE,
  type ManualTime,
  type Phone,
} from '../../../tests/helpers/game-server.ts';
import { cameraPhoto, paintedOver } from '../../../tests/helpers/photo.ts';
import { cleanPhoto } from '../src/photos.ts';

let directory: string;
let server: GameServer;
let time: ManualTime;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'fragen-'));
  server = await GameServer.start(directory);
  time = server.time;
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

/** Anna sucht, Cem und Dora verstecken sich am Anger. Die Suche läuft. */
async function searching() {
  const { code, key: annaKey } = await server.createGame();
  const cemKey = await server.join(code, 'Cem', { name: 'Blau' });
  const doraKey = await server.join(code, 'Dora', { id: 't2' });
  const anna = await server.connect(annaKey);
  const cem = await server.connect(cemKey);
  const dora = await server.connect(doraKey);
  await anna.do({ type: 'startRound', team: 't2' });
  await cem.choose('n1');
  await server.pass(30 * MINUTE);
  return { code, keys: { anna: annaKey, cem: cemKey, dora: doraKey }, anna, cem, dora };
}

const RADAR: Topic = { kind: 'radar', radiusM: 5000 };
const TREE: Topic = { kind: 'photo', text: 'Der höchste Baum' };
const HERE: [number, number] = [8.03, 49.03];

const ask = (phone: Phone, topic: Topic) =>
  phone.do({ type: 'ask', round: 1, topic, position: HERE });
const stored = (table: string) =>
  (server.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('Fragen über den Server', () => {
  test('kommen auf allen Handys an und überstehen einen Neustart', async () => {
    const { keys, anna, cem } = await searching();
    expect(await ask(anna, RADAR)).toBeNull();
    expect(cem.questions).toEqual(anna.questions);
    expect(cem.questions).toMatchObject([{ id: 'q1', status: 'open', topic: RADAR, at: HERE }]);

    server = await server.restart(MINUTE);
    const later = await server.connect(keys.cem);
    expect(later.questions).toEqual(cem.questions);
    const answer: Action = { type: 'answer', round: 1, question: 'q1', answer: { choice: 'yes' } };
    expect(await later.do(answer)).toBeNull();
    const annaLater = await server.connect(keys.anna);
    expect(annaLater.questions).toMatchObject([{ status: 'answered', answer: { choice: 'yes' } }]);
  });

  test('läuft die Antwortzeit ab, während der Server aus ist, stimmt der Zeitpunkt trotzdem', async () => {
    const { keys, anna } = await searching();
    await ask(anna, RADAR);
    server = await server.restart(45 * MINUTE);
    const { view } = await server.connect(keys.anna);
    const counted = [{ from: 30 * MINUTE, to: 35 * MINUTE }];
    expect(view).toMatchObject({ round: { counted, questions: [{ late: true }] } });
  });

  test('die Meldung bei abgelaufener Zeit kommt von selbst', async () => {
    const { anna, cem } = await searching();
    await ask(anna, RADAR);
    await server.pass(5 * MINUTE);
    for (const phone of [anna, cem]) expect(phone.questions[0].late).toBe(true);
  });

  test('lassen sich auch für ein ganzes Bundesland auf einmal ausschließen', async () => {
    const { anna } = await searching();
    const stations = ['n1', 'n3', ...Array.from({ length: 4998 }, (_, i) => `n${10 ** 10 + i}`)];
    const action: Action = { type: 'markStations', round: 1, stations, excluded: true };
    expect(await anna.do(action)).toBeNull();
    expect(anna.view).toMatchObject({ round: { crossedOut: ['n1', 'n3'] } });
  });
});

describe('Fotos', () => {
  test('kommen ohne Standort, Gerät und Vorschaubild an, richtig herum und verkleinert', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    const original = await cameraPhoto([8.01, 49.01]);
    const before = await sharp(original).metadata();
    expect(before.exif).toBeDefined();
    expect(original.includes('Knipse')).toBe(true);

    const sent = await server.sendPhoto(keys.cem, original);
    expect(JSON.parse(sent.body)).toEqual({ error: null });
    const [{ answer }] = anna.questions;
    if (!answer || !('photo' in answer)) throw new Error('Das Foto fehlt.');
    const got = await server.fetch(`/api/play/photos/${answer.photo}`, { key: keys.anna });
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/jpeg');

    const file = Buffer.from(got.body, 'base64');
    const after = await sharp(file).metadata();
    expect(after).toMatchObject({ format: 'jpeg', width: 800, height: 1600 });
    for (const field of ['exif', 'icc', 'iptc', 'xmp', 'orientation', 'comments'] as const) {
      expect(after[field], field).toBeUndefined();
    }
    for (const text of ['Exif', 'Knipse', 'GPS', 'http']) expect(file.includes(text)).toBe(false);
    const [red, , blue] = await sharp(file).extract({ left: 400, top: 100, width: 1, height: 1 }).raw().toBuffer();
    expect(red).toBeGreaterThan(150);
    expect(blue).toBeLessThan(50);
  });

  test('sehen nur die beiden Seiten dieses Spiels, und nur als Antwort', async () => {
    const { code, keys, anna } = await searching();
    await ask(anna, TREE);
    await server.sendPhoto(keys.dora, await cameraPhoto(HERE));
    const { photo } = anna.questions[0].answer as { photo: string };
    const waiting = await server.join(code, 'Eva', { id: 't2' });
    const { keys: others } = await searching();
    const status = async (key?: string, id = photo) =>
      (await server.fetch(`/api/play/photos/${id}`, { key })).status;
    expect(await status(keys.anna)).toBe(200);
    expect(await status(keys.cem)).toBe(200);
    expect(await status(waiting)).toBe(404);
    // Auch nicht, wer in einem anderen Spiel gerade sucht oder versteckt ist
    expect(await status(others.anna)).toBe(404);
    expect(await status(others.cem)).toBe(404);
    expect(await status()).toBe(403);
    expect(await status(keys.anna, 'x')).toBe(404);
  });

  test('schickt nur das versteckte Team, und nur zu einer Frage danach', async () => {
    const { keys, anna } = await searching();
    const file = await cameraPhoto(HERE);
    const errorOf = async (key: string) =>
      (JSON.parse((await server.sendPhoto(key, file)).body) as { error: string }).error;
    expect(await errorOf(keys.cem)).toBe('Diese Frage gibt es nicht.');
    await ask(anna, RADAR);
    expect(await errorOf(keys.anna)).toBe('Antworten kann nur das versteckte Team.');
    expect(await errorOf(keys.cem)).toBe('Diese Antwort passt nicht zur Frage.');
    expect((await server.sendPhoto('falsch', file)).status).toBe(403);
    expect(stored('photos')).toBe(0);
  });

  test('kommt eines nach einem Funkloch doppelt an, zählt es einmal', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    const file = await cameraPhoto(HERE);
    const id = 'aus-dem-funkloch';
    for (let i = 0; i < 2; i++) {
      expect((await server.sendPhoto(keys.cem, file, { id })).body).toBe('{"error":null}');
    }
    expect(stored('photos')).toBe(1);
    expect(anna.questions[0].corrections).toEqual([]);
  });

  test('ein ersetztes ist gelöscht, und am Rundenende alle', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    await server.sendPhoto(keys.cem, await cameraPhoto(HERE));
    const { photo: first } = anna.questions[0].answer as { photo: string };
    await server.sendPhoto(keys.cem, await cameraPhoto(HERE), { type: 'correct' });
    const { photo: second } = anna.questions[0].answer as { photo: string };
    expect(second).not.toBe(first);
    expect(stored('photos')).toBe(1);
    const status = async (id: string) =>
      (await server.fetch(`/api/play/photos/${id}`, { key: keys.anna })).status;
    expect([await status(first), await status(second)]).toEqual([404, 200]);
    await anna.do({ type: 'abortRound' });
    expect(stored('photos')).toBe(0);
  });

  test('ein Fluch mit Foto kommt bei beiden Seiten an, bis zum Ende der Runde', async () => {
    const { code, keys, anna, cem } = await searching();
    const curse = { type: 'sendCurse', text: 'Baut das hier nach', minutes: 15 };
    const file = await cameraPhoto(HERE);
    expect((await server.sendPhoto(keys.anna, file, curse)).body).toContain('nur das versteckte Team');
    expect(stored('photos')).toBe(0);
    expect((await server.sendPhoto(keys.cem, file, curse)).body).toBe('{"error":null}');
    const { photo, ...rest } = (anna.view as SeekerView).round.curses[0];
    expect(rest).toEqual({
      id: 'c1',
      text: 'Baut das hier nach',
      by: 'p2',
      sentAt: time.now(),
      endsAt: 45 * MINUTE,
      doneBy: null,
    });
    expect(cem.view).toMatchObject({ round: { curses: [{ id: 'c1', photo }] } });

    const eva = await server.join(code, 'Eva', { id: 't2' });
    const load = async (key: string) => server.fetch(`/api/play/photos/${photo}`, { key });
    const [own, theirs, waiting] = await Promise.all([keys.cem, keys.anna, eva].map(load));
    expect(own.headers['content-type']).toBe('image/jpeg');
    expect(theirs).toEqual(own);
    expect(waiting.status).toBe(404);
    await anna.do({ type: 'abortRound' });
    expect((await load(keys.anna)).status).toBe(404);
    expect(stored('photos')).toBe(0);
  });

  test('löscht der Host das Spiel, ist auch von Fragen und Fotos nichts mehr da', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    await server.sendPhoto(keys.cem, await cameraPhoto(HERE));
    const tables = ['photos', 'game_events', 'game_actions', 'game_keys'];
    for (const table of tables) expect(stored(table)).toBeGreaterThan(0);
    const { games: [{ id }] } = await server.asHost<GameList>('/api/games');
    await server.asHost(`/api/games/${id}`, { method: 'DELETE' });
    for (const table of tables) expect(stored(table)).toBe(0);
  });

  test('was kein Foto ist oder den Server überlasten würde, nimmt er nicht an', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
    const png = await sharp({ create: { width: 9, height: 9, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    // Winzig als Datei, aber geöffnet belegt es viel Speicher oder kostet viel Zeit.
    const huge = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    for (const file of [Buffer.from('kein Bild'), svg, png, huge, await paintedOver(1000)]) {
      const answer = await server.sendPhoto(keys.cem, file);
      expect(answer.status).toBe(400);
      expect(answer.body).toContain('Dieses Foto lässt sich nicht öffnen.');
    }
    const heavy = await server.sendPhoto(keys.cem, Buffer.alloc(6 * 1024 * 1024));
    expect(heavy.status).toBe(413);
    expect(anna.questions[0].status).toBe('open');
  });

  test('auch ein Bild, das in vielen Schritten schärfer wird, ist erlaubt', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    expect((await server.sendPhoto(keys.cem, await paintedOver(20))).body).toBe('{"error":null}');
  });

  test('der Server öffnet immer nur eines, das nächste wartet', async () => {
    const file = await cameraPhoto(HERE);
    let most = 0;
    const count = () => {
      // Ein Bild kann gerade von einem zum anderen wechseln. Die Summe zählte es dann doppelt.
      const { queue, process } = sharp.counters();
      most = Math.max(most, queue, process);
    };
    sharp.queue.on('change', count);
    onTestFinished(() => void sharp.queue.off('change', count));
    const photos = Array.from({ length: 5 }, () => cleanPhoto(file));
    const broken = cleanPhoto(Buffer.from('kein Bild'));
    await expect(broken).rejects.toThrow('lässt sich nicht öffnen');
    await Promise.all([...photos, cleanPhoto(file)]);
    expect(most).toBe(1);
  });

  test('wer Fotos anfängt und nicht zu Ende schickt, hält nur sich selbst auf, und das nicht lange', async () => {
    const { keys, anna } = await searching();
    await ask(anna, TREE);
    const file = await cameraPhoto(HERE);
    const stuck = Array.from({ length: 3 }, () =>
      request(`${server.url}/api/play/photos?id=a`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${keys.cem}`,
          'content-type': 'application/octet-stream',
          'content-length': file.length,
          expect: '100-continue',
        },
      }),
    );
    for (const upload of stuck) upload.on('error', () => {}).flushHeaders();
    await Promise.all(stuck.map((upload) => once(upload, 'continue')));
    // Mit 503 versucht es das Handy von selbst noch einmal.
    expect((await server.sendPhoto(keys.cem, file)).status).toBe(503);
    expect((await server.sendPhoto(keys.dora, file)).body).toBe('{"error":null}');

    // Reißt die Verbindung im Funkloch, erfährt der Server davon nichts. Das Handy gibt nach
    // dieser Zeit auf und fängt neu an. Dann darf ihm der alte Versuch nicht im Weg stehen.
    await server.pass(PHOTO_UPLOAD_MS);
    await expect
      .poll(async () => (await server.sendPhoto(keys.cem, file, { type: 'correct' })).status)
      .toBe(200);
  });
});
