import type { Approach } from './approach.ts';
import { stopWatch, type ClockSegment, type Stopwatch } from './clock.ts';
import type { Position } from './messages.ts';
import type { Question, Trip } from './questions.ts';
import type { Result } from './results.ts';
import type { GameSettings, GameSize } from './settings.ts';
import {
  roleOf,
  type ChosenStation,
  type Claim,
  type Curse,
  type GameState,
  type MapVersion,
  type Phase,
  type Player,
  type Round,
  type Team,
} from './state.ts';

/**
 * Was jede Rolle sehen darf. Jede Sicht ist eine feste Liste erlaubter Felder, hier wird
 * nie ein ganzer Stand weitergereicht. Die Haltestelle steht nur in der Sicht des
 * versteckten Teams, den anderen fehlt sie schon im Datentyp. Aufgedeckt wird sie, wenn das
 * Team wegzieht oder die Runde vorbei ist.
 */

interface CommonView {
  code: string;
  map: MapVersion;
  testMode: boolean;
  size: GameSize;
  settings: GameSettings;
  me: Player;
  teams: Team[];
  players: { id: string; name: string; host: boolean; team: string | null }[];
  clock: ClockSegment;
  /** Tempo der Spieluhr ohne Pause */
  speed: number;
  paused: { by: string } | null;
  /** Gespielte Runden, die älteste zuerst */
  results: Result[];
  /** Wann das Spiel zu Ende ging, auf der Uhr des Servers */
  endedAt: number | null;
}

export interface LobbyView extends CommonView {
  role: 'lobby';
  /** Personen, deren App gerade offen ist */
  online: string[];
  /** Vorschlag, welches Team sich als Nächstes versteckt */
  nextTeam: string | null;
}

export interface RoundView {
  number: number;
  hidingTeam: string;
  phase: Phase;
  /** In Spielzeit */
  hidingEndsAt: number;
  /** Hat jemand „Gefunden“ gemeldet, steht sie. */
  counted: Stopwatch;
  /** Es wird schon gesucht, aber es ist noch keine Haltestelle gewählt. */
  stationMissing: boolean;
  claim: Pick<Claim, 'by' | 'side'> | null;
}

/** Wartet mitten in der Runde auf ein Team und sieht noch nichts von beiden Seiten. */
export interface WaitingView extends CommonView {
  role: 'waiting';
  round: RoundView;
}

/** Fragen, Antworten und Flüche sind für beide Seiten dieselben. */
interface SharedView {
  questions: Question[];
  trips: Trip[];
  curses: Curse[];
  /** Haltestellen, von denen das versteckte Team weggezogen ist */
  revealed: ChosenStation[];
}

export interface SeekerView extends CommonView {
  role: 'seeker';
  round: RoundView & SharedView & { crossedOut: string[] };
}

export interface HiderView extends CommonView {
  role: 'hider';
  round: RoundView &
    SharedView & {
      station: ChosenStation | null;
      /** Sind die Suchenden schon da? null: gerade keine Frage, zum Beispiel beim Umzug */
      approach: Approach | null;
    };
  /** Personen, die in das versteckte Team möchten */
  requests: string[];
}

export type GameView = LobbyView | WaitingView | SeekerView | HiderView;

