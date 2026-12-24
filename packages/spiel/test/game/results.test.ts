import { describe, expect, test } from 'vitest';
import { ranking, type Result } from '@app/spiel';
import { MINUTE, searchingMatch, type MatchOptions } from '../../../../tests/helpers/match.ts';

/** Eine gespielte Runde: Blau war 20 Minuten versteckt. */
function playedMatch(options: MatchOptions = {}) {
  const game = searchingMatch(options);
  const { match, anna, cem, act } = game;
  match.pass(20 * MINUTE);
  act(anna, { type: 'claimFound' });
  act(cem, { type: 'answerClaim', accept: true });
  return {
    ...game,
    bonus: (player: string, minutes: number, round = 1) =>
      match.act(player, { type: 'setBonus', round, minutes }),
  };
}

describe('Zeitboni', () => {
  test('trägt das Team ein, das versteckt war, auch später und noch einmal', () => {
    const { match, ben, cem, dora, anna, bonus } = playedMatch();
    expect(match.view(ben).results[0].bonusMinutes).toBeNull();
    expect(() => bonus(ben, 15)).toThrow('Die Zeitboni trägt „Blau“ ein.');
    bonus(dora, 15);
    expect(match.view(ben).results[0].bonusMinutes).toBe(15);
    expect(bonus(cem, 15)).toEqual([]);
    match.act(anna, { type: 'startRound', team: 't1' });
    bonus(cem, 0);
    expect(match.view(ben).results[0].bonusMinutes).toBe(0);
    expect(() => bonus(cem, 5, 2)).toThrow('Zu dieser Runde gibt es kein Ergebnis.');
  });

  test('notfalls trägt sie der Host ein', () => {
    const { match, anna, bonus } = playedMatch();
    bonus(anna, 30);
    expect(match.state.results[0].bonusMinutes).toBe(30);
  });
});

describe('Rangliste', () => {
  const result = (team: string, minutes: number, bonusMinutes: number | null = null) => ({
    team: { id: team, name: team, colour: 0 },
    timeMs: minutes * MINUTE,
    bonusMinutes,
  });
  const places = (results: Pick<Result, 'team' | 'timeMs' | 'bonusMinutes'>[]) =>
    ranking(results).map(({ place, best }) => [place, best.team.id, best.timeMs / MINUTE]);

  test('es zählt nur die längste einzelne Runde, Zeitboni eingerechnet', () => {
    expect(
      places([result('a', 60), result('b', 50, 15), result('a', 40), result('a', 10, 30)]),
    ).toEqual([
      [1, 'b', 50],
      [2, 'a', 60],
    ]);
  });

  test('gleiche Zeiten teilen sich den Platz, der nächste bleibt frei', () => {
    expect(places([result('a', 30), result('b', 20, 10), result('c', 10)])).toEqual([
      [1, 'a', 30],
      [1, 'b', 20],
      [3, 'c', 10],
    ]);
  });

  test('ohne gespielte Runde ist sie leer', () => {
    expect(ranking([])).toEqual([]);
  });

  test('ein Team behält sein Ergebnis unter neuem Namen und auch, wenn alle gegangen sind', () => {
    const { match, anna, cem, dora } = playedMatch();
    match.act(cem, { type: 'renameTeam', team: 't2', name: 'Grün' });
    for (const player of [cem, dora]) match.act(player, { type: 'leave' });
    expect(match.state.teams.map((t) => t.id)).toEqual(['t1']);
    expect(match.view(anna).results).toMatchObject([{ team: { id: 't2', name: 'Grün' } }]);
  });
});

describe('Spielende', () => {
  test('nur der Host, nur zwischen den Runden', () => {
    const { match, anna, ben } = playedMatch();
    expect(() => match.act(ben, { type: 'endGame' })).toThrow('Das kann nur der Host.');
    match.act(anna, { type: 'startRound', team: 't1' });
    expect(() => match.act(anna, { type: 'endGame' })).toThrow('Bringt zuerst die Runde zu Ende.');
    match.act(anna, { type: 'abortRound' });
    match.act(anna, { type: 'endGame' });
    expect(match.view(ben)).toMatchObject({ role: 'lobby', endedAt: match.at });
    expect(match.act(anna, { type: 'endGame' })).toEqual([]);
  });

  test('danach kommt niemand mehr dazu, aber Zeitboni lassen sich noch nachtragen', () => {
    const { match, anna, cem, bonus } = playedMatch();
    match.act(anna, { type: 'endGame' });
    expect(() => match.join('Eva')).toThrow('Dieses Spiel ist schon zu Ende.');
    bonus(cem, 10);
    expect(match.state).toMatchObject({ endedAt: match.at, results: [{ bonusMinutes: 10 }] });
  });

  test('eine neue Runde macht das Ende rückgängig', () => {
    const { match, anna } = playedMatch();
    match.act(anna, { type: 'endGame' });
    match.act(anna, { type: 'startRound', team: 't1' });
    expect(match.state).toMatchObject({ endedAt: null, round: { number: 2 } });
    match.join('Eva', { id: 't1' });
  });
});
