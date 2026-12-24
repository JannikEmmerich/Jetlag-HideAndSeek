import type { LonLat } from '../geo.ts';
import type { Topic } from '../questions/topic.ts';
import type { Answer } from './questions.ts';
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
  /** Die Versteckzeit ist um, oder ein Umzug ist vorbei. */
  | { type: 'searchStarted' }
  | { type: 'moveStarted'; by: string }
  | { type: 'endgameStarted'; by: string }
  | { type: 'endgameCancelled'; by: string }
  /** `madeAt`: Auch wenn die Meldung erst später ankommt, endet die Zeit beim Antippen. */
  | { type: 'foundClaimed'; by: string; madeAt: number }
  | { type: 'foundRejected'; by: string }
  | { type: 'foundConfirmed'; by: string }
  /** `round`: Nummer einer gespielten Runde */
  | { type: 'bonusSet'; round: number; minutes: number; by: string }
  | { type: 'gameEnded' }
  | { type: 'tripStarted'; player: string; position: LonLat }
  | { type: 'tripCancelled'; player: string }
  | {
      type: 'questionAsked';
      topic: Topic;
      by: string;
      position: LonLat;
      /** Startpunkt der Fahrt, nur bei „wärmer oder kälter“ */
      from: LonLat | null;
      /** Es gibt keinen passenden Ort. Die Frage ist damit schon beantwortet. */
      noPlace: boolean;
    }
  /** Die Antwortzeit ist um, und die Antwort fehlt noch. */
  | { type: 'answerOverdue'; question: string }
  /** `madeAt`: Im Funkloch kommt die Antwort erst später an. */
  | { type: 'questionAnswered'; question: string; by: string; answer: Answer; madeAt: number }
  | { type: 'questionRefused'; question: string; by: string }
  /** `topic`: die ausgeloste Frage. null: Die Suchenden losen mit ihren Karten. */
  | { type: 'questionSwapped'; question: string; by: string; topic: Topic | null }
  | { type: 'answerCorrected'; question: string; by: string; answer: Answer }
  | { type: 'stationsMarked'; stations: string[]; excluded: boolean }
  | { type: 'curseSent'; by: string; text: string; photo: string | null; minutes: number | null }
  | { type: 'curseMarked'; curse: string; by: string; done: boolean }
  | { type: 'paused'; by: string }
  | { type: 'resumed' }
  | { type: 'speedChanged'; speed: number };

export interface RecordedEvent {
  /** Zeitpunkt auf der Uhr des Servers */
  at: number;
  event: GameEvent;
}
