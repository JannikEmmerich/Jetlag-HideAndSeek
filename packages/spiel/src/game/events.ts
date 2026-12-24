import type { GameSettings, GameSize } from './settings.ts';
import type { ChosenStation, MapVersion, Team } from './state.ts';

/**
 * Alles, was in einem Spiel passieren kann. Der Server speichert nur diese Ereignisse,
 * der Stand ergibt sich durch Abspielen. Gespeicherte Ereignisse behalten ihre Form:
 * Neue Felder brauchen einen Ersatzwert in reduce.ts.
 */
export type GameEvent =
  | {
      type: 'gameCreated';
      code: string;
      map: MapVersion;
      testMode: boolean;
      size: GameSize;
      settings: GameSettings;
    }
  | {
      type: 'playerJoined';
      id: string;
      name: string;
      host: boolean;
      team: string | null;
      request: string | null;
    }
  | { type: 'playerRenamed'; player: string; name: string }
  | { type: 'playerLeft'; player: string }
  | { type: 'hostAdded'; player: string }
  | { type: 'teamAdded'; team: Team }
  | { type: 'teamRenamed'; team: string; name: string; colour: number }
  | { type: 'teamJoined'; player: string; team: string }
  | { type: 'teamRequested'; player: string; team: string }
  | { type: 'requestRefused'; player: string }
  | { type: 'settingsChanged'; size: GameSize; settings: GameSettings }
  | { type: 'roundStarted'; team: string; map: MapVersion }
  | { type: 'roundAborted' }
  /** `madeAt`: wann die Person getippt hat. Im Funkloch kommt die Wahl erst später an. */
  | { type: 'stationChosen'; station: ChosenStation; madeAt: number }
  | { type: 'searchStarted' }
  | { type: 'paused'; by: string }
  | { type: 'resumed' }
  | { type: 'speedChanged'; speed: number };

export interface RecordedEvent {
  /** Zeitpunkt auf der Uhr des Servers */
  at: number;
  event: GameEvent;
}
