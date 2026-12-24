import { gameTime, startClock, whenReached, withSpeed } from './clock.ts';
import type { RecordedEvent } from './events.ts';
import type { GameState, Player, Round } from './state.ts';

/** Spielt Ereignisse ab. Gleiche Ereignisse ergeben immer denselben Stand. */
export function reduce(state: GameState | null, recorded: RecordedEvent): GameState {
  const { at, event } = recorded;
  if (event.type === 'gameCreated') {
    return {
      code: event.code,
      map: event.map,
      testMode: event.testMode,
      size: event.size,
      settings: event.settings,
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
      return withoutEmptyTeams({
        ...state,
        players: state.players.filter((p) => p.id !== event.player),
      });
    case 'hostAdded':
      return withPlayer(state, event.player, { host: true });
    case 'teamAdded':
      return { ...state, teams: [...state.teams, event.team], teamsEver: state.teamsEver + 1 };
    case 'teamRenamed':
      return {
        ...state,
        teams: state.teams.map((t) =>
          t.id === event.team ? { ...t, name: event.name, colour: event.colour } : t,
        ),
      };
    case 'teamJoined':
      return withoutEmptyTeams(
        withPlayer(state, event.player, { team: event.team, request: null }),
      );
    case 'teamRequested':
      return withPlayer(state, event.player, { request: event.team });
    case 'requestRefused':
      return withPlayer(state, event.player, { request: null });
    case 'settingsChanged':
      return { ...state, size: event.size, settings: event.settings };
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
          counted: { done: 0, since: null },
        },
        roundsEver: state.roundsEver + 1,
        lastHidingTeam: event.team,
      };
    case 'roundAborted':
      return {
        ...resumed(state, at),
        round: null,
        // Ohne Runde muss niemand mehr bestätigen.
        players: state.players.map((p) => ({ ...p, team: p.request ?? p.team, request: null })),
      };
    case 'stationChosen':
      return withRound(state, (round) => ({
        station: event.station,
        stationMadeAt: event.madeAt,
        // Kommt die erste Wahl zu spät, zählt die Zeit ab dem Antippen.
        counted:
          round.phase === 'seeking' && round.station === null
            ? {
                ...round.counted,
                since: Math.max(round.hidingEndsAt, gameTime(state.clock, event.madeAt)),
              }
            : round.counted,
      }));
    case 'searchStarted':
      return withRound(state, (round) => ({
        phase: 'seeking',
        counted: { done: 0, since: round.station ? round.hidingEndsAt : null },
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
export function nextDue(state: GameState): RecordedEvent | null {
  if (state.round?.phase === 'hiding') {
    const at = whenReached(state.clock, state.round.hidingEndsAt);
    if (at !== null) return { at, event: { type: 'searchStarted' } };
  }
  return null;
}

function resumed(state: GameState, at: number): GameState {
  if (!state.paused) return state;
  return { ...state, paused: null, clock: withSpeed(state.clock, at, state.speed) };
}

function withPlayer(state: GameState, id: string, changes: Partial<Player>): GameState {
  return { ...state, players: state.players.map((p) => (p.id === id ? { ...p, ...changes } : p)) };
}

function withRound(state: GameState, change: (round: Round) => Partial<Round>): GameState {
  if (!state.round) return state;
  return { ...state, round: { ...state.round, ...change(state.round) } };
}

/** Teams, in denen niemand mehr ist, verschwinden von selbst. */
function withoutEmptyTeams(state: GameState): GameState {
  const used = new Set(state.players.flatMap((p) => [p.team, p.request]));
  return { ...state, teams: state.teams.filter((t) => used.has(t.id)) };
}
