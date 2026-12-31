import { describe, expect, test } from 'vitest';
import {
  cluesOf,
  givesCards,
  Narrowing,
  replay,
  type Action,
  type Answer,
  type GameSettings,
  type LonLat,
  type PhotoAction,
  type Question,
  type RecordedEvent,
  type Topic,
} from '@app/spiel';
import {
  countedMinutes as counted,
  MINUTE,
  SETTINGS,
  startedMatch,
  type Match,
  type MatchOptions,
} from '../../../../tests/helpers/match.ts';
import { kmNorth, rowWorld } from '../../../../tests/helpers/world.ts';

const world = rowWorld();

type Given = Exclude<Answer, { none: true }>;

/** Elf Haltestellen in einer Reihe. Das versteckte Team sitzt bei 5 km, die Suche läuft. */
function searching(options: MatchOptions = {}) {
  const started = startedMatch({ world, ...options });
  const { match, cem } = started;
  match.choose(cem, 'n105');
  match.pass(30 * MINUTE);
  const round = 1;
  return {
    ...started,
    ask: (player: string, topic: Topic, position: LonLat = kmNorth(0)) =>
      match.act(player, { type: 'ask', round, topic, position }),
    answer: (player: string, question: string, answer: Given, madeAt?: number) =>
      match.act(player, { type: 'answer', round, question, answer } as Action | PhotoAction, madeAt),
    refuse: (player: string, question: string) =>
      match.act(player, { type: 'refuse', round, question }),
    swap: (player: string, question: string) => match.act(player, { type: 'swap', round, question }),
    correct: (player: string, question: string, answer: Given) =>
      match.act(player, { type: 'correct', round, question, answer } as Action | PhotoAction),
    startTrip: (player: string, position: LonLat) =>
      match.act(player, { type: 'startTrip', round, position }),
    mark: (player: string, stations: string[], excluded = true) =>
      match.act(player, { type: 'markStations', round, stations, excluded }),
  };
}

const withQuestions = (changes: Partial<GameSettings['questions']>): MatchOptions => ({
  settings: { questions: { ...SETTINGS.questions, ...changes } },
});

const radar = (km: number): Topic => ({ kind: 'radar', radiusM: km * 1000 });
const PARK: Topic = { kind: 'match', place: 'park' };
const TREE: Topic = { kind: 'photo', text: 'Der höchste Baum' };

const last = (match: Match): Question => match.state.round!.questions.at(-1)!;

