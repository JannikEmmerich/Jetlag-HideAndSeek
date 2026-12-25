import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  elapsed,
  gameTime,
  noticeFor,
  RuleError,
  seesPositions,
  sharesPosition,
  viewFor,
  type Action,
  type GameView,
  type LonLat,
  type Topic,
} from '@app/spiel';
import { Match, MINUTE, startedMatch, STATIONS } from '../../../../tests/helpers/match.ts';
import { RUNS } from '../../../../tests/helpers/runs.ts';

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

  test('der Hinweis auf die Endphase steht nur in der Sicht des versteckten Teams', () => {
    const { match, anna, cem } = startedMatch();
    const eva = match.join('Eva', { id: 't2' });
    const approach = { ready: true, count: { inside: 2, total: 3, unknown: 0 } };
    const view = (state: Match['state'], player: string, hint = approach) =>
      viewFor(state, player, new Set(), hint);
    expect(view(match.state, cem)).toMatchObject({ round: { approach } });
    for (const player of [anna, eva]) expect(view(match.state, player)).toEqual(match.view(player));
    // Wer nicht sehen soll, wo die Suchenden sind, erfährt auch nicht, wie viele schon da sind.
    const off = startedMatch({ settings: { seekersVisible: false } });
    expect(view(off.match.state, off.cem)).toMatchObject({
      round: { approach: { ready: true, count: null } },
    });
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
/** 0 steht für die laufende Runde, „q0“ für die letzte Frage und „c0“ für den letzten Fluch. */
const round = fc.constantFrom(0, 0, 0, 0, 0, 0, 1);
const question = fc.constantFrom('q0', 'q0', 'q0', 'q0', 'q1');
const position = fc.constantFrom<LonLat>([8.01, 49.01], [8.04, 49.03], [8.2, 49.1]);

const topic = fc.constantFrom<Topic>(
  { kind: 'match', place: 'park' },
  { kind: 'match', place: 'park', own: 'w1' },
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
const curse = fc.constantFrom('c0', 'c0', 'c1');
const minutes = fc.constantFrom(0, 15);

/** „Gefunden“ melden, bestätigen oder ablehnen dürfen beide Seiten. */
const finding: fc.Arbitrary<Action> = fc.oneof(
  { weight: 1, arbitrary: fc.record({ type: type('claimFound'), round }) },
  { weight: 3, arbitrary: fc.record({ type: type('answerClaim'), round, accept: fc.boolean() }) },
);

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
  { weight: 1, arbitrary: fc.record({ type: type('markCurse'), round, curse, done: fc.boolean() }) },
  { weight: 1, arbitrary: finding },
);

/** Was das versteckte Team tut */
const hiding: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ type: type('chooseStation'), round, station }) },
  { weight: 8, arbitrary: fc.record({ type: type('answer'), round, question, answer }) },
  { weight: 1, arbitrary: fc.record({ type: type('refuse', 'swap'), round, question }) },
  { weight: 1, arbitrary: fc.record({ type: type('correct'), round, question, answer }) },
  { weight: 2, arbitrary: fc.record({ type: type('startMove', 'startEndgame'), round }) },
  { weight: 1, arbitrary: fc.record({ type: type('cancelEndgame'), round }) },
  {
    weight: 1,
    arbitrary: fc.record({
      type: type('sendCurse'),
      round,
      text: fc.constant('Hüpft'),
      minutes: fc.constantFrom(null, 10),
    }),
  },
  { weight: 1, arbitrary: finding },
);

const managing: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ type: type('pause', 'resume', 'resume') }) },
  { weight: 2, arbitrary: fc.record({ type: type('joinTeam'), team }) },
  {
    weight: 2,
    arbitrary: fc.record({ type: type('answerRequest'), player, accept: fc.boolean() }),
  },
  { weight: 1, arbitrary: fc.record({ type: type('leave', 'abortRound', 'endGame') }) },
  { weight: 2, arbitrary: fc.record({ type: type('startRound'), team }) },
  { weight: 1, arbitrary: fc.record({ type: type('setBonus'), round, minutes }) },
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
  /** Push-Nachrichten an sie */
  notices: string[];
}

/** Setzt für 0 die laufende Runde ein, für „q0“ die letzte Frage und für „c0“ den letzten Fluch. */
function resolved(action: Action, { round, roundsEver }: Match['state']): Action {
  const text = JSON.stringify(action)
    .replace('"round":0', `"round":${roundsEver}`)
    .replace('"q0"', `"q${Math.max(1, round?.questions.length ?? 1)}"`)
    .replace('"c0"', `"c${Math.max(1, round?.curses.length ?? 1)}"`);
  return JSON.parse(text) as Action;
}

