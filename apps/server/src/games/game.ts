import {
  approachNotice,
  approachOf,
  CURRENT_MS,
  decide,
  deletedAt,
  endsAt,
  extendTrack,
  gameTime,
  join,
  nextDue,
  noticeFor,
  photoAction,
  POSITION_MAX_AGE_MS,
  reduce,
  replay,
  roleOf,
  RuleError,
  seesPositions,
  sharesPosition,
  viewFor,
  type Action,
  type Approach,
  type GameEvent,
  type GameState,
  type JoinRequest,
  type Notice,
  type PhotoAction,
  type PhotoRequest,
  type PlayerPosition,
  type Position,
  type RecordedEvent,
  type RegionEdits,
  type ServerMessage,
  type Track,
} from '@app/spiel';
import { Allowance } from '../allowance.ts';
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
  /** Verschickt eine Push-Nachricht. */
  notify: (game: string, notice: Notice) => void;
  /** Das Spiel ist lange genug zu Ende, seine Daten müssen weg. */
  expire: (game: Game) => void;
}

/** Nach einem Ausfall holt der Server viel auf einmal nach. Darüber muss er nicht mehr reden. */
const NEWS_MS = 10 * 60_000;
/** Laufen die Suchenden am Rand der Zone hin und her, soll das Handy nicht ständig klingeln. */
const REMINDER_PAUSE_MS = 5 * 60_000;
/** So viele Geräte und Tabs einer Person hält der Server gleichzeitig auf dem Laufenden. */
const MAX_CONNECTIONS = 5;
/** So viele Kilobyte oder Anfragen darf eine Person auf einmal schicken und so viele auf Dauer. */
const ALLOWANCE = { most: 500, perSecond: 10 };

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
  /** Die letzten Standorte je Person. Nach einem Neustart beginnen sie neu. */
  private readonly tracks = new Map<string, Track>();
  private readonly connections = new Map<Connection, Sent>();
  private readonly allowance: Allowance;
  /** Das versteckte Team weiß schon, dass die Suchenden da sind. */
  private reminded = false;
  private nextReminder = 0;
  private cancelAlarm = () => {};

  constructor(stored: StoredGame, parts: GameParts) {
    this.id = stored.id;
    this.createdAt = stored.createdAt;
    this.regionId = stored.regionId;
    this.edits = stored.edits;
    this.parts = parts;
    this.allowance = new Allowance({ ...ALLOWANCE, now: parts.time.now });
    const events = parts.store.events(stored.id);
    this.current = replay(events);
    this.eventCount = events.length;
    this.lastEventAt = events[events.length - 1].at;
    this.positions = new Map(parts.store.positions(stored.id).map((p) => [p.player, p]));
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
    this.record(this.now(), events, player, () => onJoined(player));
    this.update();
  }

  /** Zählt mit, was eine Person schickt. false: Das ist zu viel, es soll nicht mehr zählen. */
  admits(player: string, amount: number): boolean {
    return this.allowance.take(player, amount);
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
    this.record(at, events, player, () => {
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
    const { at, position: place } = entry;
    const sample = { at, game: gameTime(this.current.clock, at), position: place };
    this.tracks.set(player, extendTrack(this.tracks.get(player) ?? [], sample));
    for (const [connection, sent] of this.connections) {
      if (sent.positions) connection.send({ t: 'positions', now, all: false, list: [entry] });
    }
    this.update();
  }

  connect(connection: Connection): void {
    this.catchUp();
    const others = [...this.connections.keys()].filter((c) => c.player === connection.player);
    if (others.length >= MAX_CONNECTIONS) {
      this.connections.delete(others[0]);
      others[0].close();
    }
    this.connections.set(connection, { view: '', positions: false });
    this.update();
  }

  disconnect(connection: Connection): void {
    if (this.connections.delete(connection)) this.update();
  }

  /** Trägt nach, was seit dem letzten Mal fällig wurde, und zwar zum richtigen Zeitpunkt. */
  private catchUp(): void {
    const now = this.now();
    for (let due = this.nextEvent(); due && due.at <= now; due = this.nextEvent()) {
      this.record(due.at, [due.event], null);
    }
  }

  /** Was als Nächstes von selbst passiert: eine Frist der Runde oder nach langer Stille das Ende */
  private nextEvent(): RecordedEvent | null {
    const due = nextDue(this.current);
    const end = endsAt(this.current, this.lastEventAt);
    if (end === null || (due && due.at <= end)) return due;
    return { at: end, event: { type: 'gameEnded' } };
  }

  /** Bringt nach einer Änderung Handys, Standorte und Wecker auf den neuen Stand. */
  update(): void {
    this.catchUp();
    const now = this.now();
    if ((deletedAt(this.current) ?? Infinity) <= now) {
      this.parts.expire(this);
      return;
    }
    let removed = false;
    for (const [player, { at }] of this.positions) {
      if (sharesPosition(this.current, player) && at > now - POSITION_MAX_AGE_MS) continue;
      this.positions.delete(player);
      this.tracks.delete(player);
      this.parts.store.removePosition(this.id, player);
      removed = true;
    }
    const approach = this.approach(now);
    this.remind(approach, now);

    const online = new Set([...this.connections.keys()].map((c) => c.player));
    for (const [connection, sent] of this.connections) {
      const { player } = connection;
      if (!this.current.players.some((p) => p.id === player)) {
        this.connections.delete(connection);
        connection.send({ t: 'bye', reason: 'unknown' });
        connection.close();
        continue;
      }
      const view = viewFor(this.current, player, online, approach);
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

    this.parts.store.tidyUp();
    this.setAlarm(now, approach !== null);
  }

  /** Stellt den Wecker auf das Nächste, was passiert, auch wenn sich kein Handy meldet. */
  private setAlarm(now: number, watchesSeekers: boolean): void {
    const latest = watchesSeekers ? [...this.tracks.values()].map((t) => t.at(-1)!.at) : [];
    const next = Math.min(
      this.nextEvent()?.at ?? Infinity,
      deletedAt(this.current) ?? Infinity,
      ...[...this.positions.values()].map(({ at }) => at + POSITION_MAX_AGE_MS),
      // Von da an zählt der Standort für den Hinweis nicht mehr.
      ...latest.map((at) => at + CURRENT_MS + 1).filter((at) => at > now),
    );
    this.cancelAlarm();
    this.cancelAlarm = this.parts.time.after(Math.max(0, next - now), () => this.update());
  }

  /** Sind die Suchenden schon da? null: Die Frage stellt sich gerade nicht. */
  private approach(now: number): Approach | null {
    const { players, round, settings } = this.current;
    if (round?.phase !== 'seeking' || !round.station) return null;
    const seekers = players.filter((p) => roleOf(this.current, p) === 'seeker');
    const zone = { centre: round.station.position, radiusM: settings.zoneRadiusM };
    return approachOf(seekers.map((p) => this.tracks.get(p.id) ?? []), zone, now);
  }

  /** Weckt das versteckte Team, wenn es die Endphase starten kann. */
  private remind(approach: Approach | null, now: number): void {
    if (!approach?.ready) {
      this.reminded = false;
    } else if (!this.reminded && now >= this.nextReminder) {
      this.reminded = true;
      this.nextReminder = now + REMINDER_PAUSE_MS;
      this.parts.notify(this.id, approachNotice(this.current));
    }
  }

  /** Trennt alle Handys, zum Beispiel weil der Host das Spiel gelöscht hat. */
  close(reason?: 'unknown'): void {
    this.cancelAlarm();
    for (const connection of this.connections.keys()) {
      if (reason) connection.send({ t: 'bye', reason });
      connection.close();
    }
    this.connections.clear();
  }

  /**
   * Speichert Ereignisse und in derselben Transaktion, was `alongside` dazu schreibt. `by`:
   * Wer sie ausgelöst hat, bekommt dazu keine Push-Nachricht.
   */
  private record(
    at: number,
    events: GameEvent[],
    by: string | null,
    alongside = () => {},
  ): void {
    const { store, notify } = this.parts;
    const before = this.current;
    const notices: Notice[] = [];
    let state = before;
    for (const event of events) {
      const notice = noticeFor(event, state, by);
      if (notice) notices.push(notice);
      state = reduce(state, { at, event });
    }
    const photos = photosIn(state);
    const players = new Set(state.players.map((p) => p.id));
    store.atomic(() => {
      store.addEvents(this.id, this.eventCount, events.map((event) => ({ at, event })));
      alongside();
      // Ersetzt, oder die Runde ist vorbei
      for (const id of photosIn(before)) if (!photos.has(id)) store.removePhoto(id);
      for (const { id } of before.players) if (!players.has(id)) store.removeRecipients(this.id, id);
    });
    // Erst wenn alles gespeichert ist, gilt der neue Stand.
    this.current = state;
    this.eventCount += events.length;
    if (events.length > 0) this.lastEventAt = at;
    if (this.now() - at < NEWS_MS) for (const notice of notices) notify(this.id, notice);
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
