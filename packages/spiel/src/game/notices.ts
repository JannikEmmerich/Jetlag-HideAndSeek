import type { GameEvent } from './events.ts';
import { roleOf, type GameState } from './state.ts';

/**
 * Push-Nachrichten. Sie nennen immer nur das Ereignis und nie, was darin steht: Die Texte
 * sind fest und bekommen nichts aus dem Spielstand. Was es genau ist, zeigt die App.
 */
export interface Notice {
  /** Personen, die sie bekommen */
  to: string[];
  title: string;
  body: string;
}

type Receiver = 'hiders' | 'seekers' | 'everyone';

/**
 * `state`: der Stand vor dem Ereignis. `by`: Wer es ausgelöst hat, weiß schon Bescheid. null:
 * Eine Frist war um.
 */
export function noticeFor(event: GameEvent, state: GameState, by: string | null): Notice | null {
  const text = textFor(event, state);
  if (!text) return null;
  const [receiver, title, body] = text;
  return { to: receivers(state, receiver).filter((id) => id !== by), title, body };
}

/** Der Hinweis auf die Endphase ist kein Ereignis im Spiel. Er kommt aus den Standorten. */
export function approachNotice(state: GameState): Notice {
  return {
    to: receivers(state, 'hiders'),
    title: 'Endphase möglich',
    body: 'Die Suchenden sind da. Mehr steht in der App.',
  };
}

function textFor(
  event: GameEvent,
  { round }: GameState,
): [receiver: Receiver, title: string, body: string] | null {
  switch (event.type) {
    case 'roundStarted':
      return ['everyone', 'Die Runde beginnt', 'Die Versteckzeit läuft.'];
    case 'searchStarted':
      return round?.phase === 'moving'
        ? ['everyone', 'Der Umzug ist vorbei', 'Die Suche geht weiter.']
        : ['everyone', 'Die Versteckzeit ist um', 'Die Suche läuft.'];
    case 'questionAsked':
      return event.noPlace ? null : ['hiders', 'Neue Frage', 'Die Antwortzeit läuft.'];
    case 'answerOverdue':
      return ['hiders', 'Die Antwortzeit ist um', 'Eure Zeit steht, bis ihr antwortet.'];
    case 'questionAnswered':
      return ['seekers', 'Neue Antwort', 'Schaut in die App.'];
    case 'questionRefused':
      return ['seekers', 'Frage abgelehnt', 'Ihr könnt die nächste stellen.'];
    case 'questionSwapped':
      return ['seekers', 'Frage ausgetauscht', 'Schaut in der App, wie es weitergeht.'];
    case 'curseSent':
      return ['seekers', 'Neuer Fluch', 'Schaut in die App.'];
    case 'moveStarted':
      return ['seekers', 'Das versteckte Team zieht um', 'Bleibt stehen, bis es weitergeht.'];
    case 'endgameStarted':
      return ['seekers', 'Die Endphase läuft', 'Das versteckte Team bleibt jetzt an einem Ort.'];
    case 'endgameCancelled':
      return ['seekers', 'Doch keine Endphase', 'Die Suche läuft weiter wie vorher.'];
    case 'foundClaimed':
      return ['everyone', 'Gefunden?', 'Schaut in die App und klärt, ob das stimmt.'];
    case 'foundRejected':
      return ['everyone', 'Doch nicht gefunden', 'Die Zeit läuft weiter.'];
    case 'foundConfirmed':
      return ['everyone', 'Gefunden!', 'Die Runde ist vorbei.'];
    case 'roundAborted':
      return ['everyone', 'Runde abgebrochen', 'Schaut in die App.'];
    case 'paused':
      return ['everyone', 'Pause', 'Alle Uhren stehen.'];
    case 'resumed':
      return ['everyone', 'Weiter geht’s', 'Die Pause ist vorbei.'];
    default:
      return null;
  }
}

function receivers(state: GameState, receiver: Receiver): string[] {
  const role = receiver === 'hiders' ? 'hider' : 'seeker';
  return state.players
    .filter((p) => receiver === 'everyone' || roleOf(state, p) === role)
    .map((p) => p.id);
}
