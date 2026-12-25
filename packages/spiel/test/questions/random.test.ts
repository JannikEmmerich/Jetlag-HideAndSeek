import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { judge } from '../../../../tests/helpers/judge.ts';
import { RUNS } from '../../../../tests/helpers/runs.ts';
import { randomWorld, SCALES, shifted, type RandomWorld } from '../../../../tests/helpers/world.ts';
import {
  bboxOfArea,
  distance,
  drawArea,
  drawExclusions,
  evaluate,
  expandBbox,
  inBbox,
  intersection,
  Narrowing,
  Nearest,
  pointInPolygon,
  suggest,
  toVec,
  zoneTouches,
  type Asked,
  type Clue,
  type LonLat,
  type Topic,
} from '../../src/index.ts';

/**
 * Prüft die Eingrenzung in erfundenen Gegenden, im Maßstab einer Stadt und eines Landes.
 * Zum Vergleich beantwortet `judge` jede Frage auf dem einfachsten Weg.
 */

const TOPICS: Record<string, (random: RandomWorld) => Topic> = {
  Radar: ({ dice, zoneM }) => ({ kind: 'radar', radiusM: zoneM * dice.number(0.5, 20) }),
  Thermometer: () => ({ kind: 'thermometer', distanceM: 1000 }),
  'Matching nach Ort': () => ({ kind: 'match', place: 'park' }),
  'Matching nach Gemeinde': () => ({ kind: 'match', level: 'gemeinde' }),
  'Measuring nach Ort': () => ({ kind: 'measure', place: 'park' }),
  'Measuring nach Fluss': () => ({ kind: 'measure', place: 'fluss' }),
  'Measuring nach Gemeindegrenze': () => ({ kind: 'measure', level: 'gemeinde' }),
  'Matching nach selbst gewähltem Ort': (random) => ({
    kind: 'match',
    place: 'park',
    own: anyPlace(random, 'park'),
  }),
  'Matching nach selbst gewählter Gemeinde': ({ dice, region }) => ({
    kind: 'match',
    level: 'gemeinde',
    own: dice.pick(region.adminLevels[0].areas).id,
  }),
  'Measuring nach selbst gewähltem Ort': (random) => ({
    kind: 'measure',
    place: 'park',
    own: anyPlace(random, 'park'),
  }),
  'Measuring nach selbst gewähltem Fluss': ({ dice, region }) => ({
    kind: 'measure',
    place: 'fluss',
    own: dice.pick(region.courses).id,
  }),
  Tentakel: ({ dice, zoneM }) => ({
    kind: 'tentacle',
    place: 'museum',
    radiusM: zoneM * dice.number(2, 30),
  }),
};

function anyPlace({ dice, region }: RandomWorld, type: string): string {
  return dice.pick(region.places.filter((p) => p.type === type)).id;
}

function ask(random: RandomWorld, topic: (random: RandomWorld) => Topic): Asked {
  const { dice, somewhere, world, zoneM } = random;
  // Oft fragt jemand aus der Nähe einer Haltestelle. Dann geht es knapp zu.
  const at = dice.number() < 0.5 ? dice.near(dice.pick(world.stations).position, 3 * zoneM) : somewhere();
  return { topic: topic(random), at, from: somewhere() };
}

/** Eine Frage, bei der die Grenze zwischen zwei Antworten oft nah an `target` liegt */
function askNear(random: RandomWorld, target: LonLat): Asked {
  const { dice, zoneM } = random;
  const at = dice.near(target, 6 * zoneM);
  const kind = dice.whole(1, 3);
  if (kind === 1) {
    return { topic: { kind: 'radar', radiusM: Math.max(1, distance(at, target)) }, at, from: null };
  }
  if (kind === 2) {
    // Beide Enden der Fahrt sind von `target` gleich weit weg.
    const away = zoneM * dice.number(1, 10);
    const [a, b] = [0, dice.number(1, 5)].map((turn) => shifted(target, turn, away));
    return { topic: { kind: 'thermometer', distanceM: 1000 }, at: a, from: b };
  }
  return ask(random, dice.pick(Object.values(TOPICS)));
}

