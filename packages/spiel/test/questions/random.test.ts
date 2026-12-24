import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { judge } from '../../../../tests/helpers/judge.ts';
import { randomWorld, SCALES, shifted, type RandomWorld } from '../../../../tests/helpers/world.ts';
import {
  bboxOfArea,
  distance,
  drawArea,
  drawExclusions,
  evaluate,
  expandBbox,
  inBbox,
  Narrowing,
  Nearest,
  pointInPolygon,
  suggest,
  toVec,
  zoneTouches,
  type Asked,
  type LonLat,
  type Topic,
} from '../../src/index.ts';

/**
 * Prüft die Eingrenzung in erfundenen Gegenden, im Maßstab einer Stadt und eines Landes.
 * Zum Vergleich beantwortet `judge` jede Frage auf dem einfachsten Weg.
 */

/** Mehr Durchläufe zum Suchen nach seltenen Fehlern: `RUNS=50 npx vitest run …` */
const RUNS = Number(process.env.RUNS ?? 1);

const TOPICS: Record<string, (random: RandomWorld) => Topic> = {
  Radar: ({ dice, zoneM }) => ({ kind: 'radar', radiusM: zoneM * dice.number(0.5, 20) }),
  Thermometer: () => ({ kind: 'thermometer', distanceM: 1000 }),
  'Matching nach Ort': () => ({ kind: 'match', place: 'park' }),
  'Matching nach Gemeinde': () => ({ kind: 'match', level: 'gemeinde' }),
  'Measuring nach Ort': () => ({ kind: 'measure', place: 'park' }),
  'Measuring nach Fluss': () => ({ kind: 'measure', place: 'fluss' }),
  'Measuring nach Gemeindegrenze': () => ({ kind: 'measure', level: 'gemeinde' }),
  Tentakel: ({ dice, zoneM }) => ({
    kind: 'tentacle',
    place: 'museum',
    radiusM: zoneM * dice.number(2, 30),
  }),
};

function ask(random: RandomWorld, topic: (random: RandomWorld) => Topic): Asked {
  const { dice, somewhere, world, zoneM } = random;
  // Oft fragt jemand aus der Nähe einer Haltestelle. Dann geht es knapp zu.
  const at = dice.number() < 0.5 ? dice.near(dice.pick(world.stations).position, 3 * zoneM) : somewhere();
  return { topic: topic(random), at, from: somewhere() };
}

const seeds = fc.integer({ min: 0, max: 2 ** 31 });
const scales = Object.keys(SCALES) as (keyof typeof SCALES)[];

/** Punkte in der ganzen Zone, bis genau an den Rand */
function samplesOf(centre: LonLat, radiusM: number): LonLat[] {
  const points = [centre];
  for (let ring = 1; ring <= RINGS; ring++) {
    for (let i = 0; i < SPOKES; i++) {
      points.push(shifted(centre, ((i + ring / 2) / SPOKES) * 2 * Math.PI, (radiusM * ring) / RINGS));
    }
  }
  return points;
}
const RINGS = 10;
const SPOKES = 40;
/** So weit ist es in der Zone höchstens bis zum nächsten Prüfpunkt, als Anteil am Radius. */
const GAP = Math.hypot(1 / RINGS / 2, Math.PI / SPOKES);

