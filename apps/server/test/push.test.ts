import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { AppInfo, LonLat } from '@app/spiel';
import { openDb } from '../src/db.ts';
import { isPushService, post, PushSender } from '../src/push.ts';
import {
  GameServer,
  HOUR,
  ManualTime,
  MINUTE,
  repeatableRandom,
} from '../../../tests/helpers/game-server.ts';
import { PushDevice } from '../../../tests/helpers/push.ts';

let directory: string;
let server: GameServer;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'push-'));
  server = await GameServer.start(directory);
});
afterEach(async () => {
  await server.stop();
  rmSync(directory, { recursive: true });
});

/** Anna und Ben suchen, Cem und Dora verstecken sich. Alle vier haben Push eingeschaltet. */
async function round() {
  const { code, key } = await server.createGame();
  const keys = {
    anna: key,
    ben: await server.join(code, 'Ben', { id: 't1' }),
    cem: await server.join(code, 'Cem', { name: 'Blau' }),
    dora: await server.join(code, 'Dora', { id: 't2' }),
  };
  const devices = {
    anna: await server.subscribe(keys.anna),
    ben: await server.subscribe(keys.ben),
    cem: await server.subscribe(keys.cem),
    dora: await server.subscribe(keys.dora),
  };
  const anna = await server.connect(keys.anna);
  const cem = await server.connect(keys.cem);
  await anna.do({ type: 'startRound', team: 't2' });
  return { keys, devices, anna, cem };
}

const stored = () => server.db.prepare('SELECT endpoint FROM push_targets').pluck().all();
const position: LonLat = [8.03, 49.03];
const question = {
  type: 'ask',
  round: 1,
  topic: { kind: 'free', text: 'Siehst du Wasser?', draw: 1, keep: 1 },
  position,
} as const;

describe('Wer eine Push-Nachricht bekommt', () => {
  test('Frage, Antwort und Fluch gehen an die Gegenseite, ohne ihren Inhalt', async () => {
    const { devices, anna, cem } = await round();
    await cem.choose('n1');
    await server.pass(30 * MINUTE);
    const { anna: annas, ben: bens, cem: cems, dora: doras } = devices;
    // Anna hat die Runde gestartet und weiß das schon.
    expect(annas.titles).toEqual(['Die Versteckzeit ist um']);
    for (const device of [bens, cems, doras]) {
      expect(device.titles).toEqual(['Die Runde beginnt', 'Die Versteckzeit ist um']);
      device.messages.length = 0;
    }
    annas.messages.length = 0;

    await anna.do(question);
    expect(cems.messages).toEqual([
      { title: 'Neue Frage', body: 'Die Antwortzeit läuft.', tag: 'frage' },
    ]);
    expect(doras.titles).toEqual(['Neue Frage']);
    const answer = { text: 'Ja, einen Brunnen' };
    await cem.do({ type: 'answer', round: 1, question: 'q1', answer });
    await cem.do({ type: 'sendCurse', round: 1, text: 'Nur noch rückwärts gehen', minutes: 10 });
    for (const device of [annas, bens]) expect(device.titles).toEqual(['Neue Antwort', 'Neuer Fluch']);
    expect(cems.messages).toHaveLength(1);
    expect(JSON.stringify(server.push.delivered)).not.toMatch(/Wasser|Brunnen|rückwärts|Anger/);
  });

  test('wer das Spiel verlässt, bekommt nichts mehr', async () => {
    const { devices, anna } = await round();
    await anna.do({ type: 'removePlayer', player: 'p2' });
    expect(stored()).toHaveLength(3);
    await anna.do({ type: 'pause' });
    expect(devices.cem.titles).toContain('Pause');
    expect(devices.ben.titles).not.toContain('Pause');
  });

  test('nach einem Ausfall kommen nur Nachrichten, die noch neu sind', async () => {
    const { devices } = await round();
    server = await server.restart(35 * MINUTE);
    expect(devices.anna.titles).toEqual(['Die Versteckzeit ist um']);

    const { anna, devices: others } = await round();
    server = await server.restart(HOUR);
    expect(others.ben.titles).toEqual(['Die Runde beginnt']);
    expect(anna.view.role).toBe('seeker');
  });
});

