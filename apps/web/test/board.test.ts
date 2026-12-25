import { describe, expect, test } from 'vitest';
import {
  areaTester,
  defaultEdits,
  placeKey,
  type KnownQuestion,
  type PreselectingTopic,
  type RegionEdits,
  type Topic,
} from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import { threeStations } from '../../../tests/helpers/game-server.ts';
import { Board } from '../src/game/board.ts';

/** Das Spielbrett, mit dem jedes Handy rechnet, an einem Gebiet mit drei Haltestellen */

const region = threeStations();
const boardWith = (changes: Partial<RegionEdits> = {}) =>
  new Board(region, { ...defaultEdits(region), ...changes });
const board = boardWith();
const PARKS = region.places.map(placeKey);
const ZONE_M = 400;
const ANGER: [number, number] = [8.01, 49.01];

const asked = (
  id: string,
  topic: Topic,
  answer: string | null = null,
  at: [number, number] = ANGER,
): KnownQuestion => ({
  id,
  topic,
  at,
  from: null,
  answer: answer === null ? null : { choice: answer },
  endgame: false,
  outdated: false,
});

const RADAR = asked('q1', { kind: 'radar', radiusM: 1000 }, 'yes');
const PARK: Topic = { kind: 'match', place: 'park' };

describe('Was die Seite vom Gebiet erfährt', () => {
  test('nur, was mitspielt und was es gibt', () => {
    const info = board.info();
    expect(info.stations.map((s) => s.name)).toEqual(['Anger', 'Bahnhof', 'Friedhof']);
    expect(info.lines.map((l) => l.ref)).toEqual(['1', 'S1', '20']);
    expect(info.placeTypes.map((t) => t.id)).toEqual(['park', 'gewaesser']);
    expect(info.adminLevels).toEqual([{ id: 'stadtteil', name: 'Stadtteil' }]);

    const without = boardWith({ linesOff: ['r3/20'], placesOff: PARKS }).info();
    expect(without.stations.map((s) => s.name)).toEqual(['Anger', 'Bahnhof']);
    expect(without.lines.map((l) => l.ref)).toEqual(['1', 'S1']);
    expect(without.placeTypes.map((t) => t.id)).toEqual(['gewaesser']);
  });

  test('zur Wahl stehen nur Fragen, zu denen es im Gebiet etwas gibt', () => {
    const { questions } = config.sizes.S;
    const kinds = (settings = questions, on = board) =>
      new Set(on.choices(settings).map((topic) => ('place' in topic ? topic.place : topic.kind)));
    expect(kinds()).toContain('park');
    expect(kinds()).not.toContain('museum');
    expect(kinds(questions, boardWith({ placesOff: PARKS }))).not.toContain('park');
    expect(kinds({ ...questions, radar: { ...questions.radar, on: false } })).not.toContain('radar');
  });
});

describe('Wo etwas liegt', () => {
  test('genannt wird jede Ebene, nach der sich fragen lässt', () => {
    expect(board.locate(ANGER)).toEqual([{ level: 'Stadtteil', name: 'Oberdorf' }]);
    expect(board.locate([8.15, 49.01])).toEqual([]);
    expect(boardWith({ adminLevelsOff: ['stadtteil'] }).locate(ANGER)).toEqual([]);
  });
});

