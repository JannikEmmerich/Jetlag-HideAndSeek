import { describe, expect, test } from 'vitest';
import { kmNorth, rowWorld } from '../../../../tests/helpers/world.ts';
import {
  evaluate,
  Narrowing,
  suggest,
  type Asked,
  type Clue,
  type Topic,
} from '../../src/index.ts';

/**
 * Elf Haltestellen in einer Reihe, je 1 km auseinander, die Zonen haben 400 m Radius. Bei
 * jeder Frage liegt die Grenze zwischen den Antworten genau bei 5 km, also mitten in der
 * Zone der sechsten Haltestelle.
 */
const world = rowWorld();
const ZONE_M = 400;
const kmOf = (stations: string[]) => stations.map((id) => Number(id.slice(1)) - 100);
const remaining = (...clues: Pick<Clue, 'asked' | 'answer'>[]) =>
  kmOf(
    new Narrowing(world, ZONE_M).remaining(
      clues.map((c, i) => ({ ...c, id: `q${i + 1}`, endgame: false })),
    ).stations,
  );
const answerAt = (asked: Asked, km: number) =>
  suggest(evaluate(world, asked), kmNorth(km), 5, undefined)?.answer;

const asked = (topic: Topic, atKm: number, fromKm?: number): Asked => ({
  topic,
  at: kmNorth(atKm),
  from: fromKm === undefined ? null : kmNorth(fromKm),
});

const SOUTH = [0, 1, 2, 3, 4, 5];
const NORTH = [5, 6, 7, 8, 9, 10];

describe.each([
  ['Radar: höchstens 5 km entfernt', asked({ kind: 'radar', radiusM: 5000 }, 0)],
  ['Thermometer: von 8 km nach 2 km', asked({ kind: 'thermometer', distanceM: 5000 }, 2, 8)],
  ['Matching: nächster Park', asked({ kind: 'match', place: 'park' }, 1)],
  ['Matching: gleiche Gemeinde', asked({ kind: 'match', level: 'gemeinde' }, 3)],
  ['Measuring: näher an einem Kino', asked({ kind: 'measure', place: 'kino' }, 5)],
  ['Measuring: näher an einem Fluss', asked({ kind: 'measure', place: 'fluss' }, 5)],
  ['Measuring: näher an einer Kreisgrenze', asked({ kind: 'measure', level: 'kreis' }, 5)],
])('%s', (_, question) => {
  test('ein Ja lässt alles übrig, dessen Zone bis in den Süden reicht', () => {
    expect(remaining({ asked: question, answer: 'yes' })).toEqual(SOUTH);
  });

  test('ein Nein lässt alles übrig, dessen Zone bis in den Norden reicht', () => {
    expect(remaining({ asked: question, answer: 'no' })).toEqual(NORTH);
  });

  test('vorgeschlagen wird, was am Standort stimmt', () => {
    expect([4.9, 5.1].map((km) => answerAt(question, km))).toEqual(['yes', 'no']);
  });

  test('wechselt das versteckte Team die Seite, bleibt seine Haltestelle möglich', () => {
    // Erst am Südrand der Zone, bei der nächsten Antwort am Nordrand. Kein Punkt erfüllt
    // beide Antworten. Wer die Flächen schneidet, verliert die richtige Haltestelle.
    const clues = [4.7, 5.3].map((km) => ({ asked: question, answer: answerAt(question, km)! }));
    expect(clues.map((c) => c.answer)).toEqual(['yes', 'no']);
    expect(remaining(...clues)).toEqual([5]);
  });
});

