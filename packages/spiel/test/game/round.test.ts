import { describe, expect, test } from 'vitest';
import { elapsed, gameTime, RuleError } from '@app/spiel';
import { Match, MINUTE, startedMatch, STATIONS } from '../../../../tests/helpers/match.ts';

/** Was gerade für das versteckte Team zählt, in Minuten */
function counted(match: Match): number {
  const { round, clock } = match.state;
  return elapsed(round!.counted, gameTime(clock, match.at)) / MINUTE;
}

describe('Versteckzeit und Suchzeit', () => {
  test('nach der Versteckzeit beginnt von selbst die Suchzeit', () => {
    const { match, cem } = startedMatch();
    match.choose(cem, 'n1');
    match.pass(30 * MINUTE - 1);
    expect(match.state.round!.phase).toBe('hiding');
    match.pass(1);
    expect(match.state.round!.phase).toBe('seeking');
    expect(counted(match)).toBe(0);
    match.pass(10 * MINUTE);
    expect(counted(match)).toBe(10);
  });

  test('fällt der Server aus, gilt trotzdem der richtige Zeitpunkt', () => {
    const { match, cem } = startedMatch();
    match.choose(cem, 'n1');
    match.pass(75 * MINUTE);
    const started = match.log.find((r) => r.event.type === 'searchStarted')!;
    expect(started.at - match.log[0].at).toBe(30 * MINUTE);
    expect(counted(match)).toBe(45);
  });

  test('eine Pause hält beide Zeiten an', () => {
    const { match, ben, cem } = startedMatch();
    match.choose(cem, 'n1');
    match.pass(20 * MINUTE);
    match.act(ben, { type: 'pause' });
    match.pass(120 * MINUTE);
    expect(match.state.round!.phase).toBe('hiding');
    match.act(cem, { type: 'resume' });
    match.pass(9 * MINUTE);
    expect(match.state.round!.phase).toBe('hiding');
    match.pass(6 * MINUTE);
    expect(counted(match)).toBe(5);
    match.act(cem, { type: 'pause' });
    match.pass(60 * MINUTE);
    expect(counted(match)).toBe(5);
    match.act(ben, { type: 'resume' });
    match.pass(MINUTE);
    expect(counted(match)).toBe(6);
  });

  test('zweimal Pause ist eine Pause', () => {
    const { match, ben, cem } = startedMatch();
    expect(match.act(ben, { type: 'pause' })).toHaveLength(1);
    expect(match.act(cem, { type: 'pause' })).toEqual([]);
    expect(match.seeker(ben).paused).toEqual({ by: ben });
    expect(match.act(cem, { type: 'resume' })).toHaveLength(1);
    expect(match.act(ben, { type: 'resume' })).toEqual([]);
  });

  test('Zeitraffer im Testmodus, auch während einer Pause umgestellt', () => {
    const { match, ben, cem } = startedMatch({ testMode: true });
    match.choose(cem, 'n1');
    match.act(ben, { type: 'setSpeed', speed: 60 });
    match.pass(30_000);
    expect(match.state.round!.phase).toBe('seeking');
    match.act(ben, { type: 'pause' });
    match.act(ben, { type: 'setSpeed', speed: 10 });
    match.pass(MINUTE);
    expect(counted(match)).toBe(0);
    match.act(ben, { type: 'resume' });
    match.pass(MINUTE);
    expect(counted(match)).toBe(10);
  });

  test('ohne Testmodus gibt es keinen Zeitraffer', () => {
    const { match, anna } = startedMatch();
    expect(() => match.act(anna, { type: 'setSpeed', speed: 2 })).toThrow('nur im Testmodus');
  });
});