describe('Anmelden', () => {
  test('jede Person bis zu fünf Geräte, jedes gehört zu einem Spiel', async () => {
    const { keys, devices, anna } = await round();
    await server.subscribe(keys.ben, devices.ben);
    expect(stored()).toHaveLength(4);
    const more = [];
    for (let i = 0; i < 5; i++) more.push(await server.subscribe(keys.ben));
    expect(stored()).toHaveLength(8);
    expect(stored()).not.toContain(devices.ben.target.endpoint);
    await anna.do({ type: 'pause' });
    for (const device of more) expect(device.titles).toEqual(['Pause']);

    const { key: elsewhere } = await server.createGame();
    await server.subscribe(elsewhere, more[0]);
    expect(stored()).toHaveLength(8);
    await anna.do({ type: 'resume' });
    expect(more[0].titles).toEqual(['Pause']);
    expect(more[1].titles).toEqual(['Pause', 'Weiter geht’s']);
  });

  test('nur bei bekannten Push-Diensten', async () => {
    const { keys } = await round();
    const attempt = (endpoint: string) => {
      const { target } = new PushDevice(endpoint);
      return server.fetch('/api/play/push', { key: keys.ben, body: target });
    };
    for (const endpoint of [
      'https://boese.example/send',
      'https://fcm.googleapis.com.boese.example/send',
      'https://127.0.0.1/send',
      'https://fcm.googleapis.com:8443/send',
      'http://fcm.googleapis.com/send',
      'https://push.apple.com/send',
      'kein Link',
    ]) {
      expect((await attempt(endpoint)).status, endpoint).toBe(400);
    }
    expect(stored()).toHaveLength(4);
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc:APA91b',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://web.push.apple.com/QGu',
      'https://wns2-par02p.notify.windows.com/w/?token=BQ',
    ]) {
      expect(isPushService(endpoint), endpoint).toBe(true);
    }
  });

  test('nur mit Zugang zum Spiel, und abmelden nur das eigene Gerät', async () => {
    const { keys, devices } = await round();
    const { endpoint } = devices.ben.target;
    const cancel = (key: string) =>
      server.fetch('/api/play/push', { method: 'DELETE', key, body: { endpoint } });
    expect((await server.fetch('/api/play/push', { body: devices.ben.target })).status).toBe(403);
    expect((await cancel(keys.cem)).status).toBe(200);
    expect(stored()).toContain(endpoint);
    expect((await cancel(keys.ben)).status).toBe(200);
    expect(stored()).not.toContain(endpoint);
  });

  test('der Schlüssel des Servers bleibt nach einem Neustart derselbe', async () => {
    const keyOf = async () =>
      (JSON.parse((await server.fetch('/api/info')).body) as AppInfo).pushKey;
    const before = await keyOf();
    expect(Buffer.from(before, 'base64url')).toHaveLength(65);
    server = await server.restart();
    expect(await keyOf()).toBe(before);
  });
});

describe('Zustellen', () => {
  test('eine Probe kommt nur auf dem Gerät an, das sie wollte', async () => {
    const { keys, devices } = await round();
    const second = await server.subscribe(keys.ben);
    const attempt = async (key: string) => {
      const { endpoint } = second.target;
      const answer = await server.fetch('/api/play/push/test', { key, body: { endpoint } });
      return JSON.parse(answer.body) as { error: string | null };
    };
    expect(await attempt(keys.ben)).toEqual({ error: null });
    expect(second.titles).toEqual(['Es klappt']);
    expect(devices.ben.titles).not.toContain('Es klappt');
    expect((await attempt(keys.cem)).error).toContain('ging nicht raus');
    expect(second.messages).toHaveLength(1);
  });

  test('Geräte, die es nicht mehr gibt, fallen weg, bei einer Störung bleiben sie', async () => {
    const { anna, devices } = await round();
    server.push.status = 500;
    await anna.do({ type: 'pause' });
    expect(stored()).toHaveLength(4);
    server.push.status = 410;
    await anna.do({ type: 'resume' });
    expect(stored()).toEqual([devices.anna.target.endpoint]);
  });

  test('der Server weist sich aus, mit der Adresse der App und nur für diesen Dienst', async () => {
    const { anna } = await round();
    await anna.do({ type: 'pause' });
    const [first, second] = server.push.delivered.slice(-2).map((d) => d.headers);
    expect(first).toMatchObject({ TTL: '1800', Urgency: 'high', 'Content-Encoding': 'aes128gcm' });
    const token = /^vapid t=[\w-]+\.([\w-]+)\.[\w-]+, k=[\w-]{87}$/.exec(first.Authorization)![1];
    const claims = JSON.parse(Buffer.from(token, 'base64url').toString()) as Record<string, unknown>;
    expect(claims).toMatchObject({
      aud: 'https://fcm.googleapis.com',
      sub: server.url.replace('http:', 'https:'),
    });
    // Apple nimmt nur Ausweise an, die höchstens einen Tag gelten und nicht ständig wechseln.
    expect((claims.exp as number) - Date.now() / 1000).toBeLessThan(24 * 3600);
    expect(second.Authorization).toBe(first.Authorization);
  });

  test('der Server merkt sich nicht für jede erfundene Adresse einen Ausweis', async () => {
    const passes: string[] = [];
    const sender = new PushSender({
      db: openDb(':memory:'),
      time: new ManualTime(),
      random: repeatableRandom(),
      post: async (_url, { headers }) => {
        passes.push(headers.Authorization);
        return 201;
      },
    });
    const { keys } = new PushDevice('https://echt.notify.windows.com/w').target;
    const send = (service: string) => {
      const endpoint = `https://${service}.notify.windows.com/w`;
      const recipient = { endpoint, keys, contact: 'https://spiel.example' };
      return sender.send(recipient, { title: 'Pause', body: '', tag: 'pause' });
    };
    await send('echt');
    await send('echt');
    for (let i = 0; i < 100; i++) await send(`erfunden-${i}`);
    await send('echt');
    expect(passes[1]).toBe(passes[0]);
    expect(passes.at(-1)).not.toBe(passes[0]);
  });

  test('die fertige Anfrage geht unverändert raus', async () => {
    const seen: { headers: IncomingHttpHeaders; body: string }[] = [];
    const service = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => parts.push(part));
      request.on('end', () => {
        seen.push({ headers: request.headers, body: Buffer.concat(parts).toString() });
        response.writeHead(201).end('egal');
      });
    });
    await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}/send`;
    const status = await post(url, {
      headers: { TTL: '60', 'Content-Length': '5' },
      body: new TextEncoder().encode('Hallo'),
      signal: AbortSignal.timeout(5_000),
    });
    service.close();
    expect(status).toBe(201);
    expect(seen).toEqual([{ headers: expect.objectContaining({ ttl: '60' }), body: 'Hallo' }]);
  });
});
