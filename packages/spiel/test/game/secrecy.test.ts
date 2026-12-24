import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  elapsed,
  gameTime,
  RuleError,
  seesPositions,
  sharesPosition,
  type Action,
  type GameView,
  type LonLat,
  type Topic,
} from '@app/spiel';
import { Match, MINUTE, startedMatch, STATIONS } from '../../../../tests/helpers/match.ts';

describe('Was Suchende sehen', () => {
  test('nur, ob die Versteckzeit um und noch keine Haltestelle gewählt ist', () => {
    const chosen = startedMatch();
    const missing = startedMatch();
    chosen.match.choose(chosen.cem, 'n1');
    // Während der Versteckzeit verrät die App nicht einmal, dass schon gewählt ist.
    expect(chosen.match.view(chosen.anna)).toEqual(missing.match.view(missing.anna));
    chosen.match.pass(30 * MINUTE);
    missing.match.pass(30 * MINUTE);
    expect(chosen.match.seeker(chosen.anna).round.stationMissing).toBe(false);
    expect(missing.match.seeker(missing.anna).round.stationMissing).toBe(true);
  });

  test('ob jemand die App offen hat, steht nur in der Lobby', () => {
    const { match, anna, cem } = startedMatch();
    expect(match.view(anna, [anna, cem])).toEqual(match.view(anna, [anna]));
    match.act(anna, { type: 'abortRound' });
    expect(match.view(anna, [anna, cem])).toMatchObject({ online: [anna, cem] });
  });

  test('Standorte kommen nur von Suchenden und gehen ans versteckte Team nur, wenn das an ist', () => {
    const { match, anna, cem } = startedMatch();
    const eva = match.join('Eva', { id: 't2' });
    expect([anna, cem, eva].map((p) => sharesPosition(match.state, p))).toEqual([true, false, false]);
    expect([anna, cem, eva].map((p) => seesPositions(match.state, p))).toEqual([true, true, false]);
    const off = startedMatch({ settings: { seekersVisible: false } });
    expect(seesPositions(off.match.state, off.cem)).toBe(false);
    expect(seesPositions(off.match.state, off.anna)).toBe(true);
    match.act(anna, { type: 'abortRound' });
    expect(sharesPosition(match.state, anna)).toBe(false);
  });
});

/** Ein Schritt eines zufälligen Spielverlaufs */
type Step =
  | { kind: 'pass'; ms: number }
  | { kind: 'join'; name: string; team: string }
  | { kind: 'act'; player: string; action: Action; ago: number };

const player = fc.constantFrom('p1', 'p2', 'p3', 'p4', 'p5', 'p6');
const team = fc.constantFrom('t1', 't2', 't3');
const station = fc.constantFrom('n1', 'n2', 'n3');
const round = fc.constantFrom(1, 1, 1, 1, 2);
const question = fc.constantFrom('q1', 'q1', 'q1', 'q2', 'q2', 'q3');
const position = fc.constantFrom<LonLat>([8.01, 49.01], [8.04, 49.03], [8.2, 49.1]);

const topic = fc.constantFrom<Topic>(
  { kind: 'match', place: 'park' },
  { kind: 'match', line: 'r1/1', variant: 'r10' },
  { kind: 'measure', place: 'gewaesser' },
  { kind: 'radar', radiusM: 2000 },
  { kind: 'radar', radiusM: 5000 },
  { kind: 'thermometer', distanceM: 1000 },
  { kind: 'photo', text: 'Ein Baum' },
  { kind: 'free', text: 'Wie hoch?', draw: 3, keep: 1 },
);

const answer = fc.constantFrom(
  { choice: 'yes' },
  { choice: 'yes' },
  { choice: 'no' },
  { photo: null },
  { text: 'hoch' },
);

const type = <T extends Action['type']>(...types: T[]) => fc.constantFrom(...types);

/** Was die Suchenden tun */
const seeking: fc.Arbitrary<Action> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ type: type('ask'), round, topic, position }) },
  { weight: 1, arbitrary: fc.record({ type: type('correct'), round, question, answer }) },
  { weight: 1, arbitrary: fc.record({ type: type('startTrip'), round, position }) },
  { weight: 1, arbitrary: fc.record({ type: type('cancelTrip'), round }) },
  {
    weight: 1,
    arbitrary: fc.record({
      type: type('markStations'),
      round,
      stations: fc.array(station, { minLength: 1, maxLength: 3 }),
      excluded: fc.boolean(),
    }),
  },
);

/** Was das versteckte Team tut */
const hiding: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ type: type('chooseStation'), round, station }) },
  { weight: 8, arbitrary: fc.record({ type: type('answer'), round, question, answer }) },
  { weight: 1, arbitrary: fc.record({ type: type('refuse', 'swap'), round, question }) },
  { weight: 1, arbitrary: fc.record({ type: type('correct'), round, question, answer }) },
);

const managing: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ type: type('pause', 'resume') }) },
  { weight: 2, arbitrary: fc.record({ type: type('joinTeam'), team }) },
  {
    weight: 2,
    arbitrary: fc.record({ type: type('answerRequest'), player, accept: fc.boolean() }),
  },
  { weight: 1, arbitrary: fc.record({ type: type('leave', 'abortRound') }) },
  { weight: 1, arbitrary: fc.record({ type: type('startRound'), team }) },
  { weight: 1, arbitrary: fc.record({ type: type('removePlayer'), player }) },
  {
    weight: 1,
    arbitrary: fc.record({ type: type('setSpeed'), speed: fc.constantFrom(1, 10, 60) }),
  },
);