/** Antworten, die nicht zusammenpassen müssen, die meisten davon aus der Endphase */
function guesses(random: RandomWorld, count: number): Clue[] {
  const { dice, world } = random;
  const { position } = dice.pick(world.stations);
  return Array.from({ length: count }, (_, i) => {
    const asked = askNear(random, dice.near(position, random.zoneM));
    const { outcomes } = evaluate(world, asked);
    const answer = outcomes.length > 0 ? dice.pick(outcomes).answer : 'none';
    return { id: `q${i}`, asked, answer, endgame: dice.number() < 0.7 };
  });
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
          return { id: `q${i}`, asked, answer: suggestion?.answer ?? 'none', endgame: false };
        });
        const { stations } = new Narrowing(world, zoneM).remaining(clues);
        expect(stations).toContain(station.id);
      }),
      { numRuns: 200 * RUNS },
    );
  });

  test('die Vorschau sagt genau das voraus, was nach der Antwort übrig bleibt', async () => {
    await fc.assert(
      fc.property(seeds, fc.boolean(), (seed, endgame) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const narrowing = new Narrowing(world, zoneM);
        const clues = guesses(random, dice.whole(0, 3));
        const crossedOut = [dice.pick(world.stations).id];
        const asked = askNear(random, dice.pick(world.stations).position);
        const before = narrowing.remaining(clues, crossedOut);
        const { answers } = narrowing.preview(asked, clues, crossedOut, endgame);
        for (const { answer, stations } of answers) {
          const after = narrowing.remaining([...clues, { id: 'neu', asked, answer, endgame }], crossedOut);
          // Eine Antwort, die nirgends mehr passt, zeigt die Vorschau mit 0 an.
          const newlyImpossible = after.contradiction && !before.contradiction;
          expect(stations).toEqual(newlyImpossible ? [] : after.stations);
        }
      }),
      { numRuns: 60 * RUNS },
    );
  });

  test('bleibt das Team in der Endphase stehen, scheidet seine Haltestelle nie aus', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const station = dice.pick(world.stations);
        const spot = dice.near(station.position, zoneM);
        const clues = Array.from({ length: 10 }, (_, i) => {
          const endgame = i >= 4;
          const asked = askNear(random, spot);
          const here = endgame ? spot : dice.near(station.position, zoneM);
          const answer = suggest(evaluate(world, asked), here, 0, station)?.answer ?? 'none';
          return { id: `q${i}`, asked, answer, endgame };
        });
        const { stations, contradiction } = new Narrowing(world, zoneM).remaining(clues);
        expect(contradiction).toBe(false);
        expect(stations).toContain(station.id);
      }),
      { numRuns: 200 * RUNS },
    );
  });

  test('eine Zone berührt alle Flächen zugleich genau dann, wenn einer ihrer Punkte zu allen Antworten passt', async () => {
    const seen = { together: 0, separate: 0 };
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM, region, edits } = random;
        const centre = random.somewhere();
        // Die Grenzen laufen mitten durch die Zone. Die Antworten dazu sind geraten.
        const answers = Array.from({ length: dice.whole(2, 5) }, () => {
          const asked = askNear(random, dice.near(centre, zoneM));
          const { outcomes } = evaluate(world, asked);
          if (outcomes.length === 0) return [];
          const { answer, area } = dice.pick(outcomes);
          return [{ answer, area: area!, truth: judge(region, edits, asked) }];
        }).flat();
        const areas = answers.map((a) => a.area);
        if (!areas.every((area) => zoneTouches(area, toVec(centre), zoneM))) return;

        const all = zoneTouches(intersection(areas), toVec(centre), zoneM);
        const samples = samplesOf(centre, zoneM);
        if (samples.some((p) => answers.every(({ truth, answer }) => truth(p) === answer))) {
          expect(all).toBe(true);
          seen.together++;
        } else if (all) {
          // Dann liegt der Punkt zwischen den Prüfpunkten, aber nicht weiter weg.
          const closest = Math.max(
            ...samples.map((p) => Math.min(...areas.map((a) => a.margin(toVec(p))))),
          );
          expect(closest).toBeGreaterThan(-GAP * zoneM - 2);
        } else seen.separate++;
      }),
      { numRuns: 400 * RUNS },
    );
    // Beides muss oft genug vorkommen, sonst beweist der Test nichts.
    expect(seen.together).toBeGreaterThan(50);
    expect(seen.separate).toBeGreaterThan(10);
  });

  test('bei einem Widerspruch stimmt, welche Korrektur helfen würde', async () => {
    let contradictions = 0;
    await fc.assert(
      fc.property(seeds, (seed) => {
        const random = randomWorld(seed, scale);
        const narrowing = new Narrowing(random.world, random.zoneM);
        const clues = guesses(random, random.dice.whole(2, 6));
        const { stations, contradiction, suspects } = narrowing.remaining(clues);
        if (contradiction) contradictions++;
        if (stations.length > 0 && !contradiction) {
          expect(suspects).toEqual([]);
          return;
        }
        const helpful = clues.flatMap((clue) => {
          const rest = narrowing.remaining(clues.filter((c) => c !== clue));
          const count = rest.contradiction ? 0 : rest.stations.length;
          return count > 0 ? [[clue.id, count]] : [];
        });
        expect(suspects.map((s) => [s.question, s.stations]).sort()).toEqual(helpful.sort());
        const counts = suspects.map((s) => s.stations);
        expect(counts).toEqual([...counts].sort((a, b) => b - a));
      }),
      { numRuns: 400 * RUNS },
    );
    expect(contradictions).toBeGreaterThan(5);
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
      fc.property(seeds, fc.boolean(), (seed, withEndgame) => {
        const random = randomWorld(seed, scale);
        const { world, dice, zoneM } = random;
        const window = expandBbox(bboxOfArea(random.region.area), zoneM);
        const hidden = dice.pick(world.stations);
        const spot = dice.near(hidden.position, zoneM);
        const clues = Array.from({ length: dice.whole(1, 6) }, (_, i) => {
          // Erst in der Endphase bleibt das Team an einem Ort.
          const endgame = withEndgame && i >= 2;
          const asked = endgame ? askNear(random, spot) : ask(random, dice.pick(Object.values(TOPICS)));
          const here = endgame ? spot : dice.near(hidden.position, zoneM);
          const answer = suggest(evaluate(world, asked), here, 0, hidden)?.answer ?? 'none';
          return { id: `q${i}`, asked, answer, endgame };
        });
        const narrowing = new Narrowing(world, zoneM);
        const allowed = narrowing.areasToTouch(clues);
        const { area, lines } = drawExclusions(allowed, zoneM, window);
        const border = new Nearest([lines], (all) => all);
        const check = (p: LonLat, possible: () => boolean) => {
          // Dichter am Rand kann die Zeichnung danebenliegen, siehe oben.
          if (!inBbox(p, window) || border.distance(toVec(p)) < zoneM / 2) return;
          expect(area.some((polygon) => pointInPolygon(p, polygon))).toBe(!possible());
        };
        const { stations } = narrowing.remaining(clues);
        for (const { id, position } of world.stations) check(position, () => stations.includes(id));
        for (let i = 0; i < 60; i++) {
          const p = i < 40 ? random.somewhere() : dice.near(hidden.position, 2 * zoneM);
          check(p, () => allowed.every((one) => zoneTouches(one, toVec(p), zoneM)));
        }
      }),
      { numRuns: 15 * RUNS },
    );
  });
});
