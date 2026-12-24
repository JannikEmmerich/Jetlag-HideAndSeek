import {
  decide,
  join,
  nextDue,
  reduce,
  replay,
  viewFor,
  type Action,
  type ChosenStation,
  type GameEvent,
  type GameSettings,
  type GameState,
  type GameView,
  type HiderView,
  type RecordedEvent,
  type SeekerView,
  type TeamChoice,
} from '@app/spiel';

/** Ein Spiel ohne Server, dessen Uhr der Test stellt. */

export const MINUTE = 60_000;

export const STATIONS: Record<string, ChosenStation> = {
  n1: { id: 'n1', name: 'Anger', position: [8.01, 49.01] },
  n2: { id: 'n2', name: 'Bahnhof', position: [8.02, 49.02] },
  n3: { id: 'n3', name: 'Friedhof', position: [8.05, 49.05] },
};

const SETTINGS: GameSettings = { hidingMinutes: 30, zoneRadiusM: 400, seekersVisible: true };

export class Match {
  at = Date.UTC(2026, 11, 28, 9);
  readonly log: RecordedEvent[] = [];
  state: GameState;

  constructor(options: { testMode?: boolean; settings?: Partial<GameSettings> } = {}) {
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

  act(player: string, action: Action, madeAt = this.at): GameEvent[] {
    const events = decide(this.state, action, {
      player,
      at: this.at,
      madeAt,
      station: (id) => STATIONS[id],
      nextMap: { region: 'a1', edits: 'nachher', name: 'Testdorf' },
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
      this.log.push(recorded);
      this.state = reduce(this.state, recorded);
    }
  }
}

/** Anna (Host) sucht mit Ben, Cem und Dora verstecken sich. Die Runde läuft schon. */
export function startedMatch(options: ConstructorParameters<typeof Match>[0] = {}) {
  const match = new Match(options);
  const anna = match.join('Anna', { name: 'Rot' }, true);
  const ben = match.join('Ben', { id: 't1' });
  const cem = match.join('Cem', { name: 'Blau' });
  const dora = match.join('Dora', { id: 't2' });
  match.act(anna, { type: 'startRound', team: 't2' });
  return { match, anna, ben, cem, dora };
}
