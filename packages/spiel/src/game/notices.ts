import type { GameEvent } from './events.ts';
import type { PushMessage } from './push.ts';
import { roleOf, type GameState } from './state.ts';

/**
 * Push-Nachrichten. Sie nennen immer nur das Ereignis und nie, was darin steht: Die Texte
 * sind fest und bekommen nichts aus dem Spielstand. Was es genau ist, zeigt die App.
 */
export interface Notice extends PushMessage {
  /** Personen, die sie bekommen */
  to: string[];
}

type Receiver = 'hiders' | 'seekers' | 'everyone';

/** Was zusammengehört, hat dieselbe Kennung. So widersprechen sich zwei Nachrichten nie. */
type Tag = 'runde' | 'frage' | 'antwort' | 'fluch' | 'endphase' | 'gefunden' | 'pause';

type Text = [receiver: Receiver, tag: Tag, title: string, body: string];

/**
 * `state`: der Stand vor dem Ereignis. `by`: Wer es ausgelöst hat, weiß schon Bescheid. null:
 * Eine Frist war um.
 */
export function noticeFor(event: GameEvent, state: GameState, by: string | null): Notice | null {
  const text = textFor(event, state);
  return text && notice(state, text, by);
}

/** Der Hinweis auf die Endphase ist kein Ereignis im Spiel. Er kommt aus den Standorten. */
export function approachNotice(state: GameState): Notice {
  const body = 'Die Suchenden sind da. Mehr steht in der App.';
  return notice(state, ['hiders', 'endphase', 'Endphase möglich', body], null);
}

function notice(state: GameState, [receiver, tag, title, body]: Text, by: string | null): Notice {
  const role = receiver === 'hiders' ? 'hider' : 'seeker';
  const to = state.players
    .filter((p) => receiver === 'everyone' || roleOf(state, p) === role)
    .map((p) => p.id);
  return { to: to.filter((id) => id !== by), title, body, tag };
}

function textFor(event: GameEvent, { round }: GameState): Text | null {
  switch (event.type) {
    case 'roundStarted':
      return ['everyone', 'runde', 'Die Runde beginnt', 'Die Versteckzeit läuft.'];
    case 'searchStarted':
      return round?.phase === 'moving'
        ? ['everyone', 'runde', 'Der Umzug ist vorbei', 'Die Suche geht weiter.']
        : ['everyone', 'runde', 'Die Versteckzeit ist um', 'Die Suche läuft.'];
    case 'moveStarted':
      return ['seekers', 'runde', 'Das versteckte Team zieht um', 'Bleibt stehen, bis es weitergeht.'];
    case 'roundAborted':
      return ['everyone', 'runde', 'Runde abgebrochen', 'Schaut in die App.'];
    case 'questionAsked':
      return event.noPlace ? null : ['hiders', 'frage', 'Neue Frage', 'Die Antwortzeit läuft.'];
    case 'answerOverdue':
      return ['hiders', 'frage', 'Die Antwortzeit ist um', 'Eure Zeit steht, bis ihr antwortet.'];
    case 'questionAnswered':
      return ['seekers', 'antwort', 'Neue Antwort', 'Schaut in die App.'];
    case 'questionRefused':
      return ['seekers', 'antwort', 'Frage abgelehnt', 'Ihr könnt die nächste stellen.'];
    case 'questionSwapped':
      return ['seekers', 'antwort', 'Frage ausgetauscht', 'Wie es weitergeht, steht in der App.'];
    case 'curseSent':
      return ['seekers', 'fluch', 'Neuer Fluch', 'Schaut in die App.'];
    case 'endgameStarted':
      return ['seekers', 'endphase', 'Die Endphase läuft', 'Das versteckte Team bleibt jetzt stehen.'];
    case 'endgameCancelled':
      return ['seekers', 'endphase', 'Doch keine Endphase', 'Die Suche läuft weiter wie vorher.'];
    case 'foundClaimed':
      return ['everyone', 'gefunden', 'Gefunden?', 'Klärt in der App, ob das stimmt.'];
    case 'foundRejected':
      return ['everyone', 'gefunden', 'Doch nicht gefunden', 'Die Zeit läuft weiter.'];
    case 'foundConfirmed':
      return ['everyone', 'gefunden', 'Gefunden!', 'Die Runde ist vorbei.'];
    case 'paused':
      return ['everyone', 'pause', 'Pause', 'Alle Uhren stehen.'];
    case 'resumed':
      return ['everyone', 'pause', 'Weiter geht’s', 'Die Pause ist vorbei.'];
    default:
      return null;
  }
}
