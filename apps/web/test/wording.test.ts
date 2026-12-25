import { describe, expect, test } from 'vitest';
import {
  defaultEdits,
  type Answer,
  type LonLat,
  type PreselectingTopic,
  type Question,
  type Topic,
} from '@app/spiel';
import { threeStations } from '../../../tests/helpers/game-server.ts';
import { Board } from '../src/game/board.ts';
import {
  cardsText,
  choiceText,
  effectText,
  ignoredText,
  nearestText,
  optionText,
  priceText,
  resultText,
  sentenceOf,
  summaryOf,
  titleOf,
} from '../src/screens/play/questions/wording.ts';
import { terrainOf } from '../src/screens/play/round-context.ts';

/** Die Texte zu jeder Frageart, wie sie auf beiden Seiten stehen */

const region = threeStations();
region.lines[0].variants[0] = { ...region.lines[0].variants[0], from: 'Anger', to: 'Bahnhof' };
region.placeTypes[0] = { ...region.placeTypes[0], name: 'Bahnhof', plural: 'Bahnhöfe' };
region.places.push(
  { id: 'w8', type: 'park', name: null, lon: 8.01, lat: 49.02, inside: true },
  { id: 'w9', type: 'park', name: null, lon: 8.02, lat: 49.01, inside: true },
);
const board = new Board(region, defaultEdits(region));
const terrain = terrainOf(board.info());
const at: LonLat = [8.025, 49.03];

const factsOf = (topic: Topic) => {
  const open = { answer: null, endgame: false, outdated: false };
  return board.overview(400, [{ id: 'q1', topic, at, from: [8.09, 49.03], ...open }], null).facts.q1;
};

/** Titel, Satz, Vergleichswert und alle Antworten, so wie die Suchenden sie lesen */
function textsOf(topic: Topic) {
  const facts = factsOf(topic);
  return [
    titleOf(topic, terrain),
    sentenceOf(topic, facts.own, terrain),
    nearestText(topic, facts.own),
    facts.answers.map(({ answer }) => choiceText({ topic, at }, answer, facts, terrain)).join(' | '),
  ].map((text) => text?.replaceAll('\u00a0', ' ') ?? null);
}

describe('Jede Frageart', () => {
  test.each<[Topic, (string | null)[]]>([
    [
      { kind: 'match', place: 'park' },
      [
        'Bahnhöfe',
        'Von allen Bahnhöfen: Ist der nächste Ort bei euch derselbe wie bei uns?',
        '„Dorfpark“, 360 m entfernt',
        'Gleich | Anders',
      ],
    ],
    [
      { kind: 'match', level: 'stadtteil' },
      [
        'Stadtteil',
        'Stadtteil: Bei uns ist das „Oberdorf“. Bei euch auch?',
        'Oberdorf',
        'Gleich | Anders',
      ],
    ],
    [
      { kind: 'match', line: 'r1/1', variant: 'r10' },
      [
        'Linie 1',
        'Hält die Linie 1 von Anger nach Bahnhof an eurer Haltestelle?',
        null,
        'Ja | Nein',
      ],
    ],
    [
      // Ohne Start und Ziel in OSM bleibt der Satz trotzdem lesbar.
      { kind: 'match', line: 'r3/20', variant: 'r200' },
      ['Linie 20', 'Hält die Linie 20 an eurer Haltestelle?', null, 'Ja | Nein'],
    ],
    [
      { kind: 'measure', place: 'gewaesser' },
      [
        'Gewässer',
        'Von allen Gewässern: Ist die nächste Stelle bei euch näher als bei uns?',
        '„Bach“, 2,5 km entfernt',
        'Näher | Weiter weg',
      ],
    ],
    [
      { kind: 'measure', level: 'stadtteil' },
      [
        'Grenze (Stadtteil)',
        'Ist die nächste Grenze (Stadtteil) bei euch näher als bei uns?',
        '1,8 km bis zur Grenze',
        'Näher | Weiter weg',
      ],
    ],
    [
      { kind: 'radar', radiusM: 1500 },
      ['1,5 km', 'Seid ihr höchstens 1,5 km von uns entfernt?', null, 'Ja | Nein'],
    ],
    [
      { kind: 'thermometer', distanceM: 1000 },
      [
        '1 km',
        'Wir sind mindestens 1 km gefahren. Sind wir euch jetzt näher als am Start?',
        null,
        'Wärmer | Kälter',
      ],
    ],
    [
      { kind: 'tentacle', place: 'park', radiusM: 2000 },
      [
        'Bahnhöfe im Umkreis von 2 km',
        'Von allen Bahnhöfen im Umkreis von 2 km um uns: Welcher Ort ist euch am nächsten?',
        null,
        // Orte ohne Namen sind an ihrer Lage zu unterscheiden.
        'Dorfpark | Bahnhof ohne Namen, 1,6 km südwestlich | Weiter als 2 km weg',
      ],
    ],
    [
      { kind: 'photo', text: 'Der höchste Baum' },
      ['Der höchste Baum', 'Schickt ein Foto: Der höchste Baum', null, ''],
    ],
    [
      { kind: 'free', text: 'Hört ihr eine Glocke?', draw: 3, keep: 1 },
      ['Hört ihr eine Glocke?', 'Hört ihr eine Glocke?', null, ''],
    ],
  ])('%o', (topic, expected) => {
    expect(textsOf(topic)).toEqual(expected);
  });
});