describe('Was sich auf der Karte zeigen lässt', () => {
  test('Orte kommen auch von außerhalb des Gebiets, aussortierte fehlen', () => {
    const [dorfpark, waldpark] = [
      { id: 'w1', name: 'Dorfpark', position: [8.03, 49.03] },
      { id: 'w2', name: 'Waldpark', position: [8.2, 49.03] },
    ];
    expect(board.placesOfType('park')).toEqual({ sites: [dorfpark, waldpark], courses: [] });
    const without = boardWith({ placesOff: [PARKS[0]] });
    expect(without.placesOfType('park').sites).toEqual([waldpark]);
  });

  test('von einem Gewässer kommt der ganze Verlauf', () => {
    const { sites, courses } = board.placesOfType('gewaesser');
    expect(sites).toEqual([]);
    expect(courses.map((c) => c.name)).toEqual(['Bach', 'Fluss']);
    expect(courses[0].lines).toEqual([
      [[8, 49.05], [8.1, 49.06]],
      [[8.1, 49.06], [8.2, 49.06]],
    ]);
  });

  test('ein Gebiet bringt seine Grenze mit und die Stelle für seinen Namen', () => {
    const [{ name, middle, border }, ...others] = board.districtsOf('stadtteil');
    expect(others).toEqual([]);
    expect(name).toBe('Oberdorf');
    expect(border).toEqual(region.adminLevels[0].areas[0].area[0]);
    expect(middle[0]).toBeCloseTo(8.05, 6);
    expect(middle[1]).toBeCloseTo(49.05, 6);
  });
});

describe('Überblick über die Fragen', () => {
  test('möglich bleibt, was zu allen Antworten passt und nicht von Hand gestrichen ist', () => {
    const { remaining } = board.overview(ZONE_M, [RADAR], ['n1']);
    expect(remaining).toMatchObject({ stations: [], excluded: { q1: 2 }, byHand: 1 });
    expect(board.overview(ZONE_M, [RADAR], []).remaining?.stations).toEqual(['n1']);
    // Eine offene Frage schließt noch nichts aus.
    expect(board.overview(ZONE_M, [{ ...RADAR, answer: null }], []).remaining?.stations).toHaveLength(3);
  });

  test('nach einem Umzug zählt die alte Haltestelle nirgends mehr mit', () => {
    const { remaining } = board.overview(ZONE_M, [], ['n1', 'n2'], ['n1']);
    expect(remaining).toMatchObject({ stations: ['n3'], byHand: 1 });
    expect(board.overview(ZONE_M, [RADAR], ['n1'], ['n1']).remaining).toMatchObject({
      stations: [],
      byHand: 0,
    });
  });

  test('das versteckte Team bekommt keine Eingrenzung, aber die Angaben zur Frage', () => {
    const { facts, remaining } = board.overview(ZONE_M, [asked('q1', PARK)], null);
    expect(remaining).toBeNull();
    expect(facts.q1).toEqual({
      own: { id: 'w1', name: 'Dorfpark', distanceM: expect.closeTo(2660, -1) as number, ignored: [] },
      answers: [
        { answer: 'yes', name: null },
        { answer: 'no', name: null },
      ],
      places: [{ id: 'w1', name: 'Dorfpark', position: [8.03, 49.03] }],
    });
  });

  test('eine korrigierte Antwort, ein neuer Radius und eine neue Runde wirken sofort', () => {
    const stations = (question: KnownQuestion, radiusM = ZONE_M) =>
      board.overview(radiusM, [question], []).remaining?.stations;
    expect(stations(RADAR)).toEqual(['n1']);
    expect(stations({ ...RADAR, answer: { choice: 'no' } })).toEqual(['n2', 'n3']);
    expect(stations(RADAR, 1700)).toEqual(['n1', 'n2']);
    // In der zweiten Runde heißt eine ganz andere Frage wieder q1.
    expect(stations({ ...RADAR, at: [8.05, 49.05] })).toEqual(['n3']);
  });

  test('zu jeder Haltestelle lässt sich sagen, welche Frage sie ausschließt', () => {
    const line = asked('q2', { kind: 'match', line: 'r3/20', variant: 'r200' }, 'yes');
    expect(board.against(ZONE_M, [RADAR, line], 'n1')).toEqual(['q2']);
    expect(board.against(ZONE_M, [RADAR, line], 'n3')).toEqual(['q1']);
  });

  test('die Vorschau zeigt je Antwort, was übrig bliebe, und kennt die Orte dazu', () => {
    const topic: Topic = { kind: 'tentacle', place: 'park', radiusM: 5000 };
    const preview = board.preview(ZONE_M, { topic, at: ANGER, from: null }, [RADAR], [], false);
    expect(preview.answers).toEqual([
      { answer: 'w1', name: 'Dorfpark', stations: ['n1'] },
      { answer: 'outside', name: null, stations: [] },
    ]);
    expect(preview.places).toEqual([{ id: 'w1', name: 'Dorfpark', position: [8.03, 49.03] }]);
  });
});