describe('Frage stellen', () => {
  test('beide Seiten sehen die offene Frage mit Standort und Frist', () => {
    const { match, ben, cem, ask } = searching();
    ask(ben, radar(5), kmNorth(3));
    const { questions } = match.seeker(ben).round;
    expect(questions).toEqual(match.hider(cem).round.questions);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      id: 'q1',
      topic: radar(5),
      by: ben,
      at: kmNorth(3),
      status: 'open',
      answer: null,
      answerBy: 35 * MINUTE,
    });
  });

  test('nur Suchende, nur in der Suchzeit, nicht in der Pause', () => {
    const { match, anna, ben, cem, ask } = searching();
    expect(() => ask(cem, radar(5))).toThrow('nur die Suchenden');
    match.act(ben, { type: 'pause' });
    expect(() => ask(ben, radar(5))).toThrow('Gerade ist Pause');
    match.act(ben, { type: 'resume' });
    ask(ben, radar(5));

    match.act(anna, { type: 'abortRound' });
    expect(() => ask(ben, radar(5))).toThrow('Diese Runde ist schon vorbei.');
    match.act(anna, { type: 'startRound', team: 't1' });
    const early = { type: 'ask', round: 2, topic: radar(5), position: kmNorth(0) } as const;
    expect(() => match.act(cem, early)).toThrow('erst, wenn die Suche läuft');
  });

  test('solange keine Haltestelle gewählt ist, gibt es keine Fragen', () => {
    const { match, ben } = startedMatch({ world });
    match.pass(40 * MINUTE);
    const ask = { type: 'ask', round: 1, topic: radar(5), position: kmNorth(0) } as const;
    expect(() => match.act(ben, ask)).toThrow('zuerst seine Haltestelle wählen');
  });

  test('es ist immer nur eine Frage offen', () => {
    const { match, anna, ben, cem, ask, answer } = searching();
    ask(ben, radar(5));
    expect(() => ask(anna, PARK)).toThrow('Ben hat schon gefragt');
    answer(cem, 'q1', { choice: 'yes' });
    ask(anna, PARK);
    expect(match.state.round!.questions.map((q) => q.status)).toEqual(['answered', 'open']);
  });

  test.each<[string, Topic, MatchOptions]>([
    ['Frageart ausgeschaltet', PARK, withQuestions({ match: { ...SETTINGS.questions.match, on: false } })],
    [
      'Ortstyp ausgeschaltet',
      PARK,
      withQuestions({ match: { ...SETTINGS.questions.match, placesOff: ['park'] } }),
    ],
    [
      'Grenze ausgeschaltet',
      { kind: 'measure', level: 'kreis' },
      withQuestions({ measure: { ...SETTINGS.questions.measure, levelsOff: ['kreis'] } }),
    ],
    [
      'Linien ausgeschaltet',
      { kind: 'match', line: 'r1/1', variant: 'r11' },
      withQuestions({ match: { ...SETTINGS.questions.match, lines: false } }),
    ],
    [
      'Radius, der nicht zur Wahl steht',
      radar(3),
      withQuestions({ radar: { ...SETTINGS.questions.radar, anyRadius: false } }),
    ],
    ['Umkreis, der nicht zur Wahl steht', { kind: 'tentacle', place: 'museum', radiusM: 2000 }, {}],
    ['unbekannter Ortstyp', { kind: 'match', place: 'burg' }, {}],
    ['Ortstyp ohne einen einzigen Ort', { kind: 'match', place: 'zoo' }, {}],
    ['Fluss bei „gleich oder anders?“', { kind: 'match', place: 'fluss' }, {}],
    ['unbekannte Grenze', { kind: 'measure', level: 'bezirk' }, {}],
    ['Linie, die nicht mitspielt', { kind: 'match', line: 'r9/9', variant: 'r91' }, {}],
    ['unbekannte Fahrt', { kind: 'match', line: 'r1/1', variant: 'r99' }, {}],
    ['selbst gewählter Ort, den es nicht gibt', { kind: 'match', place: 'park', own: 'w99' }, {}],
    ['selbst gewählter Ort eines anderen Typs', { kind: 'measure', place: 'park', own: 'w3' }, {}],
    ['selbst gewähltes Gebiet einer anderen Ebene', { kind: 'match', level: 'gemeinde', own: 'r3' }, {}],
  ])('%s: die Frage gibt es nicht', (_name, topic, options) => {
    const { ben, ask } = searching(options);
    expect(() => ask(ben, topic)).toThrow('Diese Frage gibt es in eurem Spiel nicht.');
  });

  test('stimmt die Vorauswahl nicht, zählt für beide Seiten, was die Suchenden nehmen', () => {
    const { match, ben, cem, ask, answer } = searching();
    const topic: Topic = { kind: 'match', level: 'gemeinde', own: 'r2' };
    ask(ben, topic, kmNorth(1));
    expect(match.hider(cem).round.questions[0]).toMatchObject({ topic, at: kmNorth(1) });
    expect(match.seeker(ben).round.questions[0].topic).toEqual(topic);
    answer(cem, 'q1', { choice: 'yes' });
    // Norddorf reicht von 5 bis 8 km, die Zonen haben 400 m Radius.
    const { stations } = new Narrowing(world, 400).remaining(cluesOf(match.state.round!.questions));
    expect(stations).toEqual(['n105', 'n106', 'n107', 'n108']);
  });

  test('gibt es keinen passenden Ort, ist die Frage beantwortet, und es gibt Karten', () => {
    const circles = [{ radiusM: 1000, places: ['museum'] }];
    const { match, anna, ben, ask } = searching(
      withQuestions({ tentacle: { ...SETTINGS.questions.tentacle, circles } }),
    );
    ask(ben, { kind: 'tentacle', place: 'museum', radiusM: 1000 }, kmNorth(5));
    const question = last(match);
    expect(question).toMatchObject({ status: 'answered', answer: { none: true }, draw: 4, keep: 2 });
    expect(givesCards(question)).toBe(true);
    expect(cluesOf([question])).toEqual([]);
    ask(anna, PARK);
  });

  test('mehr als 300 gehen in einer Runde nicht, auch nicht durch Austauschen', () => {
    const { match, ben, cem, ask, answer, swap } = searching();
    const tooMany = 'Mehr als 300 Fragen gehen in einer Runde nicht.';
    ask(ben, radar(5));
    while (match.state.round!.questions.length < 300) swap(cem, last(match).id);
    expect(() => swap(cem, 'q300')).toThrow(tooMany);
    answer(cem, 'q300', { choice: 'yes' });
    expect(() => ask(ben, radar(5))).toThrow(tooMany);
  });
});

