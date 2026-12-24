import { describe, expect, test } from 'vitest';
import {
  approachNotice,
  noticeFor,
  reduce,
  type GameState,
  type RecordedEvent,
} from '@app/spiel';
import { MINUTE, searchingMatch, SETTINGS, type Match } from '../../../../tests/helpers/match.ts';

/** Alle Nachrichten zu einem Spielverlauf: Ereignis, Personen und Text */
function noticesOf({ log }: Match) {
  let state: GameState | null = null;
  return log.flatMap((recorded: RecordedEvent) => {
    const { event } = recorded;
    const notice = state && noticeFor(event, state, 'by' in event ? event.by : null);
    state = reduce(state, recorded);
    return notice ? [{ event: event.type, ...notice }] : [];
  });
}

describe('Push-Nachrichten', () => {
  test('Fragen gehen an das versteckte Team, Antworten und Flüche an die Suchenden', () => {
    const { match, anna, ben, cem, dora, act } = searchingMatch();
    const position = [8.011, 49.011] as [number, number];
    act(anna, { type: 'ask', topic: { kind: 'free', text: 'Geheime Frage', draw: 1, keep: 1 }, position });
    act(cem, { type: 'answer', question: 'q1', answer: { text: 'Geheime Antwort' } });
    act(cem, { type: 'sendCurse', text: 'Geheimer Fluch', minutes: null });
    const notices = noticesOf(match);
    const to = (event: string) => notices.find((n) => n.event === event)?.to;
    expect(to('questionAsked')).toEqual([cem, dora]);
    expect(to('questionAnswered')).toEqual([anna, ben]);
    expect(to('curseSent')).toEqual([anna, ben]);
    expect(JSON.stringify(notices)).not.toContain('Geheim');
  });

  test('wer etwas auslöst, bekommt dazu keine Nachricht', () => {
    const { match, anna, ben, cem, dora, act } = searchingMatch();
    act(ben, { type: 'claimFound' });
    act(cem, { type: 'answerClaim', accept: false });
    const notices = noticesOf(match);
    expect(notices.find((n) => n.event === 'foundClaimed')?.to).toEqual([anna, cem, dora]);
    expect(notices.find((n) => n.event === 'foundRejected')?.to).toEqual([anna, ben, dora]);
  });

  test('Umzug und Endphase', () => {
    const { match, anna, ben, cem, act } = searchingMatch();
    act(cem, { type: 'startMove' });
    match.choose(cem, 'n2');
    match.pass(SETTINGS.moveMinutes * MINUTE);
    act(cem, { type: 'startEndgame' });
    act(cem, { type: 'cancelEndgame' });
    const last = noticesOf(match).slice(-4);
    expect(last.map((n) => n.title)).toEqual([
      'Das versteckte Team zieht um',
      'Der Umzug ist vorbei',
      'Die Endphase läuft',
      'Doch keine Endphase',
    ]);
    expect(last[0].to).toEqual([anna, ben]);
    // Welche Haltestelle gewählt ist, erfährt niemand, auch nicht, dass gewählt wurde.
    expect(noticesOf(match).some((n) => (n.event as string) === 'stationChosen')).toBe(false);
  });

  test('der Hinweis auf die Endphase geht nur an das versteckte Team', () => {
    const { match, cem, dora } = searchingMatch();
    expect(approachNotice(match.state).to).toEqual([cem, dora]);
  });
});