describe('Endphase', () => {
  const inEndgame = (question: KnownQuestion): KnownQuestion => ({ ...question, endgame: true });
  const tinted = (questions: KnownQuestion[], p: [number, number]) =>
    areaTester(board.excludedByAll(ZONE_M, questions, []).area)(p);
  // Beide Kreise berühren die Zone um Anger, aber an entgegengesetzten Enden.
  const WEST = asked('q1', { kind: 'radar', radiusM: 300 }, 'yes', [8.0045, 49.01]);
  const EAST = asked('q2', { kind: 'radar', radiusM: 300 }, 'yes', [8.0155, 49.01]);

  test('erst ihre Antworten schließen sich gegenseitig aus', () => {
    const { remaining } = board.overview(ZONE_M, [WEST, EAST], []);
    expect(remaining).toMatchObject({ stations: ['n1'], contradiction: false });
    const both = board.overview(ZONE_M, [WEST, EAST].map(inEndgame), []);
    expect(both.remaining).toMatchObject({ stations: ['n1'], contradiction: true });
  });

  test('die Vorschau rechnet mit, ob die neue Antwort zur Endphase gehört', () => {
    const wanted = { topic: EAST.topic, at: EAST.at, from: null };
    const yes = (endgame: boolean) =>
      board.preview(ZONE_M, wanted, [inEndgame(WEST)], [], endgame).answers[0].stations;
    expect(yes(false)).toEqual(['n1']);
    expect(yes(true)).toEqual([]);
  });

  test('auf der Karte steht nur, was in der Zone liegt und zu allen Antworten passt', () => {
    const area = (questions: KnownQuestion[], excluded: string[] = []) =>
      board.endgameArea(ZONE_M, questions, excluded);
    expect(area([])).toBeNull();
    // Ohne Endphase darf es keine gemeinsame Fläche geben.
    expect(area([WEST])).toBeNull();
    const inside = areaTester(area([inEndgame(WEST)])!.area);
    expect(inside([8.0065, 49.01])).toBe(true);
    // Im Kreis der Antwort, aber außerhalb der Zone, und umgekehrt
    expect(inside([8.002, 49.01])).toBe(false);
    expect(inside([8.013, 49.01])).toBe(false);
    // Ein Widerspruch oder keine Haltestelle mehr: dann lieber gar nichts zeichnen.
    expect(area([WEST, EAST].map(inEndgame))).toBeNull();
    expect(area([inEndgame(WEST)], ['n1'])).toBeNull();
  });

  test('bei allen Ausschlüssen zusammen zählt, wo ihre Antworten zugleich stimmen', () => {
    // Diese beiden Kreise überlappen sich bei Anger ein wenig. Die Zone 620 m weiter nördlich
    // berührt noch jeden von ihnen, aber nicht mehr das gemeinsame Stück.
    const wider = [WEST, EAST].map((q): KnownQuestion => ({ ...q, topic: { kind: 'radar', radiusM: 420 } }));
    const north: [number, number] = [8.01, 49.0156];
    expect(tinted(wider, north)).toBe(false);
    expect(tinted(wider.map(inEndgame), north)).toBe(true);
    expect(tinted(wider.map(inEndgame), ANGER)).toBe(false);
  });

  test('bei einem Widerspruch zählt auch auf der Karte wieder jede Antwort für sich', () => {
    const both = [WEST, EAST];
    expect(board.excludedByAll(ZONE_M, both.map(inEndgame), [])).toEqual(
      board.excludedByAll(ZONE_M, both, []),
    );
    expect(tinted(both.map(inEndgame), ANGER)).toBe(false);
  });
});