describe('Karten', () => {
  test('jede Frageart bringt ihre eigenen', () => {
    const { match, ben, cem, ask, answer } = searching();
    const cards = () => [last(match).draw, last(match).keep, last(match).draws];
    ask(ben, PARK);
    expect(cards()).toEqual([3, 1, 1]);
    answer(cem, 'q1', { choice: 'yes' });
    ask(ben, TREE);
    expect(cards()).toEqual([1, 1, 1]);
    answer(cem, 'q2', { photo: null });
    ask(ben, { kind: 'free', text: 'Wie viele Buchstaben hat der Name?', draw: 5, keep: 2 });
    expect(cards()).toEqual([5, 2, 1]);
  });

  test('dieselbe Frage noch einmal: Das versteckte Team zieht zweimal, dann dreimal', () => {
    const { match, ben, cem, ask, answer } = searching();
    const draws = (topic: Topic, position: LonLat) => {
      ask(ben, topic, position);
      answer(cem, last(match).id, { choice: 'yes' });
      return last(match).draws;
    };
    expect(draws(radar(5), kmNorth(0))).toBe(1);
    // Ein anderer Standort macht noch keine neue Frage, ein anderer Radius schon.
    expect(draws(radar(5), kmNorth(9))).toBe(2);
    expect(draws(radar(8), kmNorth(0))).toBe(1);
    expect(draws(radar(5), kmNorth(4))).toBe(3);
    // Mit einem anderen eigenen Ort bleibt es dieselbe Frage.
    expect(draws(PARK, kmNorth(1))).toBe(1);
    expect(draws({ ...PARK, own: 'w2' }, kmNorth(1))).toBe(2);
    // Bei Linien ist es egal, um welche es geht.
    expect(draws({ kind: 'match', line: 'r1/1', variant: 'r11' }, kmNorth(0))).toBe(1);
    expect(draws({ kind: 'match', line: 'r2/2', variant: 'r21' }, kmNorth(0))).toBe(2);
  });

  test('umstellbar auf „gleicher Preis“ und „verboten“', () => {
    const same = searching({ settings: { repeat: 'same' } });
    const forbidden = searching({ settings: { repeat: 'forbidden' } });
    for (const { ben, cem, ask, refuse, answer } of [same, forbidden]) {
      ask(ben, radar(5));
      refuse(cem, 'q1');
      ask(ben, PARK);
      answer(cem, 'q2', { choice: 'yes' });
    }
    same.ask(same.ben, radar(5));
    expect(last(same.match).draws).toBe(1);
    // Auch eine abgelehnte Frage gilt als gestellt.
    expect(() => forbidden.ask(forbidden.ben, radar(5))).toThrow('schon gefragt');
    forbidden.ask(forbidden.ben, radar(8));
  });
});

