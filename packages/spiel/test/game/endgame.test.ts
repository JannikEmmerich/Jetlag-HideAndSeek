import { describe, expect, test } from 'vitest';
import { cluesOf, type LonLat, type Topic } from '@app/spiel';
import {
  countedMinutes as counted,
  MINUTE,
  SETTINGS,
  searchingMatch,
  startedMatch,
  STATIONS,
} from '../../../../tests/helpers/match.ts';

const HERE: LonLat = [8.011, 49.011];
const radar = (km: number): Topic => ({ kind: 'radar', radiusM: km * 1000 });
const YES = { choice: 'yes' };

describe('Endphase', () => {
  test('starten kann sie nur das versteckte Team, danach sehen es alle', () => {
    const { match, anna, cem, act } = searchingMatch();
    expect(() => act(anna, { type: 'startEndgame' })).toThrow('nur das versteckte Team');
    act(cem, { type: 'startEndgame' });
    expect(match.seeker(anna).round.phase).toBe('endgame');
    expect(match.hider(cem).round.phase).toBe('endgame');
    expect(act(cem, { type: 'startEndgame' })).toEqual([]);
    match.pass(5 * MINUTE);
    expect(counted(match)).toBe(5);
  });

  test('erst in der Suchzeit und erst mit Haltestelle', () => {
    const { match, cem } = startedMatch();
    const start = () => match.act(cem, { type: 'startEndgame', round: 1 });
    expect(start).toThrow('erst, wenn die Suche läuft');
    match.pass(30 * MINUTE);
    expect(start).toThrow('zuerst seine Haltestelle wählen');
  });

  test('für die Endphase zählt, wann geantwortet wurde, nicht wann gefragt', () => {
    const { match, anna, cem, dora, act } = searchingMatch();
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    act(cem, { type: 'answer', question: 'q1', answer: YES });
    act(anna, { type: 'ask', topic: radar(2), position: HERE });
    match.pass(MINUTE);
    act(cem, { type: 'startEndgame' });
    match.pass(MINUTE);
    act(dora, { type: 'answer', question: 'q2', answer: YES });
    act(anna, { type: 'ask', topic: radar(1), position: HERE });
    // Diese Antwort tippte Dora im Funkloch, als das Team noch umherlief.
    act(dora, { type: 'answer', question: 'q3', answer: YES }, match.at - 2 * MINUTE);
    const flags = () => match.seeker(anna).round.questions.map((q) => q.endgame);
    expect(flags()).toEqual([false, true, false]);
    act(anna, { type: 'correct', question: 'q1', answer: { choice: 'no' } });
    act(anna, { type: 'correct', question: 'q2', answer: { choice: 'no' } });
    expect(flags()).toEqual([false, true, false]);
    expect(cluesOf(match.state.round!.questions).map((c) => c.endgame)).toEqual([false, true, false]);
  });

  test('ein Fehlgriff lässt sich zurücknehmen, dann zählen die Antworten wieder einzeln', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'startEndgame' });
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    act(cem, { type: 'answer', question: 'q1', answer: YES });
    expect(() => act(anna, { type: 'cancelEndgame' })).toThrow('nur das versteckte Team');
    act(cem, { type: 'cancelEndgame' });
    expect(match.seeker(anna).round).toMatchObject({
      phase: 'seeking',
      questions: [{ status: 'answered', endgame: false }],
    });
    expect(act(cem, { type: 'cancelEndgame' })).toEqual([]);
    act(anna, { type: 'ask', topic: radar(2), position: HERE });
    act(cem, { type: 'answer', question: 'q2', answer: YES });
    expect(match.state.round!.questions[1].endgame).toBe(false);
  });
});