/** `approach` rechnet der Server aus den Standorten aus. Er geht nur ans versteckte Team. */
export function viewFor(
  state: GameState,
  player: string,
  online: ReadonlySet<string>,
  approach: Approach | null = null,
): GameView {
  const me = state.players.find((p) => p.id === player);
  if (!me) throw new Error(`${player} gehört nicht zum Spiel.`);
  const common = commonView(state, me);
  const { round } = state;
  const role = roleOf(state, me);
  if (!round || role === 'lobby') {
    return {
      ...common,
      role: 'lobby',
      online: state.players.map((p) => p.id).filter((id) => online.has(id)),
      nextTeam: suggestTeam(state),
    };
  }
  if (role === 'hider') {
    return {
      ...common,
      role,
      round: {
        ...roundView(round),
        ...sharedView(round),
        // Ein Startpunkt verrät, wo die Suchenden sind. Mit der Frage kommt er dann ohnehin an.
        ...(!state.settings.seekersVisible && { trips: [] }),
        station: round.station,
        approach: approach && {
          ready: approach.ready,
          count: state.settings.seekersVisible ? approach.count : null,
        },
      },
      requests: state.players.filter((p) => p.request === round.hidingTeam).map((p) => p.id),
    };
  }
  if (role === 'waiting') return { ...common, role, round: roundView(round) };
  return {
    ...common,
    role,
    round: { ...roundView(round), ...sharedView(round), crossedOut: round.crossedOut },
  };
}

function commonView(state: GameState, me: Player): CommonView {
  return {
    code: state.code,
    map: state.map,
    testMode: state.testMode,
    size: state.size,
    settings: state.settings,
    me: { id: me.id, name: me.name, host: me.host, team: me.team, request: me.request },
    teams: state.teams,
    players: state.players.map(({ id, name, host, team }) => ({ id, name, host, team })),
    clock: state.clock[state.clock.length - 1],
    speed: state.speed,
    paused: state.paused,
    results: state.results.map(({ round, team, timeMs, bonusMinutes, station }) => ({
      round,
      team,
      timeMs,
      bonusMinutes,
      station,
    })),
    endedAt: state.endedAt,
  };
}

function roundView(round: Round): RoundView {
  return {
    number: round.number,
    hidingTeam: round.hidingTeam,
    phase: round.phase,
    hidingEndsAt: round.hidingEndsAt,
    counted: round.claim ? stopWatch(round.counted, round.claim.at) : round.counted,
    stationMissing: round.phase === 'seeking' && round.station === null,
    claim: round.claim && { by: round.claim.by, side: round.claim.side },
  };
}

function sharedView({ questions, trips, curses, revealed }: Round): SharedView {
  return {
    questions: questions.map((q) => ({
      id: q.id,
      topic: q.topic,
      by: q.by,
      at: q.at,
      from: q.from,
      askedAt: q.askedAt,
      answerBy: q.answerBy,
      status: q.status,
      draw: q.draw,
      keep: q.keep,
      draws: q.draws,
      late: q.late,
      answer: q.answer,
      closedBy: q.closedBy,
      corrections: q.corrections,
      endgame: q.endgame,
      outdated: q.outdated,
    })),
    trips: trips.map(({ player, from, startedAt, onlyM }) => ({ player, from, startedAt, onlyM })),
    curses: curses.map(({ id, text, photo, by, sentAt, endsAt, doneBy }) => ({
      id,
      text,
      photo,
      by,
      sentAt,
      endsAt,
      doneBy,
    })),
    revealed: revealed.map(({ id, name, position }) => ({ id, name, position })),
  };
}

/** Reihum: das Team nach dem, das sich zuletzt versteckt hat */
function suggestTeam({ teams, lastHidingTeam }: GameState): string | null {
  if (teams.length === 0) return null;
  return teams[(teams.findIndex((t) => t.id === lastHidingTeam) + 1) % teams.length].id;
}

/** Standort einer Person, wie ihn andere sehen */
export interface PlayerPosition extends Position {
  player: string;
}

/** Sendet das Handy dieser Person seinen Standort? Das des versteckten Teams nie. */
export function sharesPosition(state: GameState, player: string): boolean {
  const person = state.players.find((p) => p.id === player);
  return person !== undefined && roleOf(state, person) === 'seeker';
}

/** Darf `viewer` sehen, wo die Suchenden sind? */
export function seesPositions(state: GameState, viewer: string): boolean {
  const person = state.players.find((p) => p.id === viewer);
  if (!person) return false;
  const role = roleOf(state, person);
  return role === 'seeker' || (role === 'hider' && state.settings.seekersVisible);
}