describe('Wärmer oder kälter', () => {
  const warmer = (km: number): Topic => ({ kind: 'thermometer', distanceM: km * 1000 });

  test('vom Startpunkt zum Ziel, dazwischen sind andere Fragen erlaubt', () => {
    const { match, anna, ben, cem, ask, answer, startTrip } = searching();
    startTrip(ben, kmNorth(0));
    expect(match.hider(cem).round.trips).toEqual([
      { player: ben, from: kmNorth(0), startedAt: match.at, onlyM: null },
    ]);
    expect(match.seeker(anna).round.trips).toEqual(match.hider(cem).round.trips);
    ask(anna, radar(5));
    answer(cem, 'q1', { choice: 'yes' });

    expect(() => ask(ben, warmer(1), kmNorth(0.9))).toThrow('noch nicht weit genug');
    expect(() => ask(anna, warmer(1), kmNorth(3))).toThrow('zuerst einen Startpunkt');
    ask(ben, warmer(1), kmNorth(3));
    expect(last(match)).toMatchObject({ from: kmNorth(0), at: kmNorth(3), draw: 2, keep: 1 });
    expect(match.state.round!.trips).toEqual([]);
    expect(() => ask(ben, warmer(1), kmNorth(3))).toThrow('Ben hat schon gefragt');
  });

  test('sind Suchende unsichtbar, erfährt das versteckte Team den Start erst mit der Frage', () => {
    const { match, anna, ben, cem, ask, startTrip } = searching({
      settings: { seekersVisible: false },
    });
    startTrip(ben, kmNorth(0));
    expect(match.hider(cem).round.trips).toEqual([]);
    expect(match.seeker(anna).round.trips).toHaveLength(1);
    ask(ben, warmer(1), kmNorth(3));
    expect(match.hider(cem).round.questions[0].from).toEqual(kmNorth(0));
  });

  test('ein neuer Startpunkt ersetzt den alten, abbrechen geht auch', () => {
    const { match, ben, startTrip } = searching();
    const cancel = () => match.act(ben, { type: 'cancelTrip', round: 1 });
    startTrip(ben, kmNorth(0));
    startTrip(ben, kmNorth(4));
    expect(match.state.round!.trips.map((t) => t.from)).toEqual([kmNorth(4)]);
    expect(cancel()).toHaveLength(1);
    expect(cancel()).toEqual([]);
    expect(match.state.round!.trips).toEqual([]);
  });

  test('wer geht oder ins versteckte Team wechselt, nimmt seinen Startpunkt mit', () => {
    const { match, anna, ben, cem, startTrip } = searching();
    startTrip(anna, kmNorth(1));
    startTrip(ben, kmNorth(2));
    match.act(ben, { type: 'joinTeam', team: 't2' });
    expect(match.state.round!.trips).toHaveLength(2);
    match.act(cem, { type: 'answerRequest', player: ben, accept: true });
    expect(match.state.round!.trips.map((t) => t.player)).toEqual([anna]);
    const eva = match.join('Eva', { id: 't1' });
    startTrip(eva, kmNorth(3));
    match.act(eva, { type: 'leave' });
    expect(match.state.round!.trips.map((t) => t.player)).toEqual([anna]);
  });

  test('ist die Frageart aus, gibt es auch keinen Startpunkt', () => {
    const { ben, startTrip } = searching(
      withQuestions({ thermometer: { ...SETTINGS.questions.thermometer, on: false } }),
    );
    expect(() => startTrip(ben, kmNorth(0))).toThrow('gibt es in eurem Spiel nicht');
  });
});