describe('Umziehen', () => {
  test('die Zeit steht, die alte Haltestelle ist aufgedeckt, Fragen ruhen', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(anna, { type: 'startTrip', position: HERE });
    act(anna, { type: 'markStations', stations: ['n3'], excluded: true });
    match.pass(20 * MINUTE);
    act(cem, { type: 'startMove' });
    expect(act(cem, { type: 'startMove' })).toEqual([]);
    match.pass(5 * MINUTE);
    expect(counted(match)).toBe(20);
    expect(match.seeker(anna).round).toMatchObject({
      phase: 'moving',
      stationMissing: false,
      revealed: [STATIONS.n1],
      crossedOut: [],
      trips: [],
    });
    expect(match.hider(cem).round.station).toBeNull();
    const ask = () => act(anna, { type: 'ask', topic: radar(5), position: HERE });
    expect(ask).toThrow('zieht gerade um');
    expect(() => act(anna, { type: 'startTrip', position: HERE })).toThrow('zieht gerade um');
  });

  test('danach geht die Suche von selbst weiter, die neue Haltestelle bleibt geheim', () => {
    const { match, anna, cem, act } = searchingMatch();
    match.pass(20 * MINUTE);
    act(cem, { type: 'startMove' });
    match.pass(5 * MINUTE);
    const before = match.view(anna);
    match.choose(cem, 'n2');
    expect(match.view(anna)).toEqual(before);
    match.pass(SETTINGS.moveMinutes * MINUTE);
    expect(match.state.round!.phase).toBe('seeking');
    expect(counted(match)).toBe(25);
    expect(match.hider(cem).round.station).toEqual(STATIONS.n2);
    expect(JSON.stringify(match.view(anna))).not.toContain('Bahnhof');
    expect(() => match.choose(cem, 'n3')).toThrow('Eure Haltestelle steht fest.');
  });

  test('ohne neue Haltestelle steht die Zeit weiter, bis eine gewählt ist', () => {
    const { match, anna, cem, act } = searchingMatch();
    match.pass(20 * MINUTE);
    act(cem, { type: 'startMove' });
    match.pass(30 * MINUTE);
    expect(match.seeker(anna).round.stationMissing).toBe(true);
    expect(counted(match)).toBe(20);
    match.choose(cem, 'n3');
    match.pass(MINUTE);
    expect(counted(match)).toBe(21);
  });

  test('frühere Antworten bleiben im Verlauf, zählen aber nicht mehr', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    act(cem, { type: 'answer', question: 'q1', answer: YES });
    act(cem, { type: 'startMove' });
    match.choose(cem, 'n2');
    match.pass(SETTINGS.moveMinutes * MINUTE);
    const { questions } = match.seeker(anna).round;
    expect(questions).toMatchObject([{ id: 'q1', answer: YES, outdated: true }]);
    expect(cluesOf(questions)).toEqual([]);
    expect(() => act(anna, { type: 'correct', question: 'q1', answer: { choice: 'no' } })).toThrow(
      'Seit dem Umzug zählt diese Antwort nicht mehr.',
    );
    // Dieselbe Frage kostet deshalb auch nicht mehr.
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    expect(match.seeker(anna).round.questions[1]).toMatchObject({ draws: 1, outdated: false });
  });

  test('nicht bei offener Frage, nicht in Pause oder Endphase und nur, wenn es erlaubt ist', () => {
    const { match, anna, cem, act } = searchingMatch();
    const move = () => act(cem, { type: 'startMove' });
    expect(() => act(anna, { type: 'startMove' })).toThrow('nur das versteckte Team');
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    expect(move).toThrow('Beantwortet zuerst die offene Frage.');
    act(cem, { type: 'answer', question: 'q1', answer: YES });
    match.act(anna, { type: 'pause' });
    expect(move).toThrow('Gerade ist Pause');
    match.act(anna, { type: 'resume' });
    act(cem, { type: 'startEndgame' });
    expect(move).toThrow('In der Endphase könnt ihr nicht mehr umziehen.');

    const off = searchingMatch({ settings: { move: false } });
    expect(() => off.act(off.cem, { type: 'startMove' })).toThrow('ausgeschaltet');
    const early = startedMatch();
    early.match.choose(early.cem, 'n1');
    expect(() => early.match.act(early.cem, { type: 'startMove', round: 1 })).toThrow(
      'erst, wenn die Suche läuft',
    );
  });

  test('zu keiner aufgedeckten Haltestelle geht es zurück', () => {
    const { match, anna, cem, act } = searchingMatch();
    const back = () => match.choose(cem, 'n1');
    act(cem, { type: 'startMove' });
    expect(back).toThrow('Von dort seid ihr weggezogen');
    match.choose(cem, 'n2');
    match.pass(SETTINGS.moveMinutes * MINUTE);
    act(cem, { type: 'startMove' });
    expect(back).toThrow('Von dort seid ihr weggezogen');
    expect(match.seeker(anna).round.revealed).toEqual([STATIONS.n1, STATIONS.n2]);
    match.choose(cem, 'n3');
  });

  test('was vor dem Umzug im Funkloch getippt wurde, meint noch die alte Haltestelle', () => {
    const { match, cem, dora, act } = searchingMatch();
    const tapped = match.at - 10 * MINUTE;
    match.pass(MINUTE);
    act(cem, { type: 'startMove' });
    match.pass(MINUTE);
    expect(match.choose(dora, 'n2', tapped)).toEqual([]);
    expect(match.hider(cem).round.station).toBeNull();
  });

  test('eine Pause hält auch den Umzug an', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'startMove' });
    match.pass(MINUTE);
    match.act(anna, { type: 'pause' });
    match.pass(60 * MINUTE);
    expect(match.state.round!.phase).toBe('moving');
    match.act(anna, { type: 'resume' });
    match.pass((SETTINGS.moveMinutes - 1) * MINUTE);
    expect(match.state.round!.phase).toBe('seeking');
  });
});

