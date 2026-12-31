import type { LonLat } from '../geo.ts';
import type { Topic } from '../questions/topic.ts';
import {
  elapsed,
  gameTime,
  startClock,
  startWatch,
  stopWatch,
  whenReached,
  withSpeed,
  type Stopwatch,
} from './clock.ts';
import type { RecordedEvent } from './events.ts';
import { openQuestion, timesAsked, type Question } from './questions.ts';
import type { Result } from './results.ts';
import { LIMITS, type GameSettings } from './settings.ts';
import type { GameState, Player, Round, Team } from './state.ts';

/** Spielt Ereignisse ab. Gleiche Ereignisse ergeben immer denselben Stand. */
export function reduce(state: GameState | null, recorded: RecordedEvent): GameState {
  const { at, event } = recorded;
  if (event.type === 'gameCreated') {
    return {
      code: event.code,
      map: event.map,
      testMode: event.testMode,
      size: event.size,
      settings: completed(event.settings),
      clock: startClock(at),
      speed: 1,
      paused: null,
      teams: [],
      players: [],
      playersEver: 0,
      teamsEver: 0,
      round: null,
      roundsEver: 0,
      lastHidingTeam: null,
      results: [],
      endedAt: null,
    };
  }
  if (!state) throw new Error('Ein Spiel beginnt mit „gameCreated“.');

  switch (event.type) {
    case 'playerJoined': {
      const { id, name, host, team, request } = event;
      return {
        ...state,
        players: [...state.players, { id, name, host, team, request }],
        playersEver: state.playersEver + 1,
      };
    }
    case 'playerRenamed':
      return withPlayer(state, event.player, { name: event.name });
    case 'playerLeft':
      return withoutEmptyTeams(
        withoutTrip(
          { ...state, players: state.players.filter((p) => p.id !== event.player) },
          event.player,
        ),
      );
    case 'hostAdded':
      return withPlayer(state, event.player, { host: true });
    case 'teamAdded':
      return { ...state, teams: [...state.teams, event.team], teamsEver: state.teamsEver + 1 };
    case 'teamRenamed': {
      const renamed = (team: Team): Team =>
        team.id === event.team ? { ...team, name: event.name, colour: event.colour } : team;
      return {
        ...state,
        teams: state.teams.map(renamed),
        results: state.results.map((r) => ({ ...r, team: renamed(r.team) })),
      };
    }
    case 'teamJoined': {
      const next = withPlayer(state, event.player, { team: event.team, request: null });
      const hides = event.team === state.round?.hidingTeam;
      return withoutEmptyTeams(hides ? withoutTrip(next, event.player) : next);
    }
    case 'teamRequested':
      return withPlayer(state, event.player, { request: event.team });
    case 'requestRefused':
      return withPlayer(state, event.player, { request: null });
    case 'settingsChanged':
      return { ...state, size: event.size, settings: completed(event.settings) };
    case 'roundStarted':
      return {
        ...state,
        map: event.map,
        round: {
          number: state.roundsEver + 1,
          hidingTeam: event.team,
          phase: 'hiding',
          hidingEndsAt: gameTime(state.clock, at) + state.settings.hidingMinutes * 60_000,
          station: null,
          stationMadeAt: 0,
          revealed: [],
          counted: [],
          endgameAt: null,
          claim: null,
          questions: [],
          trips: [],
          crossedOut: [],
          curses: [],
        },
        roundsEver: state.roundsEver + 1,
        lastHidingTeam: event.team,
        endedAt: null,
      };
    case 'roundAborted':
      return withoutRound(state, at);
    case 'stationChosen':
      return withRound(state, (round) => ({
        station: event.station,
        stationMadeAt: event.madeAt,
        // Kommt die erste Wahl zu spät, zählt die Zeit ab dem Antippen.
        counted:
          round.phase === 'seeking' && round.station === null
            ? startWatch(
                round.counted,
                Math.max(round.hidingEndsAt, gameTime(state.clock, event.madeAt)),
              )
            : round.counted,
      }));
    case 'searchStarted':
      return withRound(state, (round) => ({
        phase: 'seeking',
        counted: round.station ? startWatch(round.counted, round.hidingEndsAt) : round.counted,
      }));
    case 'moveStarted':
      return withRound(state, (round) => {
        const now = gameTime(state.clock, at);
        return {
          phase: 'moving',
          hidingEndsAt: now + state.settings.moveMinutes * 60_000,
          station: null,
          // Was davor im Funkloch getippt wurde, meinte noch die alte Haltestelle.
          stationMadeAt: at,
          revealed: round.station ? [...round.revealed, round.station] : round.revealed,
          counted: stopWatch(round.counted, now),
          questions: round.questions.map((q) => ({ ...q, outdated: true })),
          trips: [],
          crossedOut: [],
        };
      });
    case 'endgameStarted':
      return withRound(state, () => ({ phase: 'endgame', endgameAt: at }));
    case 'endgameCancelled':
      return withRound(state, ({ questions }) => ({
        phase: 'seeking',
        endgameAt: null,
        // Das Team stand doch nicht fest an einem Ort. Die Antworten zählen wieder einzeln.
        questions: questions.map((q) => ({ ...q, endgame: false })),
      }));
    case 'foundClaimed':
      return withRound(state, ({ hidingTeam }) => ({
        claim: {
          by: event.by,
          side: teamOf(state, event.by) === hidingTeam ? 'hider' : 'seeker',
          at: gameTime(state.clock, event.madeAt),
        },
      }));
    case 'foundRejected':
      return withRound(state, () => ({ claim: null }));
    case 'foundConfirmed':
      return withoutRound({ ...state, results: [...state.results, ...resultOf(state)] }, at);
    case 'bonusSet':
      return {
        ...state,
        results: state.results.map((r) =>
          r.round === event.round ? { ...r, bonusMinutes: event.minutes } : r,
        ),
      };
    case 'gameEnded':
      return { ...withoutRound(state, at), endedAt: at };
    case 'tripStarted':
      return withRound(state, ({ trips }) => ({
        trips: [
          ...trips.filter((t) => t.player !== event.player),
          { player: event.player, from: event.position, startedAt: at, onlyM: null },
        ],
      }));
    case 'tripCancelled':
      return withoutTrip(state, event.player);
    case 'questionAsked': {
      const { topic, by, position, from, noPlace } = event;
      const next = topic.kind === 'thermometer' ? withoutTrip(state, by) : state;
      return withRound(next, (round) => ({
        questions: [
          ...round.questions,
          {
            ...newQuestion(state, round, at, { topic, by, at: position, from }),
            ...(noPlace && { status: 'answered' as const, answer: { none: true as const } }),
          },
        ],
      }));
    }
    case 'answerOverdue':
      return withQuestion(state, event.question, (question, round) => ({
        question: { late: true },
        counted: stopWatch(round.counted, question.answerBy),
      }));
    case 'questionAnswered':
      return withQuestion(state, event.question, (question, round) => {
        // Wer im Funkloch rechtzeitig geantwortet hat, soll keinen Nachteil haben.
        const inTime = gameTime(state.clock, event.madeAt) < question.answerBy;
        return {
          question: {
            status: 'answered',
            answer: event.answer,
            closedBy: event.by,
            late: question.late && !inTime,
            endgame: round.endgameAt !== null && event.madeAt >= round.endgameAt,
          },
          counted: startWatch(round.counted, inTime ? question.answerBy : gameTime(state.clock, at)),
        };
      });
    case 'questionRefused':
      return withQuestion(state, event.question, (_, round) => ({
        question: { status: 'refused', closedBy: event.by },
        counted: startWatch(round.counted, gameTime(state.clock, at)),
      }));
    case 'questionSwapped':
      return swapped(state, event, at);
    case 'answerCorrected':
      return withQuestion(state, event.question, ({ topic, answer, corrections }) => ({
        question: {
          answer: event.answer,
          corrections: [
            ...corrections,
            { by: event.by, at, before: topic.kind === 'photo' ? null : answer },
          ].slice(-LIMITS.corrections),
        },
      }));
    case 'stationsMarked':
      return withRound(state, ({ crossedOut }) => {
        const rest = crossedOut.filter((id) => !event.stations.includes(id));
        return { crossedOut: event.excluded ? [...rest, ...event.stations] : rest };
      });
    case 'curseSent': {
      const { by, text, photo, minutes } = event;
      const endsAt = minutes === null ? null : gameTime(state.clock, at) + minutes * 60_000;
      return withRound(state, ({ curses }) => ({
        curses: [
          ...curses,
          { id: `c${curses.length + 1}`, text, photo, by, sentAt: at, endsAt, doneBy: null },
        ],
      }));
    }
    case 'curseMarked':
      return withRound(state, ({ curses }) => ({
        curses: curses.map((c) =>
          c.id === event.curse ? { ...c, doneBy: event.done ? event.by : null } : c,
        ),
      }));
    case 'paused':
      return { ...state, paused: { by: event.by }, clock: withSpeed(state.clock, at, 0) };
    case 'resumed':
      return resumed(state, at);
    case 'speedChanged':
      return {
        ...state,
        speed: event.speed,
        clock: state.paused ? state.clock : withSpeed(state.clock, at, event.speed),
      };
  }
}

