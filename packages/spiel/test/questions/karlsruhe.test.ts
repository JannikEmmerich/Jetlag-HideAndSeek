import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { judge } from '../../../../tests/helpers/judge.ts';
import { Dice } from '../../../../tests/helpers/world.ts';
import {
  defaultEdits,
  distance,
  evaluate,
  Narrowing,
  suggest,
  World,
  type LonLat,
  type Region,
  type Topic,
} from '../../src/index.ts';

/** Karlsruhe und der Landkreis, so wie sie wirklich importiert wurden */
const file = new URL('../../../../tests/daten/gebiet-karlsruhe.json.gz', import.meta.url);
const region = JSON.parse(gunzipSync(readFileSync(file)).toString()) as Region;
const edits = defaultEdits(region);
const world = new World(region, edits);
const ZONE_M = 400;

const MARKTPLATZ: LonLat = [8.4037, 49.0093];
const HAUPTBAHNHOF: LonLat = [8.4021, 48.9937];
const BRUCHSAL: LonLat = [8.5895, 49.1246];

const topics: Topic[] = [
  { kind: 'radar', radiusM: 5000 },
  { kind: 'thermometer', distanceM: 1000 },
  ...[...world.placeTypes.keys()].flatMap((place): Topic[] =>
    world.placeTypes.get(place)!.reference === 'point'
      ? [
          { kind: 'match', place },
          { kind: 'measure', place },
          { kind: 'tentacle', place, radiusM: 25_000 },
        ]
      : [{ kind: 'measure', place }],
  ),
  ...[...world.adminLevels.keys()].flatMap((level): Topic[] => [
    { kind: 'match', level },
    { kind: 'measure', level },
  ]),
];

describe('Fragen mit echten Daten aus Karlsruhe', () => {
  test('die Datei enthält, was hier gefragt wird', () => {
    expect(world.stations).toHaveLength(281);
    expect(topics.length).toBeGreaterThan(40);
  });

  test.each(topics.map((topic) => [JSON.stringify(topic), topic] as const))(
    '%s',
    (name, topic) => {
      const dice = new Dice([...name].reduce((sum, c) => 31 * sum + c.charCodeAt(0), 0));
      for (const at of [MARKTPLATZ, BRUCHSAL]) {
        const asked = { topic, at, from: HAUPTBAHNHOF };
        const evaluation = evaluate(world, asked);
        if (evaluation.outcomes.length === 0) continue;
        const truth = judge(region, edits, asked);
        for (const station of world.stations) {
          // Irgendwo in der Zone, die Antwort dort darf die Haltestelle nicht ausschließen.
          const here = dice.near(station.position, ZONE_M);
          const answer = truth(here);
          expect(suggest(evaluation, here, 0, station)!.answer).toBe(answer);
          const outcome = evaluation.outcomes.find((o) => o.answer === answer)!;
          expect(outcome.keeps(station, ZONE_M), station.name).toBe(true);
        }
      }
    },
  );

  test('nach Radar 5 km um den Marktplatz bleibt genau, was höchstens 5,4 km entfernt ist', () => {
    const asked = { topic: { kind: 'radar', radiusM: 5000 }, at: MARKTPLATZ, from: null } as const;
    const close = world.stations.filter((s) => distance(s.position, MARKTPLATZ) <= 5400);
    const clue = { id: 'q1', asked, answer: 'yes', endgame: false };
    const { stations } = new Narrowing(world, ZONE_M).remaining([clue]);
    expect(stations).toEqual(close.map((s) => s.id));
    expect(close.length).toBeGreaterThan(50);
  });

  test('„Hält diese Fahrt bei dir?“ trennt sauber nach den Haltestellen der Fahrt', () => {
    const line = region.lines.find((l) => l.ref === 'S4')!;
    const [variant] = line.variants;
    const topic: Topic = { kind: 'match', line: line.id, variant: variant.id };
    const [yes, no] = evaluate(world, { topic, at: MARKTPLATZ, from: null }).outcomes;
    const served = world.stations.filter((s) => yes.keeps(s, ZONE_M)).map((s) => s.id);
    expect(new Set(served)).toEqual(new Set(variant.stations));
    expect(world.stations.filter((s) => no.keeps(s, ZONE_M))).toHaveLength(281 - served.length);
  });
});