describe('Vorschlag für die Antwort', () => {
  const near = (position: [number, number], accuracyM: number | null = 5) => ({ position, accuracyM });

  test('stammt vom eigenen Standort und nennt, was dort gilt', () => {
    const hint = board.hint(ZONE_M, asked('q1', PARK), near([8.011, 49.011]), 'n1');
    expect(hint).toMatchObject({ answer: 'yes', alternatives: [], outsideM: 0 });
    expect(hint?.here?.name).toBe('Dorfpark');
  });

  test('warnt, wenn jemand außerhalb der eigenen Zone steht oder es knapp ist', () => {
    const open = { ...RADAR, answer: null };
    // Etwa 1,1 km nördlich der Haltestelle, der Radius der Zone sind 400 m.
    const hint = board.hint(ZONE_M, open, near([8.01, 49.02], 200), 'n1');
    expect(hint).toMatchObject({ answer: 'no', alternatives: ['yes'] });
    expect(hint?.outsideM).toBeCloseTo(712, -1);
  });

  test('bei Linien zählt die Haltestelle, dafür braucht es keinen Standort', () => {
    const line = asked('q1', { kind: 'match', line: 'r3/20', variant: 'r200' });
    expect(board.hint(ZONE_M, line, null, 'n2')).toMatchObject({ answer: 'yes', marginM: null });
    expect(board.hint(ZONE_M, line, null, 'n1')).toMatchObject({ answer: 'no', marginM: null });
    expect(board.hint(ZONE_M, line, null, null)).toBeNull();
  });

  test('ohne Standort und bei Fotos gibt es keinen', () => {
    expect(board.hint(ZONE_M, RADAR, null, 'n1')).toBeNull();
    const photo = asked('q1', { kind: 'photo', text: 'Ein Baum' });
    expect(board.hint(ZONE_M, photo, near(ANGER), 'n1')).toBeNull();
  });
});

describe('Eigene Wahl statt der Vorauswahl', () => {
  const FOREST: PreselectingTopic = { kind: 'match', place: 'park', own: 'w2' };
  const DISTRICT: PreselectingTopic = { kind: 'match', level: 'stadtteil' };
  /** Östlich vom Gebiet, dort gibt es keinen Stadtteil. */
  const OUTSIDE: [number, number] = [8.12, 49.05];

  test('zur Wahl steht das Nächste zuerst, und die Seite erfährt, was die App nähme', () => {
    const dorfpark = { id: 'w1', name: 'Dorfpark', position: [8.03, 49.03] };
    const waldpark = { id: 'w2', name: 'Waldpark', position: [8.2, 49.03] };
    // Auch nach einer eigenen Wahl führt die Liste wieder zurück.
    for (const topic of [{ kind: 'match', place: 'park' } as const, FOREST]) {
      const options = board.ownOptions(topic, ANGER);
      expect(options).toMatchObject({ preselected: 'w1', nearest: [dorfpark, waldpark] });
    }
    const waters = board.ownOptions({ kind: 'measure', place: 'gewaesser' }, ANGER);
    expect(waters.nearest).toMatchObject([
      { name: 'Bach', position: null },
      { name: 'Fluss', position: null },
    ]);
  });

  test('wo die App nichts findet, lässt sich trotzdem etwas wählen', () => {
    expect(board.ownOptions(DISTRICT, ANGER)).toMatchObject({
      preselected: 'r9',
      nearest: [{ name: 'Oberdorf', distanceM: 0 }],
    });
    const { preselected, nearest } = board.ownOptions(DISTRICT, OUTSIDE);
    expect(preselected).toBeNull();
    expect(nearest).toMatchObject([{ id: 'r9', distanceM: expect.closeTo(1457, -1) }]);
  });

  test('Angaben, Karte und Vorschlag gehen von der eigenen Wahl aus', () => {
    const { facts } = board.overview(ZONE_M, [asked('q1', FOREST)], null);
    expect(facts.q1).toMatchObject({
      own: { name: 'Waldpark', ignored: ['Dorfpark'] },
      places: [{ id: 'w2', name: 'Waldpark', position: [8.2, 49.03] }],
    });
    // Wer im Dorfpark steht, ist trotzdem dem Waldpark am nächsten, denn der andere zählt nicht.
    const hint = board.hint(ZONE_M, asked('q1', FOREST), { position: [8.03, 49.03], accuracyM: 5 }, 'n2');
    expect(hint).toMatchObject({ answer: 'yes', here: { name: 'Waldpark' } });
  });

  test('die Fläche ist das gewählte Gebiet, auch wenn niemand darin steht', () => {
    const [district] = region.adminLevels[0].areas;
    const excluded = (topic: Topic) => board.excluded({ topic, at: OUTSIDE, from: null }, 'no');
    expect(excluded(DISTRICT)).toBeNull();
    expect(excluded({ ...DISTRICT, own: 'r9' })?.area).toEqual(district.area);
  });
});

