import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  RuleError,
  seesPositions,
  sharesPosition,
  type Action,
  type GameView,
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

const action: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      type: fc.constant('chooseStation' as const),
      round: fc.constantFrom(1, 1, 1, 2),
      station: fc.constantFrom('n1', 'n2', 'n3'),
    }),
  },
  { weight: 2, arbitrary: fc.record({ type: fc.constantFrom('pause' as const, 'resume' as const) }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant('joinTeam' as const), team }) },
  {
    weight: 2,
    arbitrary: fc.record({
      type: fc.constant('answerRequest' as const),
      player,
      accept: fc.boolean(),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ type: fc.constantFrom('leave' as const, 'abortRound' as const) }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('startRound' as const), team }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('removePlayer' as const), player }) },
  {
    weight: 1,
    arbitrary: fc.record({
      type: fc.constant('setSpeed' as const),
      speed: fc.constantFrom(1, 10, 60),
    }),
  },
);

const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('pass' as const), ms: fc.integer({ min: 0, max: 20 * MINUTE }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('join' as const), name: fc.constantFrom('Eva', 'Finn'), team }) },
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant('act' as const),
      player,
      action,
      ago: fc.constantFrom(0, 0, MINUTE, 15 * MINUTE),
    }),
  },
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
    await fc.assert(
      fc.property(fc.array(step, { minLength: 5, maxLength: 40 }), (steps) => {
        const one = play(steps, (id) => id);
        const other = play(steps, (id) => swapped[id]);
        expect(JSON.stringify(other.seen)).toBe(JSON.stringify(one.seen));
        const text = JSON.stringify(one.seen.others);
        for (const { name } of Object.values(STATIONS)) expect(text).not.toContain(name);
        if (one.match.log.some((r) => r.event.type === 'stationChosen')) secrets++;
      }),
      { numRuns: 300 },
    );
    // Ohne gewählte Haltestellen würde der Vergleich nichts beweisen.
    expect(secrets).toBeGreaterThan(100);
  });

  test('ein Neustart ergibt denselben Stand', async () => {
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const { match } = play(steps, (id) => id);
        expect(match.replayed()).toEqual(match.state);
      }),
    );
  });

  test('es ist immer jemand versteckt, und jedes Team hat jemanden', async () => {
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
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