describe('Antworten', () => {
  test('nur das versteckte Team, und nur passend zur Frage', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, radar(5));
    expect(() => answer(ben, 'q1', { choice: 'yes' })).toThrow('nur das versteckte Team');
    for (const wrong of [{ choice: 'outside' }, { choice: 'w3' }, { text: 'Ja' }, { photo: null }]) {
      expect(() => answer(cem, 'q1', wrong)).toThrow('passt nicht zur Frage');
    }
    expect(() => answer(cem, 'q2', { choice: 'yes' })).toThrow('gibt es nicht');
    answer(cem, 'q1', { choice: 'yes' });
    expect(last(match)).toMatchObject({ status: 'answered', answer: { choice: 'yes' }, closedBy: cem });
    expect(givesCards(last(match))).toBe(true);
  });

  test('antworten zwei gleichzeitig, gilt die erste Antwort', () => {
    const { ben, cem, dora, ask, answer } = searching();
    ask(ben, radar(5));
    answer(cem, 'q1', { choice: 'yes' });
    expect(answer(dora, 'q1', { choice: 'yes' })).toEqual([]);
    expect(() => answer(dora, 'q1', { choice: 'no' })).toThrow('schon beantwortet');
  });

  test('beim Tentakel ist die Antwort einer der Orte im Umkreis oder „außerhalb“', () => {
    const circles = [{ radiusM: 4000, places: ['museum'] }];
    const { match, ben, cem, ask, answer } = searching(
      withQuestions({ tentacle: { ...SETTINGS.questions.tentacle, circles } }),
    );
    ask(ben, { kind: 'tentacle', place: 'museum', radiusM: 4000 }, kmNorth(3));
    expect(() => answer(cem, 'q1', { choice: 'w4' })).toThrow('passt nicht');
    answer(cem, 'q1', { choice: 'w3' });
    expect(last(match).answer).toEqual({ choice: 'w3' });
  });

  test('für ein Foto ist mehr Zeit, und „geht nicht“ ist auch eine Antwort', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, TREE);
    expect(last(match).answerBy).toBe(40 * MINUTE);
    expect(() => answer(cem, 'q1', { text: 'Hier ist keiner' })).toThrow('passt nicht zur Frage');
    answer(cem, 'q1', { photo: 'erstes' });
    ask(ben, { kind: 'photo', text: 'Ein Straßenschild' });
    answer(cem, 'q2', { photo: null });
    expect(givesCards(last(match))).toBe(true);
  });

  test('auf eine freie Frage gibt es Text', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, { kind: 'free', text: 'Wie hoch liegt ihr?', draw: 3, keep: 1 });
    answer(cem, 'q1', { text: '118 m' });
    expect(last(match).answer).toEqual({ text: '118 m' });
    expect(cluesOf(match.state.round!.questions)).toEqual([]);
  });

  test('aus den Antworten folgt, welche Haltestellen möglich bleiben', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, radar(5), kmNorth(0));
    answer(cem, 'q1', { choice: 'yes' });
    ask(ben, PARK, kmNorth(9));
    answer(cem, 'q2', { choice: 'yes' });
    const clues = cluesOf(match.seeker(ben).round.questions);
    expect(new Narrowing(world, 400).remaining(clues).stations).toEqual(['n105']);
  });
});

