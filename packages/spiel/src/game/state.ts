import type { LonLat } from '../geo.ts';
import type { Clock, Stopwatch } from './clock.ts';
import type { Question, Trip } from './questions.ts';
import type { GameSettings, GameSize } from './settings.ts';

/**
 * Der vollständige Stand eines Spiels, wie ihn nur der Server kennt. Was davon auf ein
 * Handy darf, entscheidet views.ts.
 */

export interface Team {
  id: string;
  name: string;
  /** Platz in TEAM_COLOURS */
  colour: number;
}

export interface Player {
  id: string;
  name: string;
  /** Darf Runden starten, Einstellungen ändern und Personen entfernen. */
  host: boolean;
  /** null: wartet noch auf ein Team */
  team: string | null;
  /** Das versteckte Team, in das die Person mitten in der Runde möchte */
  request: string | null;
}

export interface ChosenStation {
  id: string;
  name: string;
  position: LonLat;
}

export interface Round {
  number: number;
  hidingTeam: string;
  phase: 'hiding' | 'seeking';
  /** Ende der Versteckzeit in Spielzeit */
  hidingEndsAt: number;
  station: ChosenStation | null;
  /** Wann die Haltestelle angetippt wurde, auf der Uhr des Servers */
  stationMadeAt: number;
  /** Die Zeit, die für das versteckte Team zählt */
  counted: Stopwatch;
  /** In der Reihenfolge, in der sie gestellt wurden */
  questions: Question[];
  trips: Trip[];
  /** Haltestellen, die die Suchenden von Hand ausgeschlossen haben */
  crossedOut: string[];
}

/** Die Gebietsdaten, mit denen gespielt wird */
export interface MapVersion {
  /** Kennung der Importdaten, die sich nie ändern */
  region: string;
  /** Ändert sich, sobald der Host in der Prüfansicht etwas umstellt. */
  edits: string;
  name: string;
}

export interface GameState {
  code: string;
  map: MapVersion;
  testMode: boolean;
  size: GameSize;
  settings: GameSettings;
  clock: Clock;
  /** Tempo der Spieluhr, sobald keine Pause ist */
  speed: number;
  paused: { by: string } | null;
  teams: Team[];
  players: Player[];
  /** Zähler für neue Kennungen, damit keine zweimal vorkommt */
  playersEver: number;
  teamsEver: number;
  round: Round | null;
  roundsEver: number;
  lastHidingTeam: string | null;
}

export type Role = 'lobby' | 'waiting' | 'hider' | 'seeker';

/** Rolle einer Person oder eines Teams in der laufenden Runde */
export function roleOf(state: GameState, player: Player): Role {
  if (!state.round) return 'lobby';
  if (player.team === null) return 'waiting';
  return player.team === state.round.hidingTeam ? 'hider' : 'seeker';
}

export function membersOf(state: GameState, team: string): Player[] {
  return state.players.filter((p) => p.team === team);
}