describe('Alle Ausschlüsse zusammen', () => {
  const all = (questions: KnownQuestion[], radiusM = ZONE_M) =>
    board.excludedByAll(radiusM, questions, []);
  const tinted = (questions: KnownQuestion[], radiusM = ZONE_M) => {
    const inside = areaTester(all(questions, radiusM).area);
    return board.info().stations.filter((s) => inside(s.position)).map((s) => s.name);
  };

  test('getönt ist, wo keine Haltestelle mehr möglich ist', () => {
    expect(tinted([RADAR])).toEqual(['Bahnhof', 'Friedhof']);
    // Erst im Umkreis, dann nicht mehr: Das geht nur, wenn die Zone über den Kreis hinausragt.
    const both = [RADAR, { ...RADAR, id: 'q2', answer: { choice: 'no' } }];
    expect(tinted(both)).toEqual(['Anger', 'Bahnhof', 'Friedhof']);
    expect(tinted(both, 1200)).toEqual(['Bahnhof', 'Friedhof']);
  });

  test('offene Fragen, Fotos, Linien und Antworten von vor einem Umzug zählen nicht', () => {
    const others = [
      { ...RADAR, id: 'q2', answer: null },
      asked('q3', { kind: 'photo', text: 'Ein Baum' }, 'done'),
      asked('q4', { kind: 'match', line: 'r3/20', variant: 'r200' }, 'yes'),
      { ...RADAR, id: 'q5', answer: { choice: 'no' }, outdated: true },
    ];
    expect(all(others)).toEqual({ area: [], lines: [] });
    expect(all([RADAR, ...others])).toEqual(all([RADAR]));
  });
});

describe('Fläche auf der Karte', () => {
  const excluded = (topic: Topic, answer: string) =>
    board.excluded({ topic, at: ANGER, from: null }, answer);

  test('Gebiete stehen genau da, wo ihre Grenze verläuft', () => {
    const level: Topic = { kind: 'match', level: 'stadtteil' };
    const [district] = region.adminLevels[0].areas;
    expect(excluded(level, 'no')?.area).toEqual(district.area);
    expect(excluded(level, 'yes')?.lines).toEqual(district.area.flat());
  });

  test('bei Linien gibt es keine', () => {
    const line: Topic = { kind: 'match', line: 'r1/1', variant: 'r10' };
    expect(excluded(line, 'yes')).toBeNull();
    expect(excluded({ kind: 'radar', radiusM: 1000 }, 'yes')?.lines.length).toBeGreaterThan(0);
  });
});
