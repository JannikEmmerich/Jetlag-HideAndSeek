import { createHash, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import {
  PROTOCOL_VERSION,
  type Action,
  type ClientMessage,
  type GameView,
  type JoinResult,
  type NewGame,
  type PlayerPosition,
  type Position,
  type Question,
  type Region,
  type RegionSummary,
  type SeekerView,
  type ServerMessage,
  type TeamChoice,
} from '@app/spiel';
import { buildApp } from '../../apps/server/src/app.ts';
import { openDb, type Db } from '../../apps/server/src/db.ts';
import { readEnv } from '../../apps/server/src/env.ts';
import type { Time } from '../../apps/server/src/time.ts';
import { config } from './job.ts';
import { FakePushServices, type PushDevice } from './push.ts';
import { tinyRegion } from './region.ts';

/** Der echte Server mit echten WebSockets, aber gestellter Uhr und festem Zufall. */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const PASSWORD = 'geheim-genug';

export class ManualTime implements Time {
  private current: number;
  private readonly timers = new Set<{ at: number; run: () => void }>();

  constructor(start = Date.UTC(2026, 11, 28, 9)) {
    this.current = start;
  }

  readonly now = () => this.current;

  after(ms: number, run: () => void): () => void {
    const timer = { at: this.current + ms, run };
    this.timers.add(timer);
    return () => this.timers.delete(timer);
  }

  /** Stellt die Uhr vor und löst unterwegs alles aus, was fällig wird. */
  advance(ms: number): void {
    const end = this.current + ms;
    for (;;) {
      const [next] = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at);
      if (!next) break;
      this.timers.delete(next);
      this.current = Math.max(this.current, next.at);
      next.run();
    }
    this.current = end;
  }
}

/** Jeder Aufruf liefert andere Bytes, jeder Testlauf dieselben. */
export function repeatableRandom(): (size: number) => Buffer {
  let calls = 0;
  return (size) => {
    const block = createHash('sha512').update(String(calls++)).digest();
    return block.subarray(0, size);
  };
}

/** Alle drei Haltestellen spielen mit. */
export const threeStations = (): Region => tinyRegion({ selectedModes: ['tram', 'bus'] });

/** Eine Antwort des Servers, soweit sie zwischen zwei Läufen gleich sein muss */
export interface HttpAnswer {
  status: number;
  headers: Record<string, string>;
  /** Bilder als Base64 */
  body: string;
}

/** Was einen Neustart des Servers übersteht */
interface Surroundings {
  time: ManualTime;
  random: (size: number) => Buffer;
  push: FakePushServices;
}

function newSurroundings(): Surroundings {
  const time = new ManualTime();
  return { time, random: repeatableRandom(), push: new FakePushServices(time.now) };
}

export class GameServer {
  readonly app: FastifyInstance;
  readonly db: Db;
  readonly url: string;
  private readonly directory: string;
  readonly surroundings: Surroundings;
  readonly phones: Phone[] = [];
  private cookie = '';
  private quiet = false;

  private constructor(
    app: FastifyInstance,
    db: Db,
    directory: string,
    surroundings: Surroundings,
  ) {
    this.app = app;
    this.db = db;
    this.directory = directory;
    this.surroundings = surroundings;
    this.url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  }