function play(steps: Step[], rename: (station: string) => string): { match: Match; seen: Seen } {
  const { match } = startedMatch({ testMode: true });
  const seen: Seen = { others: [], errors: [], notices: [] };
  match.onEvent = (event, before) => {
    const notice = noticeFor(event, before, null);
    const others = notice?.to.filter((id) => viewFor(before, id, new Set()).role !== 'hider');
    if (others && others.length > 0) {
      seen.notices.push(`${others.join()}: ${notice!.title}, ${notice!.body}`);
    }
  };
  for (const current of steps) {
    let hiding = false;
    try {
      if (current.kind === 'pass') match.pass(current.ms);
      else if (current.kind === 'join') match.join(current.name, { id: current.team });
      else {
        const action = resolved(current.action, match.state);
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

/**
 * Nimmt aus einer Sicht heraus, was nach den Regeln aufgedeckt ist: Haltestellen nach einem
 * Umzug und nach einer gespielten Runde. Zurück bleibt nur, dass dort etwas stand.
 */
function withoutRevealed(view: GameView): unknown {
  const results = view.results.map((r) => ({ ...r, station: '…' }));
  if (view.role !== 'seeker') return { ...view, results };
  return { ...view, results, round: { ...view.round, revealed: view.round.revealed.length } };
}

describe('zufällige Spielverläufe', () => {
  test('mit anderen Haltestellen sehen die Suchenden genau dasselbe', async () => {
    const swapped: Record<string, string> = { n1: 'n2', n2: 'n3', n3: 'n1' };
    const counts = new Map<string, number>();
    await fc.assert(
      fc.property(steps, (steps) => {
        const [one, other] = [(id: string) => id, (id: string) => swapped[id]].map((rename) => {
          const { match, seen } = play(steps, rename);
          return { match, seen: { ...seen, others: seen.others.map((v) => v.map(withoutRevealed)) } };
        });
        const text = JSON.stringify(one.seen);
        expect(JSON.stringify(other.seen)).toBe(text);
        for (const { name } of Object.values(STATIONS)) expect(text).not.toContain(name);
        for (const type of new Set(one.match.log.map((r) => r.event.type))) {
          counts.set(type, (counts.get(type) ?? 0) + 1);
        }
      }),
      { numRuns: 600 * RUNS },
    );
    // Kämen diese Ereignisse kaum vor, würde der Vergleich nichts beweisen.
    const least = {
      stationChosen: 400,
      questionAnswered: 150,
      curseSent: 60,
      endgameStarted: 60,
      moveStarted: 25,
      foundConfirmed: 10,
    };
    for (const [type, count] of Object.entries(least)) {
      expect(counts.get(type), type).toBeGreaterThan(count);
    }
  });

  test('aufgedeckt ist genau, wovon das Team weggezogen ist oder wo es gefunden wurde', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { match, seen } = play(steps, (id) => id);
        const { round, results } = match.state;
        for (const view of seen.others.at(-1)!) {
          expect(view.results).toEqual(results);
          if (view.role !== 'seeker' || !round) continue;
          expect(view.round.revealed).toEqual(round.revealed);
          if (round.station) expect(view.round.revealed).not.toContainEqual(round.station);
        }
      }),
      { numRuns: 100 * RUNS },
    );
  });

  test('höchstens eine Frage ist offen, unterwegs sind nur Suchende, und es zählt nie zu viel Zeit', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { state, at } = play(steps, (id) => id).match;
        if (!state.round) return;
        const { questions, trips, counted, station, phase, hidingTeam } = state.round;
        for (const trip of trips) {
          const { team } = state.players.find((p) => p.id === trip.player)!;
          expect(team).not.toBe(hidingTeam);
        }
        expect(questions.filter((q) => q.status === 'open').length).toBeLessThanOrEqual(1);
        expect(questions.map((q) => q.id)).toEqual(questions.map((_, i) => `q${i + 1}`));
        const now = gameTime(state.clock, at);
        const time = elapsed(counted, now);
        expect(time).toBeGreaterThanOrEqual(0);
        expect(time).toBeLessThanOrEqual(now - (counted.at(0)?.from ?? now));
        // Die Abschnitte folgen aufeinander, und nur der letzte darf noch laufen.
        counted.forEach(({ from, to }, i) => {
          if (i < counted.length - 1) expect(to).not.toBeNull();
          if (to !== null) expect(to).toBeGreaterThanOrEqual(from);
          if (i > 0) expect(from).toBeGreaterThanOrEqual(counted[i - 1].to!);
        });
        const runs = counted.at(-1)?.to === null;
        if (!station || phase === 'moving' || phase === 'hiding') expect(runs).toBe(false);
        else expect(runs).toBe(!questions.some((q) => q.status === 'open' && q.late));
      }),
      { numRuns: 100 * RUNS },
    );
  });

  test('ein Neustart ergibt denselben Stand', async () => {
    await fc.assert(
      fc.property(steps, (steps) => {
        const { match } = play(steps, (id) => id);
        expect(match.replayed()).toEqual(match.state);
      }),
      { numRuns: 100 * RUNS },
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
      { numRuns: 100 * RUNS },
    );
  });
});