export function replay(events: Iterable<RecordedEvent>): GameState {
  let state: GameState | null = null;
  for (const event of events) state = reduce(state, event);
  if (!state) throw new Error('Das Spiel hat keine Ereignisse.');
  return state;
}

/** Das nächste Ereignis, das von selbst eintritt, und wann. */
export function nextDue({ round, clock }: GameState): RecordedEvent | null {
  if (!round) return null;
  if (round.phase === 'hiding' || round.phase === 'moving') {
    const at = whenReached(clock, round.hidingEndsAt);
    return at === null ? null : { at, event: { type: 'searchStarted' } };
  }
  const question = openQuestion(round);
  if (!question || question.late) return null;
  const at = whenReached(clock, question.answerBy);
  return at === null ? null : { at, event: { type: 'answerOverdue', question: question.id } };
}

/** Spiele aus früheren Versionen kennen manche Einstellungen noch nicht. */
function completed(settings: GameSettings): GameSettings {
  return { ...ADDED_LATER, ...settings };
}

const ADDED_LATER = {
  answerMinutes: 5,
  photoMinutes: 10,
  preview: true,
  repeat: 'more',
  refuse: true,
  swap: true,
  move: true,
  moveMinutes: 10,
  questions: {
    match: { on: true, draw: 3, keep: 1, placesOff: [], levelsOff: [], lines: true },
    measure: { on: true, draw: 3, keep: 1, placesOff: [], levelsOff: [] },
    radar: { on: true, draw: 2, keep: 1, radiiM: [500, 1000, 2000, 5000], anyRadius: true },
    thermometer: { on: true, draw: 2, keep: 1, distancesM: [1000, 5000] },
    tentacle: { on: true, draw: 4, keep: 2, circles: [] },
    photo: { on: true, draw: 1, keep: 1 },
    free: { on: true, draw: 3, keep: 1 },
  },
} satisfies Partial<GameSettings>;