describe('Gefunden', () => {
  const found = { type: 'claimFound' } as const;
  const yes = { type: 'answerClaim', accept: true } as const;
  const no = { type: 'answerClaim', accept: false } as const;

  test.each([
    ['die Suchenden', 'anna', 'dora', 'seeker'],
    ['das versteckte Team', 'cem', 'ben', 'hider'],
  ] as const)('melden %s, steht die Zeit sofort, und die Gegenseite bestätigt', (_, by, other, side) => {
    const { match, act, ...people } = searchingMatch();
    match.pass(20 * MINUTE);
    act(people[by], found);
    match.pass(5 * MINUTE);
    expect(match.seeker(people.ben).round.claim).toEqual({ by: people[by], side });
    // Auf den Handys steht die Uhr, ganz gleich, wie spät es inzwischen ist.
    expect(match.seeker(people.ben).round.counted).toEqual([{ from: 30 * MINUTE, to: 50 * MINUTE }]);
    expect(match.hider(people.dora).round.counted).toEqual(match.seeker(people.ben).round.counted);
    act(people[other], yes);
    expect(match.view(people.ben)).toMatchObject({
      role: 'lobby',
      results: [{ round: 1, team: { name: 'Blau' }, timeMs: 20 * MINUTE, station: 'Anger' }],
    });
  });

  test('lehnt die Gegenseite ab, läuft die Zeit weiter, als wäre nichts gewesen', () => {
    const { match, anna, cem, act } = searchingMatch();
    match.pass(20 * MINUTE);
    act(anna, found);
    match.pass(5 * MINUTE);
    act(cem, no);
    expect(match.seeker(anna).round).toMatchObject({ claim: null });
    expect(counted(match)).toBe(25);
    match.pass(3 * MINUTE);
    expect(counted(match)).toBe(28);
    expect(act(cem, no)).toEqual([]);
    expect(act(cem, yes)).toEqual([]);
  });

  test('wer es gemeldet hat, kann es zurücknehmen, aber nicht selbst bestätigen', () => {
    const { match, ben, act } = searchingMatch();
    act(ben, found);
    expect(act(ben, found)).toEqual([]);
    expect(() => act(ben, yes)).toThrow('Das muss die Gegenseite bestätigen.');
    act(ben, no);
    expect(match.state.round!.claim).toBeNull();
  });

  test('geht auf der Gegenseite kein Handy mehr, bestätigt der Host', () => {
    const { match, anna, act } = searchingMatch();
    act(anna, found);
    act(anna, yes);
    expect(match.state.results).toHaveLength(1);
  });

  test('drücken beide Seiten, ist es damit bestätigt', () => {
    const { match, ben, cem, act } = searchingMatch();
    match.pass(7 * MINUTE);
    act(ben, found);
    match.pass(MINUTE);
    act(cem, found);
    expect(match.state.results).toMatchObject([{ timeMs: 7 * MINUTE }]);
  });

  test('im Funkloch getippt zählt der Moment des Antippens, auch mit Pause dazwischen', () => {
    const { match, anna, ben, cem, act } = searchingMatch();
    match.pass(20 * MINUTE);
    const tapped = match.at;
    match.pass(3 * MINUTE);
    match.act(anna, { type: 'pause' });
    match.pass(30 * MINUTE);
    match.act(anna, { type: 'resume' });
    match.pass(3 * MINUTE);
    act(ben, found, tapped);
    act(cem, yes);
    expect(match.state.results).toMatchObject([{ timeMs: 20 * MINUTE }]);
  });

  test('auch wenn seither eine Antwortzeit abgelaufen ist und die Zeit dann stand', () => {
    const { match, ben, cem, act } = searchingMatch();
    match.pass(20 * MINUTE);
    act(ben, { type: 'ask', topic: radar(5), position: HERE });
    match.pass(2 * MINUTE);
    const tapped = match.at;
    match.pass(10 * MINUTE);
    expect(counted(match)).toBe(25);
    act(ben, found, tapped);
    expect(match.seeker(ben).round.counted).toEqual([{ from: 30 * MINUTE, to: 52 * MINUTE }]);
    act(cem, yes);
    expect(match.state.results).toMatchObject([{ timeMs: 22 * MINUTE }]);
  });

  test('solange es nicht geklärt ist, ruhen Fragen, Umzug, Endphase und Flüche', () => {
    const { match, anna, ben, cem, act } = searchingMatch();
    act(anna, { type: 'ask', topic: radar(5), position: HERE });
    act(anna, found);
    act(cem, { type: 'answer', question: 'q1', answer: YES });
    const blocked = 'Klärt zuerst, ob das versteckte Team gefunden ist.';
    expect(() => act(ben, { type: 'ask', topic: radar(2), position: HERE })).toThrow(blocked);
    expect(() => act(cem, { type: 'startMove' })).toThrow(blocked);
    expect(() => act(cem, { type: 'startEndgame' })).toThrow(blocked);
    expect(() => act(cem, { type: 'sendCurse', text: 'Halt', minutes: null })).toThrow(blocked);
    expect(match.state.round!.phase).toBe('seeking');
  });

  test('geht auch in der Endphase, aber nicht vorher, nicht beim Umzug und nicht ohne Haltestelle', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'startMove' });
    expect(() => act(anna, found)).toThrow('zieht gerade um');
    match.pass(SETTINGS.moveMinutes * MINUTE);
    expect(() => act(anna, found)).toThrow('zuerst seine Haltestelle wählen');
    match.choose(cem, 'n2');
    act(cem, { type: 'startEndgame' });
    act(anna, found);
    act(cem, yes);
    expect(match.state.results).toMatchObject([{ station: 'Bahnhof' }]);

    const early = startedMatch();
    expect(() => early.match.act(early.anna, { ...found, round: 1 })).toThrow(
      'erst, wenn die Suche läuft',
    );
  });

  test('wer noch auf ein Team wartet, redet nicht mit', () => {
    const { match, anna, act } = searchingMatch();
    const eva = match.join('Eva', { id: 't2' });
    expect(() => act(eva, found)).toThrow('Tritt zuerst einem Team bei.');
    act(anna, found);
    expect(() => act(eva, yes)).toThrow('Das muss die Gegenseite bestätigen.');
    expect(() => act(eva, no)).toThrow('Tritt zuerst einem Team bei.');
    // Mit der Runde endet auch das Warten.
    act(anna, yes);
    expect(match.state.players.find((p) => p.id === eva)).toMatchObject({ team: 't2', request: null });
  });

  test('danach läuft die Uhr wieder normal, und das nächste Team ist dran', () => {
    const { match, anna, cem, act } = searchingMatch();
    match.act(anna, { type: 'pause' });
    act(anna, found);
    act(cem, yes);
    expect(match.view(anna)).toMatchObject({ role: 'lobby', paused: null, nextTeam: 't1' });
    expect(() => act(anna, found)).toThrow('Diese Runde ist schon vorbei.');
  });
});
