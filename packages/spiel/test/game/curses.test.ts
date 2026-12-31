import { describe, expect, test } from 'vitest';
import { gameTime } from '@app/spiel';
import { MINUTE, searchingMatch, startedMatch } from '../../../../tests/helpers/match.ts';

describe('Flüche', () => {
  test('beide Seiten sehen Text und Frist, die Suchenden haken ab', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'sendCurse', text: 'Nur noch rückwärts gehen', minutes: 10 });
    act(cem, { type: 'sendCurse', text: 'Findet eine rote Tür', minutes: null });
    const { curses } = match.seeker(anna).round;
    expect(curses).toEqual(match.hider(cem).round.curses);
    expect(curses).toEqual([
      {
        id: 'c1',
        text: 'Nur noch rückwärts gehen',
        photo: null,
        by: cem,
        sentAt: match.at,
        endsAt: 40 * MINUTE,
        doneBy: null,
      },
      expect.objectContaining({ id: 'c2', endsAt: null }),
    ]);
    act(anna, { type: 'markCurse', curse: 'c2', done: true });
    expect(match.hider(cem).round.curses.map((c) => c.doneBy)).toEqual([null, anna]);
    expect(act(anna, { type: 'markCurse', curse: 'c2', done: true })).toEqual([]);
    // Ein Fehlgriff ist kein Problem, und auch das versteckte Team kann einen Fluch aufheben.
    act(anna, { type: 'markCurse', curse: 'c2', done: false });
    act(cem, { type: 'markCurse', curse: 'c1', done: true });
    expect(match.seeker(anna).round.curses.map((c) => c.doneBy)).toEqual([cem, null]);
    expect(() => act(anna, { type: 'markCurse', curse: 'c3', done: true })).toThrow('gibt es nicht');
  });

  test('eine Pause hält die Frist an', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'sendCurse', text: 'Schweigt', minutes: 10 });
    const left = () =>
      (match.seeker(anna).round.curses[0].endsAt! - gameTime(match.state.clock, match.at)) / MINUTE;
    match.pass(4 * MINUTE);
    match.act(anna, { type: 'pause' });
    match.pass(60 * MINUTE);
    expect(left()).toBe(6);
    match.act(anna, { type: 'resume' });
    match.pass(MINUTE);
    expect(left()).toBe(5);
  });

  test('mit Foto', () => {
    const { match, anna, cem, act } = searchingMatch();
    act(cem, { type: 'sendCurse', text: 'Stellt das nach', minutes: null, photo: 'ab12' });
    expect(match.seeker(anna).round.curses[0].photo).toBe('ab12');
  });

  test('nur vom versteckten Team und nur, solange gesucht wird', () => {
    const curse = { type: 'sendCurse', text: 'Halt', minutes: null } as const;
    const { match, anna, cem, act } = searchingMatch();
    expect(() => act(anna, curse)).toThrow('Flüche schickt nur das versteckte Team.');
    match.act(anna, { type: 'pause' });
    expect(() => act(cem, curse)).toThrow('Gerade ist Pause');
    match.act(anna, { type: 'resume' });
    act(cem, { type: 'startMove' });
    expect(() => act(cem, curse)).toThrow('zieht gerade um');
    const early = startedMatch();
    expect(() => early.match.act(early.cem, { ...curse, round: 1 })).toThrow('erst, wenn die Suche');
    const eva = match.join('Eva', { id: 't2' });
    expect(() => act(eva, { type: 'markCurse', curse: 'c1', done: true })).toThrow('Tritt zuerst');
  });

  test('mehr als 50 gehen in einer Runde nicht', () => {
    const { cem, act } = searchingMatch();
    const curse = { type: 'sendCurse', text: 'Halt', minutes: null } as const;
    for (let i = 0; i < 50; i++) act(cem, curse);
    expect(() => act(cem, curse)).toThrow('Mehr als 50 Flüche gehen in einer Runde nicht.');
  });
});