describe('Tentakel: Museen höchstens 4 km um die Mitte', () => {
  const question = asked({ kind: 'tentacle', place: 'museum', radiusM: 4000 }, 5);

  test('jede Antwort lässt übrig, was in den Kreis und zum genannten Museum reicht', () => {
    expect(remaining({ asked: question, answer: 'w3' })).toEqual([1, 2, 3, 4, 5]);
    expect(remaining({ asked: question, answer: 'w4' })).toEqual([5, 6, 7, 8, 9]);
    expect(remaining({ asked: question, answer: 'outside' })).toEqual([0, 1, 9, 10]);
  });

  test('vorgeschlagen wird das nächste Museum oder „außerhalb“', () => {
    expect([0.9, 1.1, 4.9, 5.1, 8.9, 9.1].map((km) => answerAt(question, km))).toEqual([
      'outside',
      'w3',
      'w3',
      'w4',
      'w4',
      'outside',
    ]);
  });

  test('wechselt das versteckte Team die Seite, bleibt seine Haltestelle möglich', () => {
    const answers = (...km: number[]) =>
      km.map((k) => ({ asked: question, answer: answerAt(question, k)! }));
    expect(remaining(...answers(4.7, 5.3))).toEqual([5]);
    expect(remaining(...answers(1.3, 0.8))).toEqual([1]);
  });

  test('Museen außerhalb des Kreises zählen nicht', () => {
    const small = asked({ kind: 'tentacle', place: 'museum', radiusM: 2000 }, 3);
    expect(evaluate(world, small).outcomes.map((o) => o.answer)).toEqual(['w3', 'outside']);
    // Bei 5 km ist die Kunsthalle genauso nah, aber sie steht nicht zur Wahl.
    expect(answerAt(small, 4.9)).toBe('w3');
    expect(remaining({ asked: small, answer: 'w3' })).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('Matching: gleiche Linie', () => {
  const question = asked({ kind: 'match', line: 'r2/2', variant: 'r21' }, 3);
  const answerFor = (km: number) =>
    suggest(
      evaluate(world, question),
      kmNorth(km),
      5,
      world.stations.find((s) => s.id === `n${100 + km}`),
    )?.answer;

  test('beide Antworten teilen die Haltestellen ohne Überschneidung', () => {
    expect(remaining({ asked: question, answer: 'yes' })).toEqual([0, 1, 2, 3, 4, 5]);
    expect(remaining({ asked: question, answer: 'no' })).toEqual([6, 7, 8, 9, 10]);
  });

  test('es zählt die Haltestelle, nicht der Standort. Ein Ortswechsel ändert nichts', () => {
    expect([5, 6].map(answerFor)).toEqual(['yes', 'no']);
    const station = world.stations.find((s) => s.id === 'n105');
    for (const km of [4.7, 5, 5.3]) {
      expect(suggest(evaluate(world, question), kmNorth(km), 5, station)).toEqual({
        answer: 'yes',
        alternatives: [],
        marginM: null,
      });
    }
  });

  test('bei Eilzügen zählt nur, wo genau diese Fahrt hält', () => {
    const express = asked({ kind: 'match', line: 'r1/1', variant: 'r12' }, 3);
    expect(remaining({ asked: express, answer: 'yes' })).toEqual([0, 2, 4, 6, 8, 10]);
    expect(remaining({ asked: express, answer: 'no' })).toEqual([1, 3, 5, 7, 9]);
  });
});

describe('Foto und freie Frage', () => {
  test.each([
    ['Foto', { kind: 'photo', text: 'Ein Baum' }],
    ['freie Frage', { kind: 'free', text: 'Wie heißt die Straße?', draw: 1, keep: 1 }],
  ] satisfies [string, Topic][])('%s schließt nichts von selbst aus', (_, topic) => {
    const question = asked(topic, 5);
    expect(evaluate(world, question).outcomes).toEqual([]);
    expect(answerAt(question, 5)).toBeUndefined();
    expect(remaining({ asked: question, answer: 'yes' })).toHaveLength(11);
  });
});

describe('Kein passender Ort', () => {
  test.each([
    ['nächster Zoo', { kind: 'match', place: 'zoo' }],
    ['Abstand zum nächsten Zoo', { kind: 'measure', place: 'zoo' }],
    ['Zoos im Umkreis', { kind: 'tentacle', place: 'zoo', radiusM: 5000 }],
    ['Museen, aber alle zu weit weg', { kind: 'tentacle', place: 'museum', radiusM: 500 }],
    ['eine Verwaltungsebene, die es hier nicht gibt', { kind: 'match', level: 'stadtteil' }],
    ['eine Linie, die hier nicht fährt', { kind: 'match', line: 'r9/9', variant: 'r91' }],
  ] satisfies [string, Topic][])('%s: keine Antwort, nichts ausgeschlossen', (_, topic) => {
    const narrowing = new Narrowing(world, ZONE_M);
    expect(narrowing.preview(asked(topic, 5), [])).toEqual({ own: null, answers: [] });
  });

  test('gibt es nur einen Ort, ist es immer derselbe', () => {
    const question = asked({ kind: 'match', place: 'kino' }, 5);
    expect(remaining({ asked: question, answer: 'yes' })).toHaveLength(11);
    expect(remaining({ asked: question, answer: 'no' })).toEqual([]);
    expect(answerAt(question, 9)).toBe('yes');
  });
});

describe('Eingrenzung über mehrere Fragen', () => {
  const radar = (km: number, atKm = 0) => asked({ kind: 'radar', radiusM: km * 1000 }, atKm);
  const clue = (id: string, question: Asked, answer: string): Clue => ({
    id,
    asked: question,
    answer,
    endgame: false,
  });
  const narrowing = () => new Narrowing(world, ZONE_M);

  test('jede Frage meldet, wie viele Haltestellen sie allein ausschließt', () => {
    const result = narrowing().remaining([
      clue('q1', radar(8), 'yes'),
      clue('q2', radar(4), 'no'),
    ]);
    expect(kmOf(result.stations)).toEqual([4, 5, 6, 7, 8]);
    expect(result.excluded).toEqual({ q1: 2, q2: 4 });
    expect(result.suspects).toEqual([]);
  });

  test('eine korrigierte Antwort wird einfach neu gerechnet', () => {
    const same = narrowing();
    expect(kmOf(same.remaining([clue('q1', radar(5), 'yes')]).stations)).toEqual(SOUTH);
    expect(kmOf(same.remaining([clue('q1', radar(5), 'no')]).stations)).toEqual(NORTH);
  });

  test('von Hand ausgeschlossene Haltestellen fehlen, zählen aber zu keiner Frage', () => {
    const result = narrowing().remaining([clue('q1', radar(5), 'yes')], ['n101', 'n109']);
    expect(kmOf(result.stations)).toEqual([0, 2, 3, 4, 5]);
    expect(result.excluded).toEqual({ q1: 5 });
  });

  test('bleibt nichts übrig, zeigt die App, welche Korrektur helfen würde', () => {
    const result = narrowing().remaining([
      clue('q1', radar(2), 'yes'),
      clue('q2', radar(4), 'yes'),
      clue('q3', radar(7), 'no'),
    ]);
    expect(result.stations).toEqual([]);
    // Ohne q3 blieben 0 bis 2 km. Ohne q1 oder q2 allein widersprechen sich die anderen noch.
    expect(result.suspects).toEqual([{ question: 'q3', stations: 3 }]);
  });

  test('die Vorschau zeigt für jede Antwort, was danach übrig bliebe', () => {
    const clues = [clue('q1', radar(8), 'yes')];
    const preview = narrowing().preview(asked({ kind: 'match', place: 'park' }, 1), clues, ['n103']);
    expect(preview.own).toEqual({ name: 'Südpark', distanceM: expect.closeTo(1000, 3) });
    expect(preview.answers.map((a) => [a.answer, kmOf(a.stations)])).toEqual([
      ['yes', [0, 1, 2, 4, 5]],
      ['no', [5, 6, 7, 8]],
    ]);
  });
});

describe('Endphase', () => {
  const radar = (km: number, atKm: number) => asked({ kind: 'radar', radiusM: km * 1000 }, atKm);
  const clue = (id: string, question: Asked, answer: string, endgame = true): Clue => ({
    id,
    asked: question,
    answer,
    endgame,
  });
  const narrowing = () => new Narrowing(world, ZONE_M);
  // Beide Antworten berühren die Zone bei 5 km, die eine am Südrand und die andere am Nordrand.
  const south = [radar(4.7, 0), 'yes'] as const;
  const north = [radar(0.45, 4.9), 'no'] as const;

  test('eine Haltestelle bleibt nur, wenn alle Antworten an einem Punkt ihrer Zone stimmen', () => {
    const moving = [clue('q1', ...south, false), clue('q2', ...north, false)];
    expect(kmOf(narrowing().remaining(moving).stations)).toEqual([0, 1, 2, 3, 4, 5]);
    const standing = [clue('q1', ...south), clue('q2', ...north)];
    const result = narrowing().remaining(standing);
    expect(kmOf(result.stations)).toEqual([0, 1, 2, 3, 4]);
    expect(result).toMatchObject({ contradiction: false, suspects: [], excluded: { q1: 5, q2: 0 } });
    expect(narrowing().against(standing, 'n105')).toEqual(['q1', 'q2']);
    expect(narrowing().against(standing, 'n104')).toEqual([]);
    expect(narrowing().against(standing, 'n107')).toEqual(['q1']);
  });

  test('Antworten aus der Zeit davor zählen weiter einzeln', () => {
    const clues = [clue('q1', ...south, false), clue('q2', ...north)];
    expect(kmOf(narrowing().remaining(clues).stations)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test('passen die Antworten nirgends zusammen, meldet die App das und zählt sie einzeln', () => {
    const clues = [
      clue('q1', radar(4.7, 0), 'yes'),
      clue('q2', radar(5.3, 0), 'no'),
      clue('q3', radar(9, 0), 'yes', false),
    ];
    const result = narrowing().remaining(clues);
    expect(result.contradiction).toBe(true);
    expect(kmOf(result.stations)).toEqual([5]);
    // Ohne q1 blieben 5 bis 9 km, ohne q2 dagegen 0 bis 5 km. q3 hat damit nichts zu tun.
    expect(result.suspects).toEqual([
      { question: 'q2', stations: 6 },
      { question: 'q1', stations: 5 },
    ]);
  });

  test('die Vorschau rechnet damit, dass das Team jetzt stehen bleibt', () => {
    const [question] = north;
    const preview = (endgame: boolean) =>
      narrowing()
        .preview(question, [clue('q1', ...south)], [], endgame)
        .answers.map((a) => [a.answer, kmOf(a.stations)]);
    expect(preview(false)).toEqual([['yes', [5]], ['no', [0, 1, 2, 3, 4, 5]]]);
    expect(preview(true)).toEqual([['yes', [5]], ['no', [0, 1, 2, 3, 4]]]);
  });

  test('nach einem Widerspruch zählt auch die nächste Antwort für sich', () => {
    const clues = [clue('q1', radar(4.7, 0), 'yes'), clue('q2', radar(5.3, 0), 'no')];
    const { answers } = narrowing().preview(radar(5, 0), clues, [], true);
    expect(answers.map((a) => kmOf(a.stations))).toEqual([[5], [5]]);
  });
});

describe('Antwortvorschlag', () => {
  const question = asked({ kind: 'radar', radiusM: 5000 }, 0);
  const at = (km: number, accuracyM: number) =>
    suggest(evaluate(world, question), kmNorth(km), accuracyM, undefined);

  test('sagt, wie weit die Grenze weg ist', () => {
    expect(at(4.9, 20)).toEqual({
      answer: 'yes',
      alternatives: [],
      marginM: expect.closeTo(100, 3),
    });
  });

  test('ist die Ortung ungenauer als der Abstand zur Grenze, kommt auch die andere infrage', () => {
    expect(at(4.9, 150)?.alternatives).toEqual(['no']);
    expect(at(5.1, 150)?.alternatives).toEqual(['yes']);
  });

  test('beim Tentakel können mehrere Orte infrage kommen, der wahrscheinlichste zuerst', () => {
    const museums = asked({ kind: 'tentacle', place: 'museum', radiusM: 3050 }, 5);
    expect(suggest(evaluate(world, museums), kmNorth(2), 100, undefined)).toEqual({
      answer: 'w3',
      alternatives: ['outside'],
      marginM: expect.closeTo(50, 3),
    });
    expect(suggest(evaluate(world, museums), kmNorth(4.98), 100, undefined)).toMatchObject({
      answer: 'w3',
      alternatives: ['w4'],
    });
  });
});