describe.each(scales)('Maßstab %s', (scale) => {
  test.each(Object.entries(TOPICS))('%s: Vorschlag stimmt an jedem Punkt', async (_, topic) => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const asked = ask(random, topic);
        const evaluation = evaluate(random.world, asked);
        if (evaluation.outcomes.length === 0) return;
        const truth = judge(random.region, random.edits, asked);
        for (let i = 0; i < 10; i++) {
          const here = random.somewhere();
          const suggestion = suggest(evaluation, here, 0, undefined)!;
          // Genau auf der Grenze darf die Rundung entscheiden.
          if (suggestion.marginM! > 0.1) {
            expect(suggestion.answer).toBe(truth(here));
          }
        }
      }),
      { numRuns: 40 * RUNS },
    );
  });

  test.each(Object.entries(TOPICS))(
    '%s: eine Haltestelle bleibt genau dann, wenn ihre Zone die Fläche berührt',
    async (_, topic) => {
      await fc.assert(
        fc.property(seeds, (seed) => {
          const random = randomWorld(seed, scale);
          const asked = ask(random, topic);
          const { outcomes } = evaluate(random.world, asked);
          if (outcomes.length === 0) return;
          const truth = judge(random.region, random.edits, asked);
          for (const station of random.world.stations.slice(0, 4)) {
            const samples = samplesOf(station.position, random.zoneM);
            const found = new Set(samples.map(truth));
            for (const { answer, area, keeps } of outcomes) {
              const kept = keeps(station, random.zoneM);
              if (found.has(answer)) expect(kept, `${answer} bei ${station.id}`).toBe(true);
              else if (kept) {
                // Dann liegt die Fläche zwischen den Prüfpunkten, aber nicht weiter weg.
                const closest = Math.max(...samples.map((p) => area!.margin(toVec(p))));
                expect(closest).toBeGreaterThan(-GAP * random.zoneM - 2);
              }
            }
          }
        }),
        { numRuns: 15 * RUNS },
      );
    },
  );

  test('der Abstand zum Rand ändert sich pro Meter Weg um höchstens einen Meter', async () => {
    await fc.assert(
      fc.property(seeds, fc.constantFrom(...Object.values(TOPICS)), (seed, topic) => {
        const random = randomWorld(seed, scale);
        const { outcomes } = evaluate(random.world, ask(random, topic));
        for (let i = 0; i < 20; i++) {
          const a = random.somewhere();
          const b = random.dice.near(a, random.zoneM);
          for (const { area } of outcomes) {
            const change = Math.abs(area!.margin(toVec(a)) - area!.margin(toVec(b)));
            expect(change).toBeLessThanOrEqual(distance(a, b) + 0.2);
          }
        }
      }),
      { numRuns: 100 * RUNS },
    );
  });

  test('die richtige Haltestelle scheidet nie aus, auch wenn das Team ständig umherläuft', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const station = dice.pick(world.stations);
        const clues = Array.from({ length: 12 }, (_, i) => {
          const asked = ask(random, dice.pick(Object.values(TOPICS)));
          // Für jede Antwort steht das Team woanders, gern auch genau am Rand der Zone.
          const here = dice.near(station.position, zoneM);
          const suggestion = suggest(evaluate(world, asked), here, 0, station);
          return { id: `q${i}`, asked, answer: suggestion?.answer ?? 'none' };
        });
        const { stations } = new Narrowing(world, zoneM).remaining(clues);
        expect(stations).toContain(station.id);
      }),
      { numRuns: 200 * RUNS },
    );
  });

  test('die Vorschau sagt genau das voraus, was nach der Antwort übrig bleibt', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const topics = Object.values(TOPICS);
        const narrowing = new Narrowing(world, zoneM);
        const first = ask(random, dice.pick(topics));
        const { outcomes } = evaluate(world, first);
        const clues = outcomes.length > 0 ? [{ id: 'q1', asked: first, answer: dice.pick(outcomes).answer }] : [];
        const crossedOut = [dice.pick(world.stations).id];
        const asked = ask(random, dice.pick(topics));
        for (const { answer, stations } of narrowing.preview(asked, clues, crossedOut).answers) {
          const after = [...clues, { id: `q2-${answer}`, asked, answer }];
          expect(narrowing.remaining(after, crossedOut).stations).toEqual(stations);
        }
      }),
      { numRuns: 60 * RUNS },
    );
  });

  test('die gezeichnete Fläche passt zu den Antworten', async () => {
    await fc.assert(
      fc.property(seeds, fc.constantFrom(...Object.values(TOPICS)), (seed, topic) => {
        const random = randomWorld(seed, scale);
        const window = expandBbox(bboxOfArea(random.region.area), random.zoneM);
        const { outcomes } = evaluate(random.world, ask(random, topic));
        if (outcomes.length === 0) return;
        const { area } = random.dice.pick(outcomes);
        const drawing = drawArea(area!.margin, window);
        for (const line of drawing.lines) {
          for (const p of line) expect(Math.abs(area!.margin(toVec(p)))).toBeLessThan(random.zoneM / 20);
        }
        for (let i = 0; i < 50; i++) {
          const p: LonLat = [
            random.dice.number(window[0], window[2]),
            random.dice.number(window[1], window[3]),
          ];
          const margin = area!.margin(toVec(p));
          // Die Zeichnung besteht aus Feldern, die in diesen Gegenden bis zu eine Zone breit
          // sind. Weiter als ein halbes Feld kann sie nicht danebenliegen.
          if (Math.abs(margin) < random.zoneM / 2) continue;
          expect(drawing.area.some((polygon) => pointInPolygon(p, polygon))).toBe(margin > 0);
        }
      }),
      { numRuns: 40 * RUNS },
    );
  });

  test('alle Ausschlüsse zusammen lassen genau das frei, was noch möglich ist', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const window = expandBbox(bboxOfArea(random.region.area), zoneM);
        const hidden = dice.pick(world.stations);
        const allowed = Array.from({ length: dice.whole(1, 6) }).flatMap(() => {
          const evaluation = evaluate(world, ask(random, dice.pick(Object.values(TOPICS))));
          const answer = suggest(evaluation, dice.near(hidden.position, zoneM), 0, hidden)?.answer;
          return evaluation.outcomes.find((o) => o.answer === answer)?.area ?? [];
        });
        const { area, lines } = drawExclusions(allowed, zoneM, window);
        const border = new Nearest([lines], (all) => all);
        const spots = [
          ...world.stations.map((s) => s.position),
          ...Array.from({ length: 40 }, () => random.somewhere()),
          ...Array.from({ length: 20 }, () => dice.near(hidden.position, 2 * zoneM)),
        ];
        for (const p of spots.filter((spot) => inBbox(spot, window))) {
          // Dichter am Rand kann die Zeichnung danebenliegen, siehe oben.
          if (border.distance(toVec(p)) < zoneM / 2) continue;
          const possible = allowed.every((one) => zoneTouches(one, toVec(p), zoneM));
          expect(area.some((polygon) => pointInPolygon(p, polygon))).toBe(!possible);
        }
      }),
      { numRuns: 10 * RUNS },
    );
  });
});
