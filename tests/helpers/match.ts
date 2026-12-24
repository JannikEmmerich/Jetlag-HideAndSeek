import {
  decide,
  defaultEdits,
  elapsed,
  gameTime,
  join,
  nextDue,
  reduce,
  replay,
  viewFor,
  World,
  type Action,
  type ChosenStation,
  type GameEvent,
  type GameSettings,
  type GameState,
  type GameView,
  type HiderView,
  type PhotoAction,
  type RecordedEvent,
  type SeekerView,
  type TeamChoice,
} from '@app/spiel';
import { config } from './job.ts';
import { tinyRegion } from './region.ts';

/** Ein Spiel ohne Server, dessen Uhr der Test stellt. */

export const MINUTE = 60_000;

export const STATIONS: Record<string, ChosenStation> = {
  n1: { id: 'n1', name: 'Anger', position: [8.01, 49.01] },
  n2: { id: 'n2', name: 'Bahnhof', position: [8.02, 49.02] },
  n3: { id: 'n3', name: 'Friedhof', position: [8.05, 49.05] },
};

/** Startwerte für ein kleines Spiel aus `tests/daten/config` */
export const SETTINGS: GameSettings = config.sizes.S;

function worldOf(stations: ChosenStation[]): World {
  const region = tinyRegion({
    stations: stations.map(({ id, name, position: [lon, lat] }) => ({
      id,
      name,
      stops: [{ id, lon, lat, lines: ['r1/1'] }],
    })),
  });
  return new World(region, defaultEdits(region));
}

export interface MatchOptions {
  testMode?: boolean;
  settings?: Partial<GameSettings>;
  world?: World;
}

export class Match {
  at = Date.UTC(2026, 11, 28, 9);
  readonly log: RecordedEvent[] = [];
  /** Wird vor jedem Ereignis mit dem Stand davor gerufen. */
  onEvent: (event: GameEvent, before: GameState) => void = () => {};
  /** Was der Server beim nächsten Mal auslost */
  draws: (count: number) => number = () => 0;
  readonly world: World;
  state: GameState;

  constructor(options: MatchOptions = {}) {
    this.world = options.world ?? worldOf(Object.values(STATIONS));
    const created: RecordedEvent = {
      at: this.at,
      event: {
        type: 'gameCreated',
        code: '123456',
        map: { region: 'a1', edits: 'vorher', name: 'Testdorf' },
        testMode: options.testMode ?? false,
        size: 'S',
        settings: { ...SETTINGS, ...options.settings },
      },
    };
    this.log.push(created);
    this.state = reduce(null, created);
  }

  /** Lässt Zeit vergehen. Was dabei fällig wird, tritt zum richtigen Zeitpunkt ein. */
  pass(ms: number): this {
    const end = this.at + ms;
    for (let due = nextDue(this.state); due && due.at <= end; due = nextDue(this.state)) {
      this.record(due.at, [due.event]);
    }
    this.at = end;
    return this;
  }

  join(name: string, team: TeamChoice = { name: `Team ${name}` }, host = false): string {
    const { player, events } = join(this.state, { name, team, host });
    this.record(this.at, events);
    return player;
  }

  act(player: string, action: Action | PhotoAction, madeAt = this.at): GameEvent[] {
    const events = decide(this.state, action, {
      player,
      at: this.at,
      madeAt,
      world: () => this.world,
      nextMap: { region: 'a1', edits: 'nachher', name: 'Testdorf' },
      random: (count) => this.draws(count),
    });
    this.record(this.at, events);
    return events;
  }

  /** Wählt eine Haltestelle für die laufende Runde. */
  choose(player: string, station: string, madeAt = this.at): GameEvent[] {
    return this.act(
      player,
      { type: 'chooseStation', round: this.state.round?.number ?? 0, station },
      madeAt,
    );
  }

  view(player: string, online: string[] = []): GameView {
    return viewFor(this.state, player, new Set(online));
  }

  hider(player: string): HiderView {
    const view = this.view(player);
    if (view.role !== 'hider') throw new Error(`${player} ist ${view.role}`);
    return view;
  }

  seeker(player: string): SeekerView {
    const view = this.view(player);
    if (view.role !== 'seeker') throw new Error(`${player} ist ${view.role}`);
    return view;
  }

  /** Derselbe Stand, wie ihn der Server nach einem Neustart berechnet */
  replayed(): GameState {
    return replay(JSON.parse(JSON.stringify(this.log)) as RecordedEvent[]);
  }

  private record(at: number, events: GameEvent[]): void {
    for (const event of events) {
      const recorded = { at, event };
      this.onEvent(event, this.state);
      this.log.push(recorded);
      this.state = reduce(this.state, recorded);
    }
  }
}

/** Anna (Host) sucht mit Ben, Cem und Dora verstecken sich. Die Runde läuft schon. */
export function startedMatch(options: MatchOptions = {}) {
  const match = new Match(options);
  const anna = match.join('Anna', { name: 'Rot' }, true);
  const ben = match.join('Ben', { id: 't1' });
  const cem = match.join('Cem', { name: 'Blau' });
  const dora = match.join('Dora', { id: 't2' });
  match.act(anna, { type: 'startRound', team: 't2' });
  return { match, anna, ben, cem, dora };
}

type WithoutRound<A> = A extends { round: number } ? Omit<A, 'round'> : never;

/** Wie `startedMatch`, aber die Suche läuft schon. Versteckt ist das Team am Anger. */
export function searchingMatch(options: MatchOptions = {}) {
  const started = startedMatch(options);
  const { match, cem } = started;
  match.choose(cem, 'n1');
  match.pass(match.state.settings.hidingMinutes * MINUTE);
  return {
    ...started,
    /** Eine Aktion für die laufende Runde */
    act: (player: string, action: WithoutRound<Action | PhotoAction>, madeAt?: number) =>
      match.act(player, { ...action, round: match.state.round?.number ?? 0 } as Action, madeAt),
  };
}

/** Was gerade für das versteckte Team zählt, in Minuten */
export function countedMinutes(match: Match): number {
  const { round, clock } = match.state;
  return elapsed(round!.counted, gameTime(clock, match.at)) / MINUTE;
}