describe('Eigene Wahl statt der Vorauswahl', () => {
  test('beide Seiten lesen, was bei dieser Frage nicht zählt', () => {
    const text = (...ignored: (string | null)[]) =>
      ignoredText(ignored)?.replace('Bei dieser Frage ', '') ?? null;
    expect([
      text(),
      text('Stadtpark'),
      text('Stadtpark', 'Zoo'),
      text('A', 'B', 'C', 'D', null),
      text(null, 'Stadtpark'),
      text(null),
      text(null, null),
    ]).toEqual([
      null,
      'zählt „Stadtpark“ nicht.',
      'zählen „Stadtpark“ und „Zoo“ nicht.',
      'zählen „A“, „B“, „C“ und 2 weitere nicht.',
      'zählen „Stadtpark“ und 1 weiterer nicht.',
      'zählt 1 Ort ohne Namen nicht.',
      'zählen 2 Orte ohne Namen nicht.',
    ]);
  });

  test('in der Liste steht, wo etwas liegt, auch ohne Namen', () => {
    const lines = (topic: PreselectingTopic, from = at) =>
      board.ownOptions(topic, from).nearest.map((option) => {
        const { title, where } = optionText(topic, from, option, terrain);
        return `${title}: ${where}`.replaceAll('\u00a0', ' ');
      });
    expect(lines({ kind: 'match', place: 'park' })).toEqual([
      'Dorfpark: 360 m östlich',
      'Bahnhof ohne Namen: 1,6 km südwestlich',
      'Bahnhof ohne Namen: 2,3 km südlich',
      'Waldpark: 12,8 km östlich',
    ]);
    expect(lines({ kind: 'measure', place: 'gewaesser' })[0]).toBe('Bach: 2,5 km entfernt');
    expect(lines({ kind: 'match', level: 'stadtteil' })).toEqual(['Oberdorf: laut deinem Standort']);
    expect(lines({ kind: 'match', level: 'stadtteil' }, [8.12, 49.05])).toEqual([
      'Oberdorf: 1,5 km entfernt',
    ]);
  });
});

describe('Was aus einer Frage geworden ist', () => {
  const result = (topic: Topic, answer: Answer | null, status: Question['status'] = 'answered') =>
    resultText({ topic, at, answer, status }, factsOf(topic), terrain);
  const PHOTO: Topic = { kind: 'photo', text: 'Ein Baum' };
  const RADAR: Topic = { kind: 'radar', radiusM: 1000 };

  test('steht in ein paar Worten da', () => {
    expect([
      result(RADAR, null, 'open'),
      result(RADAR, null, 'refused'),
      result(RADAR, null, 'swapped'),
      result(RADAR, { choice: 'yes' }),
      result({ kind: 'tentacle', place: 'park', radiusM: 2000 }, { choice: 'w1' }),
      result({ kind: 'measure', place: 'park' }, { none: true }),
      result(PHOTO, { photo: 'abc' }),
      result(PHOTO, { photo: null }),
      result({ kind: 'free', text: 'Wie viele?', draw: 1, keep: 1 }, { text: 'Drei' }),
    ]).toEqual([
      'Offen',
      'Abgelehnt',
      'Ausgetauscht',
      'Ja',
      'Dorfpark',
      'Kein passender Ort',
      'Foto',
      'Foto geht nicht',
      'Drei',
    ]);
  });

  test('passt mit der Frage in eine Zeile, ohne doppelte Satzzeichen', () => {
    const line = (topic: Topic, answer: Answer) =>
      summaryOf({ topic, at, answer, status: 'answered' }, factsOf(topic), terrain);
    expect(line({ kind: 'match', place: 'park' }, { choice: 'no' })).toBe('Bahnhöfe: Anders');
    expect(line(PHOTO, { photo: 'abc' })).toBe('Ein Baum: Foto');
    expect(line({ kind: 'free', text: 'Wie viele?', draw: 1, keep: 1 }, { text: 'Drei' })).toBe(
      'Wie viele? Drei',
    );
  });

  test('und wie viele Haltestellen das ausschließt', () => {
    expect([0, 1, 2].map(effectText)).toEqual([
      'schließt nichts aus',
      'schließt 1 Haltestelle aus',
      'schließt 2 Haltestellen aus',
    ]);
  });
});

describe('Karten', () => {
  const question = (changes: Partial<Question> = {}) =>
    ({ status: 'answered', late: false, draw: 3, keep: 1, draws: 1, ...changes }) as Question;

  test('das versteckte Team liest, was es tun soll', () => {
    const text = (changes?: Partial<Question>) => cardsText(question(changes), 'hider');
    expect(text()).toBe('Zieht 3 Karten und behaltet 1.');
    expect(text({ draws: 2 })).toBe('Zieht zweimal 3 Karten und behaltet jeweils 1.');
    expect(text({ draws: 5 })).toBe('Zieht 5-mal 3 Karten und behaltet jeweils 1.');
    expect(text({ draw: 1 })).toBe('Zieht 1 Karte.');
    expect(text({ draw: 0, keep: 0 })).toBe('Dafür gibt es keine Karten.');
    expect(text({ late: true })).toBe('Die Antwort kam zu spät, dafür zieht ihr keine Karten.');
    expect(text({ status: 'refused' })).toBe('Dafür zieht ihr keine Karten.');
    expect(text({ status: 'open' })).toBeNull();
  });

  test('die Suchenden lesen, was ihre Frage kostet', () => {
    const text = (changes?: Partial<Question>) => cardsText(question(changes), 'seeker');
    expect(text()).toBe('Das versteckte Team zieht 3 Karten und behält 1.');
    expect(text({ late: true })).toContain('zieht das versteckte Team keine Karten');
    expect(text({ status: 'refused' })).toBeNull();
    expect(priceText({ draw: 4, keep: 2 })).toBe('4 ziehen, 2 behalten');
  });
});