describe('Antwortzeit', () => {
  test('nach fünf Minuten steht die Suchzeit still, bis die Antwort da ist. Karten gibt es keine', () => {
    const { match, ben, cem, ask, answer } = searching();
    match.pass(10 * MINUTE);
    ask(ben, radar(5));
    match.pass(5 * MINUTE - 1);
    expect(last(match).late).toBe(false);
    match.pass(1);
    expect(last(match)).toMatchObject({ status: 'open', late: true });
    match.pass(7 * MINUTE);
    expect(counted(match)).toBe(15);
    answer(cem, 'q1', { choice: 'yes' });
    expect(givesCards(last(match))).toBe(false);
    match.pass(2 * MINUTE);
    expect(counted(match)).toBe(17);
  });

  test('eine Pause hält auch die Antwortzeit an', () => {
    const { match, ben, ask } = searching();
    ask(ben, radar(5));
    match.pass(4 * MINUTE);
    match.act(ben, { type: 'pause' });
    match.pass(60 * MINUTE);
    expect(last(match).late).toBe(false);
    match.act(ben, { type: 'resume' });
    match.pass(MINUTE);
    expect(last(match).late).toBe(true);
    expect(counted(match)).toBe(5);
  });

  test('fällt der Server aus, zählt trotzdem nur die Zeit bis zum Ablauf', () => {
    const { match, ben, ask } = searching();
    ask(ben, TREE);
    match.pass(90 * MINUTE);
    expect(counted(match)).toBe(10);
  });

  test('rechtzeitig im Funkloch geantwortet: Es ist, als wäre die Antwort gleich angekommen', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, radar(5));
    match.pass(3 * MINUTE);
    const madeAt = match.at;
    match.pass(9 * MINUTE);
    expect(counted(match)).toBe(5);
    answer(cem, 'q1', { choice: 'yes' }, madeAt);
    expect(counted(match)).toBe(12);
    expect(last(match).late).toBe(false);
    expect(givesCards(last(match))).toBe(true);
  });

  test('zu spät im Funkloch geantwortet: Die Zeit läuft erst weiter, wenn die Antwort ankommt', () => {
    const { match, ben, cem, ask, answer } = searching();
    ask(ben, radar(5));
    match.pass(6 * MINUTE);
    const madeAt = match.at;
    match.pass(4 * MINUTE);
    answer(cem, 'q1', { choice: 'yes' }, madeAt);
    match.pass(MINUTE);
    expect(counted(match)).toBe(6);
    expect(givesCards(last(match))).toBe(false);
  });

  test('auch nach dem Ablehnen und Austauschen läuft die Zeit weiter', () => {
    for (const how of ['refuse', 'swap'] as const) {
      const game = searching();
      game.ask(game.ben, radar(5));
      game.match.pass(20 * MINUTE);
      game[how](game.cem, 'q1');
      game.match.pass(MINUTE);
      expect(counted(game.match)).toBe(6);
    }
  });
});