/** Meist tut es jemand, der es auch darf. Sonst käme kaum eine Runde in Gang. */
const act = (action: fc.Arbitrary<Action>, ...usual: string[]): fc.Arbitrary<Step> =>
  fc.record({
    kind: fc.constant('act' as const),
    player: usual.length === 0
      ? player
      : fc.oneof({ weight: 5, arbitrary: fc.constantFrom(...usual) }, { weight: 1, arbitrary: player }),
    action,
    ago: fc.constantFrom(0, 0, MINUTE, 15 * MINUTE),
  });

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('pass' as const),
      ms: fc.integer({ min: 0, max: 20 * MINUTE }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('join' as const),
      name: fc.constantFrom('Eva', 'Finn'),
      team,
    }),
  },
  { weight: 6, arbitrary: act(seeking, 'p1', 'p2') },
  { weight: 6, arbitrary: act(hiding, 'p3', 'p4') },
  { weight: 2, arbitrary: act(managing) },
);

const anySteps = fc.array(step, { minLength: 5, maxLength: 80, size: 'max' });
/** Beim halben Teil läuft die Suche schon. So kommen in jedem Lauf viele Fragen vor. */
const steps = fc.oneof(
  anySteps,
  fc.tuple(station, anySteps).map(([station, rest]): Step[] => [
    { kind: 'act', player: 'p3', action: { type: 'chooseStation', round: 1, station }, ago: 0 },
    { kind: 'pass', ms: 30 * MINUTE },
    ...rest,
  ]),
);

interface Seen {
  /** Alles, was Suchende und Wartende der Reihe nach zu sehen bekamen */
  others: GameView[][];
  /** Fehler, die Suchende und Wartende gemeldet bekamen */
  errors: string[];
}

function play(steps: Step[], rename: (station: string) => string): { match: Match; seen: Seen } {
  const { match } = startedMatch({ testMode: true });
  const seen: Seen = { others: [], errors: [] };
  for (const current of steps) {
    let hiding = false;
    try {
      if (current.kind === 'pass') match.pass(current.ms);
      else if (current.kind === 'join') match.join(current.name, { id: current.team });
      else {
        const { action } = current;
        hiding = match.state.players.some((p) => p.id === current.player)
          && match.view(current.player).role === 'hider';
        match.act(
          current.player,
          action.type === 'chooseStation' ? { ...action, station: rename(action.station) } : action,
          match.at - current.ago,
        );
      }
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      if (!hiding) seen.errors.push(error.message);
    }
    seen.others.push(
      match.state.players.map((p) => match.view(p.id)).filter((v) => v.role !== 'hider'),
    );
  }
  return { match, seen };
}

describe('zufällige Spielverläufe', () => {
  test('mit anderen Haltestellen sehen die Suchenden genau dasselbe', async () => {
    const swapped: Record<string, string> = { n1: 'n2', n2: 'n3', n3: 'n1' };
    let secrets = 0;
    let answers = 0;
    await fc.assert(
      fc.property(steps, (steps) => {
        const one = play(steps, (id) => id);
        const other = play(steps, (id) => swapped[id]);
        expect(JSON.stringify(other.seen)).toBe(JSON.stringify(one.seen));
        const text = JSON.stringify(one.seen.others);
        for (const { name } of Object.values(STATIONS)) expect(text).not.toContain(name);
        if (one.match.log.some((r) => r.event.type === 'stationChosen')) secrets++;
        if (one.match.log.some((r) => r.event.type === 'questionAnswered')) answers++;
      }),
      { numRuns: 300 },
    );
    // Ohne gewählte Haltestellen und beantwortete Fragen würde der Vergleich nichts beweisen.
    expect(secrets).toBeGreaterThan(200);
    expect(answers).toBeGreaterThan(75);
  });

  test('höchstens eine Frage ist offen, unterwegs sind nur Suchende, und es zählt nie zu viel Zeit', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { state, at } = play(steps, (id) => id).match;
        if (!state.round) return;
        const { questions, trips, counted, hidingEndsAt, hidingTeam } = state.round;
        for (const trip of trips) {
          const { team } = state.players.find((p) => p.id === trip.player)!;
          expect(team).not.toBe(hidingTeam);
        }
        expect(questions.filter((q) => q.status === 'open').length).toBeLessThanOrEqual(1);
        expect(questions.map((q) => q.id)).toEqual(questions.map((_, i) => `q${i + 1}`));
        const now = gameTime(state.clock, at);
        const time = elapsed(counted, now);
        expect(time).toBeGreaterThanOrEqual(0);
        expect(time).toBeLessThanOrEqual(Math.max(0, now - hidingEndsAt));
      }),
    );
  });

  test('ein Neustart ergibt denselben Stand', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { match } = play(steps, (id) => id);
        expect(match.replayed()).toEqual(match.state);
      }),
    );
  });

  test('es ist immer jemand versteckt, und jedes Team hat jemanden', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { state } = play(steps, (id) => id).match;
        const used = new Set(state.players.flatMap((p) => [p.team, p.request]));
        for (const { id } of state.teams) expect(used).toContain(id);
        for (const { team, request } of state.players) {
          for (const id of [team, request]) {
            if (id !== null) expect(state.teams.map((t) => t.id)).toContain(id);
          }
        }
        if (state.round) {
          expect(state.players.some((p) => p.team === state.round!.hidingTeam)).toBe(true);
        }
      }),
    );
  });
});
