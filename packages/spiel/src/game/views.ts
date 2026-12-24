import type { ClockSegment, Stopwatch } from './clock.ts';
import type { Position } from './messages.ts';
import type { Question, Trip } from './questions.ts';
import type { GameSettings, GameSize } from './settings.ts';
import {
  roleOf,
  type ChosenStation,
  type GameState,
  type MapVersion,
  type Player,
  type Round,
  type Team,
} from './state.ts';

/**
 * Was jede Rolle sehen darf. Jede Sicht ist eine feste Liste erlaubter Felder, hier wird
 * nie ein ganzer Stand weitergereicht. Die Haltestelle steht nur in der Sicht des
 * versteckten Teams, den anderen fehlt sie schon im Datentyp.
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
  phase: Round['phase'];
  /** In Spielzeit */
  hidingEndsAt: number;
  counted: Stopwatch;
  /** Die Versteckzeit ist um, aber es ist noch keine Haltestelle gewählt. */
  stationMissing: boolean;
}

/** Wartet mitten in der Runde auf ein Team und sieht noch nichts von beiden Seiten. */
export interface WaitingView extends CommonView {
  role: 'waiting';
  round: RoundView;
}

/** Fragen und Antworten sind für beide Seiten dieselben. */
interface QuestionsView {
  questions: Question[];
  trips: Trip[];
}

export interface SeekerView extends CommonView {
  role: 'seeker';
  round: RoundView & QuestionsView & { crossedOut: string[] };
}

export interface HiderView extends CommonView {
  role: 'hider';
  round: RoundView & QuestionsView & { station: ChosenStation | null };
  /** Personen, die in das versteckte Team möchten */
  requests: string[];
}

export type GameView = LobbyView | WaitingView | SeekerView | HiderView;

export function viewFor(state: GameState, player: string, online: ReadonlySet<string>): GameView {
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
        ...questionsView(round),
        // Ein Startpunkt verrät, wo die Suchenden sind. Mit der Frage kommt er dann ohnehin an.
        ...(!state.settings.seekersVisible && { trips: [] }),
        station: round.station,
      },
      requests: state.players.filter((p) => p.request === round.hidingTeam).map((p) => p.id),
    };
  }
  if (role === 'waiting') return { ...common, role, round: roundView(round) };
  return {
    ...common,
    role,
    round: { ...roundView(round), ...questionsView(round), crossedOut: round.crossedOut },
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
  };
}

function roundView(round: Round): RoundView {
  return {
    number: round.number,
    hidingTeam: round.hidingTeam,
    phase: round.phase,
    hidingEndsAt: round.hidingEndsAt,
    counted: round.counted,
    stationMissing: round.phase === 'seeking' && round.station === null,
  };
}

function questionsView({ questions, trips }: Round): QuestionsView {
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
    })),
    trips: trips.map(({ player, from, startedAt, onlyM }) => ({ player, from, startedAt, onlyM })),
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