describe('Ablehnen und Austauschen', () => {
  test('abgelehnt: keine Antwort, keine Karten', () => {
    const { match, ben, cem, ask, refuse, answer } = searching();
    ask(ben, radar(5));
    expect(() => refuse(ben, 'q1')).toThrow('nur das versteckte Team');
    refuse(cem, 'q1');
    expect(last(match)).toMatchObject({ status: 'refused', answer: null, closedBy: cem });
    expect(givesCards(last(match))).toBe(false);
    expect(refuse(cem, 'q1')).toEqual([]);
    expect(() => answer(cem, 'q1', { choice: 'yes' })).toThrow('schon abgelehnt');
  });

  test('beides lässt sich ausschalten', () => {
    const { ben, cem, ask, refuse, swap } = searching({ settings: { refuse: false, swap: false } });
    ask(ben, radar(5));
    expect(() => refuse(cem, 'q1')).toThrow('Ablehnen ist in diesem Spiel ausgeschaltet');
    expect(() => swap(cem, 'q1')).toThrow('Austauschen ist in diesem Spiel ausgeschaltet');
  });

  test('ausgetauscht: gleiche Art, gleicher Standort, neue Frist', () => {
    const { match, ben, cem, ask, swap } = searching();
    ask(ben, radar(5), kmNorth(3));
    match.pass(3 * MINUTE);
    match.draws = (count) => {
      expect(count).toBe(SETTINGS.questions.radar.radiiM.length - 1);
      return 0;
    };
    swap(cem, 'q1');
    expect(match.state.round!.questions).toMatchObject([
      { id: 'q1', status: 'swapped', closedBy: cem },
      { id: 'q2', status: 'open', topic: radar(0.5), by: ben, at: kmNorth(3), answerBy: 38 * MINUTE },
    ]);
    // Die ursprüngliche Frage gilt nicht als gestellt und kostet später nicht mehr.
    match.act(cem, { type: 'answer', round: 1, question: 'q2', answer: { choice: 'no' } });
    ask(ben, radar(5));
    expect(last(match).draws).toBe(1);
  });

  test('ausgelost wird nur, was es hier gibt und noch nicht dran war', () => {
    const { match, ben, cem, ask, answer, swap } = searching();
    const possible = () => {
      const found: Topic[] = [];
      for (let i = 0, count = 1; i < count; i++) {
        match.draws = (n) => ((count = n), i);
        const before = match.state;
        swap(cem, last(match).id);
        found.push(last(match).topic);
        match.state = before;
      }
      return found;
    };
    ask(ben, { kind: 'match', line: 'r1/1', variant: 'r11' }, kmNorth(3));
    expect(possible()).toEqual([
      PARK,
      { kind: 'match', place: 'museum' },
      { kind: 'match', place: 'kino' },
      { kind: 'match', level: 'gemeinde' },
      { kind: 'match', level: 'kreis' },
    ]);
    answer(cem, 'q1', { choice: 'yes' });
    ask(ben, PARK, kmNorth(3));
    answer(cem, 'q2', { choice: 'yes' });
    ask(ben, { kind: 'match', place: 'kino' }, kmNorth(3));
    expect(possible()).toEqual([
      { kind: 'match', place: 'museum' },
      { kind: 'match', level: 'gemeinde' },
      { kind: 'match', level: 'kreis' },
    ]);
  });

  test('mit einem anderen eigenen Ort bleibt es dieselbe Frage, sie wird nicht ausgelost', () => {
    const { match, ben, cem, ask, swap } = searching();
    ask(ben, { ...PARK, own: 'w2' }, kmNorth(3));
    swap(cem, 'q1');
    expect(last(match).topic).toEqual({ kind: 'match', place: 'museum' });
  });

  test('ist keine andere Frage übrig, bleibt die alte offen', () => {
    const { match, ben, cem, ask, swap } = searching(
      withQuestions({ radar: { ...SETTINGS.questions.radar, radiiM: [5000] } }),
    );
    ask(ben, radar(5));
    expect(() => swap(cem, 'q1')).toThrow('keine andere Frage dieser Art');
    expect(last(match).status).toBe('open');
  });

  test('beim Thermometer bleibt der Startpunkt, und die neue Strecke ist vorgegeben', () => {
    const { match, ben, cem, ask, swap, startTrip } = searching();
    startTrip(ben, kmNorth(0));
    ask(ben, { kind: 'thermometer', distanceM: 1000 }, kmNorth(2));
    swap(cem, 'q1');
    expect(last(match).status).toBe('swapped');
    expect(match.state.round!.trips).toEqual([
      { player: ben, from: kmNorth(0), startedAt: match.at, onlyM: 5000 },
    ]);
    expect(() => ask(ben, { kind: 'thermometer', distanceM: 1000 }, kmNorth(2))).toThrow(
      'eine andere Strecke ausgelost',
    );
    ask(ben, { kind: 'thermometer', distanceM: 5000 }, kmNorth(6));
    expect(last(match)).toMatchObject({ status: 'open', from: kmNorth(0), at: kmNorth(6) });
  });

  test('ist die Person weg, die gefahren ist, bleibt vom Thermometer nichts übrig', () => {
    const { match, ben, cem, ask, swap, startTrip } = searching();
    startTrip(ben, kmNorth(0));
    ask(ben, { kind: 'thermometer', distanceM: 1000 }, kmNorth(2));
    match.act(ben, { type: 'leave' });
    swap(cem, 'q1');
    expect(match.state.round).toMatchObject({ questions: [{ status: 'swapped' }], trips: [] });
  });

  test('bei Foto und freier Frage lost ihr mit euren Karten', () => {
    const { match, ben, cem, ask, swap } = searching();
    ask(ben, TREE);
    swap(cem, 'q1');
    expect(match.state.round!.questions).toMatchObject([{ status: 'swapped' }]);
    ask(ben, { kind: 'photo', text: 'Eine Brücke' });
    expect(last(match).status).toBe('open');
  });
});