describe('Haltestelle', () => {
  test('lässt sich bis zum Ende der Versteckzeit wechseln', () => {
    const { match, cem, dora } = startedMatch();
    match.choose(cem, 'n1');
    match.pass(MINUTE);
    match.choose(dora, 'n2');
    expect(match.hider(cem).round.station).toEqual(STATIONS.n2);
    match.pass(29 * MINUTE);
    expect(() => match.choose(cem, 'n1')).toThrow('Eure Haltestelle steht fest.');
    expect(match.choose(cem, 'n2')).toEqual([]);
  });

  test('ohne Haltestelle bleibt die Zeit bei null, bis eine gewählt ist', () => {
    const { match, anna, cem } = startedMatch();
    match.pass(40 * MINUTE);
    expect(counted(match)).toBe(0);
    expect(match.seeker(anna).round.stationMissing).toBe(true);
    match.choose(cem, 'n3');
    match.pass(5 * MINUTE);
    expect(counted(match)).toBe(5);
    expect(match.seeker(anna).round.stationMissing).toBe(false);
  });

  test('rechtzeitig im Funkloch gewählt, aber erst später angekommen', () => {
    const { match, cem } = startedMatch();
    match.pass(20 * MINUTE);
    const tapped = match.at;
    match.pass(25 * MINUTE);
    expect(counted(match)).toBe(0);
    match.choose(cem, 'n1', tapped);
    expect(counted(match)).toBe(15);
  });

  test('zu spät im Funkloch gewählt: Es zählt ab dem Antippen, auch mit Pause dazwischen', () => {
    const { match, anna, cem } = startedMatch();
    match.pass(35 * MINUTE);
    const tapped = match.at;
    match.pass(MINUTE);
    match.act(anna, { type: 'pause' });
    match.pass(60 * MINUTE);
    match.act(anna, { type: 'resume' });
    match.pass(2 * MINUTE);
    match.choose(cem, 'n1', tapped);
    expect(counted(match)).toBe(3);
  });

  test('ein Wechsel aus dem Funkloch zählt, wenn er rechtzeitig getippt wurde', () => {
    const { match, cem, dora } = startedMatch();
    match.choose(cem, 'n1');
    match.pass(29 * MINUTE);
    const tapped = match.at;
    match.pass(10 * MINUTE);
    match.choose(dora, 'n2', tapped);
    expect(match.hider(cem).round.station).toEqual(STATIONS.n2);
    expect(counted(match)).toBe(9);
  });

  test('eine überholte Wahl ändert nichts mehr', () => {
    const { match, cem, dora } = startedMatch();
    const tapped = match.at;
    match.pass(MINUTE);
    match.choose(cem, 'n1');
    match.pass(MINUTE);
    expect(match.choose(dora, 'n2', tapped)).toEqual([]);
    expect(match.hider(dora).round.station).toEqual(STATIONS.n1);
  });

  test('ein Handy mit vorgehender Uhr verschiebt nichts in die Zukunft', () => {
    const { match, cem } = startedMatch();
    match.pass(31 * MINUTE);
    match.choose(cem, 'n1', match.at + 60 * MINUTE);
    match.pass(MINUTE);
    expect(counted(match)).toBe(1);
  });

  test('gewählt wird nur vom versteckten Team, nur unter den mitspielenden und nur in dieser Runde', () => {
    const { match, anna, cem } = startedMatch();
    expect(() => match.choose(anna, 'n1')).toThrow('Die Haltestelle wählt das versteckte Team.');
    expect(() => match.choose(cem, 'n99')).toThrow('Diese Haltestelle spielt nicht mit.');
    match.act(anna, { type: 'abortRound' });
    match.act(anna, { type: 'startRound', team: 't2' });
    expect(() => match.act(cem, { type: 'chooseStation', round: 1, station: 'n1' })).toThrow(
      'Diese Runde ist schon vorbei.',
    );
  });
});

describe('Runde starten und abbrechen', () => {
  test('nur der Host, nur mit Gegenseite, nur eine auf einmal', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    const start = (player: string, team: string) => match.act(player, { type: 'startRound', team });
    expect(() => start(anna, 't1')).toThrow('Es fehlt noch ein Team, das sucht.');
    const ben = match.join('Ben', { name: 'Blau' });
    expect(() => start(ben, 't1')).toThrow('Das kann nur der Host.');
    expect(() => start(anna, 't9')).toThrow('Dieses Team gibt es nicht mehr.');
    start(anna, 't1');
    expect(() => start(anna, 't2')).toThrow('Es läuft schon eine Runde.');
  });

  test('jede Runde nimmt die aktuellen Gebietsdaten und Einstellungen', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    const ben = match.join('Ben', { name: 'Blau' });
    const settings = { hidingMinutes: 5, zoneRadiusM: 250, seekersVisible: false };
    expect(() => match.act(ben, { type: 'changeSettings', size: 'M', settings })).toThrow('Host');
    match.act(anna, { type: 'changeSettings', size: 'M', settings });
    match.act(anna, { type: 'startRound', team: 't1' });
    expect(match.state.map.edits).toBe('nachher');
    expect(() => match.act(anna, { type: 'changeSettings', size: 'S', settings })).toThrow(
      'erst nach der Runde',
    );
    match.pass(5 * MINUTE);
    expect(match.state.round!.phase).toBe('seeking');
  });

  test('nach dem Abbruch ist das nächste Team an der Reihe, und die Uhr läuft wieder', () => {
    const { match, anna, cem } = startedMatch();
    match.act(cem, { type: 'pause' });
    expect(() => match.act(cem, { type: 'abortRound' })).toThrow('Das kann nur der Host.');
    match.act(anna, { type: 'abortRound' });
    expect(match.view(anna)).toMatchObject({ role: 'lobby', nextTeam: 't1', paused: null });
    expect(match.view(anna).clock.speed).toBe(1);
    expect(match.act(anna, { type: 'abortRound' })).toEqual([]);
    expect(() => match.act(anna, { type: 'pause' })).toThrow(RuleError);
  });
});