  static async start(
    directory: string,
    surroundings: Surroundings = newSurroundings(),
  ): Promise<GameServer> {
    const { time, random, push } = surroundings;
    const db = openDb(join(directory, 'spiel.db'));
    const env = readEnv({ HOST_PASSWORT: PASSWORD, DATEN_ORDNER: directory });
    const app = await buildApp({
      env,
      config,
      db,
      time,
      random,
      sendPush: push.post,
      passwordCost: 2,
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const server = new GameServer(app, db, directory, surroundings);
    const login = await server.fetch('/api/login', { body: { password: PASSWORD } });
    server.cookie = login.headers['set-cookie'].split(';')[0];
    return server;
  }

  get time(): ManualTime {
    return this.surroundings.time;
  }

  get push(): FakePushServices {
    return this.surroundings.push;
  }

  async stop(): Promise<void> {
    await this.app.close();
    this.db.close();
  }

  /** Beendet den Server und startet ihn nach einer Weile auf denselben Daten neu. */
  async restart(after = 0): Promise<GameServer> {
    await this.stop();
    this.time.advance(after);
    return GameServer.start(this.directory, this.surroundings);
  }

  async fetch(
    path: string,
    options: { method?: string; body?: unknown; key?: string; host?: boolean } = {},
  ): Promise<HttpAnswer> {
    const { body, key, host } = options;
    const isFile = Buffer.isBuffer(body);
    const response = await fetch(this.url + path, {
      method: options.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(body === undefined
          ? {}
          : { 'content-type': isFile ? 'application/octet-stream' : 'application/json' }),
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...(host ? { cookie: this.cookie } : {}),
      },
      body: body === undefined ? undefined : isFile ? new Uint8Array(body) : JSON.stringify(body),
    });
    const headers = Object.fromEntries(response.headers);
    // Hängen von der echten Uhr und vom zufälligen Port ab, nicht vom Spiel.
    for (const name of ['date', 'content-security-policy']) delete headers[name];
    const isImage = headers['content-type']?.startsWith('image/');
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers, body: bytes.toString(isImage ? 'base64' : 'utf8') };
  }

  /** Schickt eine Aktion mit Foto, ohne weitere Angaben die Antwort auf die erste Frage. */
  async sendPhoto(
    key: string,
    file: Buffer,
    changes: Record<string, string | number> = {},
  ): Promise<HttpAnswer> {
    const what = changes.type === 'sendCurse' ? {} : { type: 'answer', question: 'q1' };
    const request = { id: randomUUID(), madeAt: this.time.now(), round: 1, ...what, ...changes };
    const query = new URLSearchParams(Object.entries(request).map(([k, v]) => [k, String(v)]));
    const answer = await this.fetch(`/api/play/photos?${query.toString()}`, { key, body: file });
    await this.settle();
    return answer;
  }

  /** Wie `fetch`, aber als Host, mit ausgepackter Antwort und Fehler bei Misserfolg */
  async asHost<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
    const answer = await this.fetch(path, { ...options, host: true });
    if (answer.status !== 200) throw new Error(`${path}: ${answer.status} ${answer.body}`);
    return JSON.parse(answer.body) as T;
  }

  async addRegion(region: Region = threeStations()): Promise<string> {
    const response = await fetch(`${this.url}/api/regions`, {
      method: 'POST',
      headers: { cookie: this.cookie, 'content-type': 'application/octet-stream' },
      body: JSON.stringify(region),
    });
    return ((await response.json()) as RegionSummary).id;
  }

  async createGame(changes: Partial<NewGame> = {}): Promise<{ code: string; key: string }> {
    const region = changes.region ?? (await this.addRegion());
    return this.asHost('/api/games', {
      body: { size: 'S', testMode: false, name: 'Anna', team: 'Rot', ...changes, region },
    });
  }

  async join(code: string, name: string, team: TeamChoice): Promise<string> {
    const answer = await this.fetch('/api/join', { body: { code, name, team } });
    if (answer.status !== 200) throw new Error(answer.body);
    return (JSON.parse(answer.body) as JoinResult).key;
  }

  /** Meldet ein neues Gerät dieser Person für Push-Nachrichten an. */
  async subscribe(key: string, device: PushDevice = this.push.device()): Promise<PushDevice> {
    const answer = await this.fetch('/api/play/push', { key, body: device.target });
    if (answer.status !== 200) throw new Error(answer.body);
    return device;
  }

  async connect(key: string): Promise<Phone> {
    const phone = await Phone.open(this, key);
    this.phones.push(phone);
    return phone;
  }

  /** Lässt Zeit vergehen, während die verbundenen Handys sich regelmäßig melden. */
  async pass(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 40_000) {
      this.time.advance(Math.min(left, 40_000));
      await this.settle();
    }
  }

  /** Führt etwas aus, ohne dass sich dabei andere Handys beim Server melden. */
  async quietly(run: () => Promise<unknown>): Promise<void> {
    this.quiet = true;
    await run();
    this.quiet = false;
  }

  /** Wartet, bis alle Handys alles bekommen haben, was unterwegs war. */
  async settle(): Promise<void> {
    if (this.quiet) return;
    await Promise.all(this.phones.filter((p) => p.isOpen).map((p) => p.settle()));
  }
}