describe('Antwort korrigieren', () => {
  test('dürfen beide Seiten, und alle sehen, wer was geändert hat', () => {
    const { match, ben, cem, ask, answer, correct } = searching();
    ask(ben, radar(5));
    expect(() => correct(ben, 'q1', { choice: 'no' })).toThrow('nichts zu ändern');
    answer(cem, 'q1', { choice: 'yes' });
    match.pass(MINUTE);
    correct(ben, 'q1', { choice: 'no' });
    correct(cem, 'q1', { choice: 'yes' });
    expect(correct(cem, 'q1', { choice: 'yes' })).toEqual([]);
    const [question] = match.seeker(ben).round.questions;
    expect(question.answer).toEqual({ choice: 'yes' });
    expect(question.corrections).toEqual([
      { by: ben, at: match.at, before: { choice: 'yes' } },
      { by: cem, at: match.at, before: { choice: 'no' } },
    ]);
    expect(() => correct(ben, 'q1', { choice: 'w3' })).toThrow('passt nicht zur Frage');
  });

  test('ein Foto ersetzt nur das versteckte Team, und das alte ist nicht mehr zu sehen', () => {
    const { match, ben, cem, ask, answer, correct } = searching();
    ask(ben, TREE);
    answer(cem, 'q1', { photo: 'erstes' });
    expect(() => correct(ben, 'q1', { photo: null })).toThrow('nur das versteckte Team');
    correct(cem, 'q1', { photo: 'zweites' });
    expect(last(match).answer).toEqual({ photo: 'zweites' });
    expect(JSON.stringify(match.view(ben))).not.toContain('erstes');
  });

  test('nach vielen Änderungen stehen nur die letzten 20 im Verlauf', () => {
    const { match, ben, cem, ask, answer, correct } = searching();
    ask(ben, radar(5));
    answer(cem, 'q1', { choice: 'yes' });
    for (let i = 0; i < 25; i++) {
      match.pass(MINUTE);
      correct(ben, 'q1', { choice: i % 2 === 0 ? 'no' : 'yes' });
    }
    const { answer: now, corrections } = last(match);
    expect(now).toEqual({ choice: 'no' });
    expect(corrections).toHaveLength(20);
    expect(corrections.at(-1)).toEqual({ by: ben, at: match.at, before: { choice: 'yes' } });
  });

  test('ohne Antwort gibt es nichts zu korrigieren', () => {
    const { ben, cem, ask, refuse, correct } = searching();
    ask(ben, radar(5));
    refuse(cem, 'q1');
    expect(() => correct(cem, 'q1', { choice: 'yes' })).toThrow('nichts zu ändern');
  });
});

describe('Haltestellen von Hand ausschließen', () => {
  test('machen die Suchenden, und das versteckte Team erfährt nichts davon', () => {
    const { match, anna, ben, cem, mark } = searching();
    const before = match.view(cem);
    mark(ben, ['n101', 'n102', 'n102', 'n999']);
    mark(anna, ['n103']);
    expect(match.seeker(anna).round.crossedOut).toEqual(['n101', 'n102', 'n103']);
    expect(mark(anna, ['n101'])).toEqual([]);
    mark(ben, ['n102', 'n104'], false);
    expect(match.seeker(anna).round.crossedOut).toEqual(['n101', 'n103']);
    expect(match.view(cem)).toEqual(before);
    expect(() => mark(cem, ['n101'])).toThrow('nur die Suchenden');
  });
});

test('Spiele aus Etappe 2 laufen weiter, obwohl ihnen die Einstellungen für Fragen fehlen', () => {
  const { match, ben } = startedMatch({ world });
  const old = JSON.parse(JSON.stringify(match.log)) as RecordedEvent[];
  const { event } = old[0];
  if (event.type !== 'gameCreated') throw new Error('Das erste Ereignis legt das Spiel an.');
  event.settings = { hidingMinutes: 45, zoneRadiusM: 500, seekersVisible: false } as GameSettings;
  match.state = replay(old);
  expect(match.state.settings).toMatchObject({ hidingMinutes: 45, answerMinutes: 5, repeat: 'more' });
  match.choose(match.state.players[2].id, 'n105');
  match.pass(45 * MINUTE);
  match.act(ben, { type: 'ask', round: 1, topic: radar(5), position: kmNorth(0) });
  expect(last(match).status).toBe('open');
});