function newQuestion(
  { clock, settings }: GameState,
  round: Round,
  at: number,
  asked: { topic: Topic; by: string; at: LonLat; from: LonLat | null },
): Question {
  const { topic } = asked;
  const { draw, keep } = topic.kind === 'free' ? topic : settings.questions[topic.kind];
  const minutes = topic.kind === 'photo' ? settings.photoMinutes : settings.answerMinutes;
  return {
    ...asked,
    id: `q${round.questions.length + 1}`,
    askedAt: at,
    answerBy: gameTime(clock, at) + minutes * 60_000,
    status: 'open',
    draw,
    keep,
    draws: settings.repeat === 'more' ? timesAsked(round, topic) + 1 : 1,
    late: false,
    answer: null,
    closedBy: null,
    corrections: [],
    endgame: false,
    outdated: false,
  };
}

function swapped(
  state: GameState,
  event: Extract<RecordedEvent['event'], { type: 'questionSwapped' }>,
  at: number,
): GameState {
  const closed = withQuestion(state, event.question, (_, round) => ({
    question: { status: 'swapped', closedBy: event.by },
    counted: startWatch(round.counted, gameTime(state.clock, at)),
  }));
  const { topic } = event;
  return withRound(closed, (round) => {
    const { by, at: position, from } = round.questions.find((q) => q.id === event.question)!;
    if (topic === null) return {};
    if (topic.kind === 'thermometer') {
      // Die neue Strecke müssen sie erst fahren. Der Startpunkt bleibt.
      const trip = { player: by, from: from!, startedAt: at, onlyM: topic.distanceM };
      return { trips: [...round.trips.filter((t) => t.player !== by), trip] };
    }
    const question = newQuestion(closed, round, at, { topic, by, at: position, from: null });
    return { questions: [...round.questions, question] };
  });
}

/** Was von der Runde bleibt, wenn „Gefunden“ stimmt */
function resultOf({ round, teams }: GameState): Result[] {
  const team = teams.find((t) => t.id === round?.hidingTeam);
  if (!round?.claim || !round.station || !team) return [];
  return [
    {
      round: round.number,
      team,
      timeMs: elapsed(round.counted, round.claim.at),
      bonusMinutes: null,
      station: round.station.name,
    },
  ];
}

/** Zurück in die Lobby. Eine Pause endet, und ohne Runde muss niemand mehr bestätigen. */
function withoutRound(state: GameState, at: number): GameState {
  return withoutEmptyTeams({
    ...resumed(state, at),
    round: null,
    players: state.players.map((p) => ({ ...p, team: p.request ?? p.team, request: null })),
  });
}

function resumed(state: GameState, at: number): GameState {
  if (!state.paused) return state;
  return { ...state, paused: null, clock: withSpeed(state.clock, at, state.speed) };
}

const teamOf = ({ players }: GameState, id: string) => players.find((p) => p.id === id)?.team;

function withPlayer(state: GameState, id: string, changes: Partial<Player>): GameState {
  return { ...state, players: state.players.map((p) => (p.id === id ? { ...p, ...changes } : p)) };
}

function withRound(state: GameState, change: (round: Round) => Partial<Round>): GameState {
  if (!state.round) return state;
  return { ...state, round: { ...state.round, ...change(state.round) } };
}

function withQuestion(
  state: GameState,
  id: string,
  change: (question: Question, round: Round) => { question: Partial<Question>; counted?: Stopwatch },
): GameState {
  return withRound(state, (round) => {
    const question = round.questions.find((q) => q.id === id);
    if (!question) return {};
    const { question: changes, counted = round.counted } = change(question, round);
    return {
      counted,
      questions: round.questions.map((q) => (q === question ? { ...q, ...changes } : q)),
    };
  });
}

function withoutTrip(state: GameState, player: string): GameState {
  return withRound(state, ({ trips }) => ({ trips: trips.filter((t) => t.player !== player) }));
}

/** Teams, in denen niemand mehr ist, verschwinden von selbst. */
function withoutEmptyTeams(state: GameState): GameState {
  const used = new Set(state.players.flatMap((p) => [p.team, p.request]));
  return { ...state, teams: state.teams.filter((t) => used.has(t.id)) };
}
