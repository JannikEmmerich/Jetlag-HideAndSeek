import {
  decide,
  join,
  nextDue,
  photoAction,
  reduce,
  replay,
  roleOf,
  RuleError,
  seesPositions,
  sharesPosition,
  viewFor,
  type Action,
  type GameEvent,
  type GameState,
  type JoinRequest,
  type PhotoAction,
  type PhotoRequest,
  type PlayerPosition,
  type Position,
  type RecordedEvent,
  type RegionEdits,
  type ServerMessage,
} from '@app/spiel';
import type { RegionStore } from '../regions.ts';
import type { Time } from '../time.ts';
import type { ActionResult, GameStore, Photo, StoredGame } from './store.ts';

/** Verbindung zu einem Handy. Eine Person kann mehrere haben. */
export interface Connection {
  readonly player: string;
  send(message: ServerMessage): void;
  close(): void;
}

/** Was ein Handy zuletzt bekommen hat */
interface Sent {
  view: string;
  positions: boolean;
}

/** Was ein Handy tun möchte. Kommt dieselbe Kennung noch einmal an, zählt es einmal. */
interface Request<A> {
  id: string;
  madeAt: number;
  action: A;
}

export interface GameParts {
  store: GameStore;
  regions: RegionStore;
  time: Time;
  random: (size: number) => Buffer;
}

/** So lange bleibt ein Standort höchstens gespeichert, wenn kein neuer kommt. */
const POSITION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Ein laufendes Spiel. Es prüft Aktionen, speichert Ereignisse, löst Fristen aus und
 * schickt jedem Handy die Sicht seiner Rolle, aber nur, wenn sich daran etwas geändert
 * hat. Sonst verriete schon der Zeitpunkt einer Nachricht etwas.
 */
export class Game {
  readonly id: string;
  readonly createdAt: number;
  readonly regionId: string;
  private readonly parts: GameParts;
  private edits: RegionEdits;
  private current: GameState;
  private eventCount: number;
  private lastEventAt: number;
  private readonly positions: Map<string, PlayerPosition>;
  private readonly connections = new Map<Connection, Sent>();
  private cancelTimer = () => {};

  constructor(stored: StoredGame, parts: GameParts) {
    this.id = stored.id;
    this.createdAt = stored.createdAt;
    this.regionId = stored.regionId;
    this.edits = stored.edits;
    this.parts = parts;
    const events = parts.store.events(stored.id);
    this.current = replay(events);
    this.eventCount = events.length;
    this.lastEventAt = events[events.length - 1].at;
    this.positions = new Map(parts.store.positions(stored.id).map((p) => [p.player, p]));
    this.update();
  }

  get state(): GameState {
    return this.current;
  }

  /** Die Streichungen des Hosts, mit denen gerade gespielt wird */
  get mapEdits(): RegionEdits {
    return this.edits;
  }

  /** Nimmt eine Person auf. `onJoined` speichert ihren Zugang in derselben Transaktion. */
  join(
    request: Pick<JoinRequest, 'name' | 'team'> & { host: boolean },
    onJoined: (player: string) => void,
  ): void {
    this.catchUp();
    const { player, events } = join(this.current, request);
    this.record(this.now(), events, () => onJoined(player));
    this.update();
  }

  /** Führt eine Aktion aus. Das Ergebnis ist null oder die Meldung für das Handy. */
  act(player: string, request: Request<Action>): string | null {
    return this.perform(player, request);
  }

  /** Nimmt eine Aktion mit Foto an. Beides kommt zusammen an oder gar nicht. */
  actWithPhoto(player: string, request: PhotoRequest, data: Buffer): string | null {
    const photo = { id: this.parts.random(16).toString('hex'), data };
    const { id, madeAt } = request;
    return this.perform(player, { id, madeAt, action: photoAction(request, photo.id) }, photo);
  }

  /** Ein Foto, das in dieser Runde als Antwort dient oder zu einem Fluch gehört. */
  photo(player: string, id: string): Buffer | null {
    const me = this.current.players.find((p) => p.id === player);
    const role = me && roleOf(this.current, me);
    if (role !== 'seeker' && role !== 'hider') return null;
    return photosIn(this.current).has(id) ? this.parts.store.photo(id) : null;
  }

  private perform(
    player: string,
    request: Request<Action | PhotoAction>,
    photo?: Photo,
  ): string | null {
    const { store, regions, random } = this.parts;
    const known = store.result(this.id, player, request.id);
    if (known) return known.error;

    this.catchUp();
    const at = this.now();
    const next = regions.snapshot(this.regionId);
    let events: GameEvent[] = [];
    const result: ActionResult = { player, id: request.id, error: null };
    try {
      events = decide(this.current, request.action, {
        player,
        at,
        madeAt: request.madeAt,
        world: () => regions.world(this.current.map, this.edits),
        nextMap: next.version,
        random: (count) => random(4).readUInt32BE() % count,
      });
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      result.error = error.message;
    }
    const newRound = events.some((e) => e.type === 'roundStarted');
    this.record(at, events, () => {
      store.addResult(this.id, result);
      if (newRound) store.setEdits(this.id, next.edits);
      if (photo && events.length > 0) store.addPhoto(this.id, photo);
    });
    if (newRound) this.edits = next.edits;
    this.update();
    return result.error;
  }