export class Phone {
  /** Alles, was der Server geschickt hat, im Wortlaut */
  readonly received: string[] = [];
  readonly positions = new Map<string, PlayerPosition>();
  lastView: GameView | null = null;
  goodbye: string | null = null;
  readonly closed: Promise<void>;
  private readonly server: GameServer;
  private readonly socket: WebSocket;
  private waiting: ((message: ServerMessage) => void)[] = [];

  private constructor(server: GameServer, socket: WebSocket) {
    this.server = server;
    this.socket = socket;
    this.closed = new Promise((resolve) => socket.on('close', () => resolve()));
    socket.on('message', (data) => {
      const text = String(data);
      this.received.push(text);
      const message = JSON.parse(text) as ServerMessage;
      if (message.t === 'view') this.lastView = message.view;
      if (message.t === 'bye') this.goodbye = message.reason;
      if (message.t === 'positions') {
        if (message.all) this.positions.clear();
        for (const entry of message.list) this.positions.set(entry.player, entry);
      }
      for (const listener of [...this.waiting]) listener(message);
    });
  }

  static async open(server: GameServer, key: string, version = PROTOCOL_VERSION): Promise<Phone> {
    const phone = await Phone.dial(server);
    phone.send({ t: 'hello', version, key });
    await phone.next((m) => m.t === 'view' || m.t === 'bye');
    return phone;
  }

  /** Verbindet nur, ohne sich anzumelden. */
  static async dial(server: GameServer): Promise<Phone> {
    const socket = new WebSocket(`${server.url.replace('http', 'ws')}/api/ws`);
    const phone = new Phone(server, socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    return phone;
  }

  get isOpen(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  get view(): GameView {
    if (!this.lastView) throw new Error('Es kam noch keine Sicht an.');
    return this.lastView;
  }

  /** Name der eigenen Haltestelle, wie sie im versteckten Team zu sehen ist */
  get station(): string | null {
    if (this.view.role !== 'hider') throw new Error(`Diese Person ist ${this.view.role}.`);
    return this.view.round.station?.name ?? null;
  }

  send(message: ClientMessage | string): void {
    this.socket.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  /** Führt eine Aktion aus und liefert null oder die Fehlermeldung. */
  async do(
    action: Action,
    { id = randomUUID() as string, madeAt = this.server.time.now() } = {},
  ): Promise<string | null> {
    this.send({ t: 'do', id, madeAt, action });
    const result = await this.next((m) => m.t === 'result' && m.id === id);
    await this.server.settle();
    return result.t === 'result' ? result.error : null;
  }

  async choose(station: string, madeAt?: number): Promise<string | null> {
    const round = this.view.role === 'lobby' ? 0 : this.view.round.number;
    return this.do({ type: 'chooseStation', round, station }, { madeAt });
  }

  /** Alle Fragen dieser Runde, wie sie auf diesem Handy stehen */
  get questions(): Question[] {
    if (!('questions' in (this.view as SeekerView).round)) throw new Error('Keine Fragen zu sehen.');
    return (this.view as SeekerView).round.questions;
  }

  async moveTo(lon: number, lat: number, changes: Partial<Position> = {}): Promise<void> {
    const at = this.server.time.now();
    this.send({
      t: 'position',
      position: { at, position: [lon, lat], accuracyM: 10, source: 'gps', ...changes },
    });
    await this.settle();
    await this.server.settle();
  }

  async settle(): Promise<void> {
    this.send({ t: 'ping', sent: this.server.time.now() });
    await this.next((m) => m.t === 'pong' || m.t === 'bye');
  }

  async close(): Promise<void> {
    this.socket.close();
    await this.closed;
    await this.server.settle();
  }

  private next(matches: (message: ServerMessage) => boolean): Promise<ServerMessage> {
    return new Promise((resolve, reject) => {
      const listener = (message: ServerMessage) => {
        if (matches(message)) done(() => resolve(message));
      };
      const onClose = () => done(() => reject(new Error('Die Verbindung wurde getrennt.')));
      const done = (finish: () => void) => {
        this.waiting = this.waiting.filter((l) => l !== listener);
        this.socket.off('close', onClose);
        finish();
      };
      this.waiting.push(listener);
      this.socket.on('close', onClose);
    });
  }
}