  setPosition(player: string, position: Position): void {
    this.catchUp();
    if (!sharesPosition(this.current, player)) return;
    const now = this.now();
    // Geht die Uhr des Handys vor, zählt der Empfang.
    const entry: PlayerPosition = { player, ...position, at: Math.min(position.at, now) };
    const known = this.positions.get(player);
    if (known && known.at >= entry.at) return;
    this.positions.set(player, entry);
    this.parts.store.setPosition(this.id, entry);
    for (const [connection, sent] of this.connections) {
      if (sent.positions) connection.send({ t: 'positions', now, all: false, list: [entry] });
    }
  }

  connect(connection: Connection): void {
    this.catchUp();
    this.connections.set(connection, { view: '', positions: false });
    this.update();
  }

  disconnect(connection: Connection): void {
    if (this.connections.delete(connection)) this.update();
  }

  /** Trägt nach, was seit dem letzten Mal fällig wurde, und zwar zum richtigen Zeitpunkt. */
  private catchUp(): void {
    const now = this.now();
    for (let due = nextDue(this.current); due && due.at <= now; due = nextDue(this.current)) {
      this.record(due.at, [due.event]);
    }
  }

  /** Bringt nach einer Änderung Handys, Standorte und Wecker auf den neuen Stand. */
  update(): void {
    this.catchUp();
    const now = this.now();
    let removed = false;
    for (const [player, { at }] of this.positions) {
      if (sharesPosition(this.current, player) && at > now - POSITION_MAX_AGE_MS) continue;
      this.positions.delete(player);
      this.parts.store.removePosition(this.id, player);
      removed = true;
    }

    const online = new Set([...this.connections.keys()].map((c) => c.player));
    for (const [connection, sent] of this.connections) {
      const { player } = connection;
      if (!this.current.players.some((p) => p.id === player)) {
        this.connections.delete(connection);
        connection.send({ t: 'bye', reason: 'unknown' });
        connection.close();
        continue;
      }
      const view = viewFor(this.current, player, online);
      const text = JSON.stringify(view);
      if (text !== sent.view) {
        sent.view = text;
        connection.send({ t: 'view', now, view });
      }
      const sees = seesPositions(this.current, player);
      if (sees !== sent.positions || (sees && removed)) {
        sent.positions = sees;
        const list = sees ? [...this.positions.values()] : [];
        connection.send({ t: 'positions', now, all: true, list });
      }
    }

    this.cancelTimer();
    const due = nextDue(this.current);
    this.cancelTimer = due
      ? this.parts.time.after(Math.max(0, due.at - now), () => this.update())
      : () => {};
  }

  /** Trennt alle Handys, zum Beispiel weil der Host das Spiel gelöscht hat. */
  close(reason?: 'unknown'): void {
    this.cancelTimer();
    for (const connection of this.connections.keys()) {
      if (reason) connection.send({ t: 'bye', reason });
      connection.close();
    }
    this.connections.clear();
  }

  /** Speichert Ereignisse und in derselben Transaktion, was `alongside` dazu schreibt. */
  private record(at: number, events: GameEvent[], alongside = () => {}): void {
    const { store } = this.parts;
    const recorded: RecordedEvent[] = events.map((event) => ({ at, event }));
    const state = recorded.reduce(reduce, this.current);
    const photos = photosIn(state);
    store.atomic(() => {
      store.addEvents(this.id, this.eventCount, recorded);
      alongside();
      // Ersetzt, oder die Runde ist vorbei
      for (const id of photosIn(this.current)) if (!photos.has(id)) store.removePhoto(id);
    });
    // Erst wenn alles gespeichert ist, gilt der neue Stand.
    this.current = state;
    this.eventCount += recorded.length;
    if (recorded.length > 0) this.lastEventAt = at;
  }

  /** Auch wenn die Uhr des Servers zurückgestellt wird, laufen Ereignisse nie rückwärts. */
  private now(): number {
    return Math.max(this.parts.time.now(), this.lastEventAt);
  }
}

/** Alle Fotos der laufenden Runde: Antworten und Flüche */
function photosIn({ round }: GameState): Set<string> {
  const answers = round?.questions.map((q) => (q.answer && 'photo' in q.answer ? q.answer.photo : null));
  const curses = round?.curses.map((c) => c.photo);
  return new Set([...(answers ?? []), ...(curses ?? [])].filter((photo) => photo !== null));
}
