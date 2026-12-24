import { describe, expect, test } from 'vitest';
import { LIMITS, TEAM_COLOURS } from '@app/spiel';
import { Match, MINUTE, startedMatch } from '../../../../tests/helpers/match.ts';

const teamNames = (match: Match) => match.state.teams.map((t) => t.name);
const teamOf = (match: Match, player: string) =>
  match.state.players.find((p) => p.id === player)!.team;

describe('Teams in der Lobby', () => {
  test('mehrere Personen in einem Team, leere Teams verschwinden', () => {
    const match = new Match();
    match.join('Anna', { name: 'Rot' }, true);
    const ben = match.join('Ben', { name: 'Blau' });
    match.join('Cem', { id: 't1' });
    expect(teamNames(match)).toEqual(['Rot', 'Blau']);
    match.act(ben, { type: 'joinTeam', team: 't1' });
    expect(teamNames(match)).toEqual(['Rot']);
    expect(match.state.players.map((p) => p.team)).toEqual(['t1', 't1', 't1']);
    match.act(ben, { type: 'newTeam', name: 'Grün' });
    // Eine Kennung kommt nie zweimal vor, auch wenn das alte Team weg ist.
    expect(teamOf(match, ben)).toBe('t3');
  });

  test('zwei Teams bekommen verschiedene Farben', () => {
    const match = new Match();
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) match.join(name);
    expect(new Set(match.state.teams.map((t) => t.colour)).size).toBe(8);
    match.join('I');
    expect(match.state.teams).toHaveLength(9);
  });

  test('ein Team, das wie eine Farbe heißt, bekommt diese Farbe', () => {
    const match = new Match();
    const wordOf = (name: string) =>
      TEAM_COLOURS[match.state.teams.find((t) => t.name === name)!.colour].words[0];
    const anna = match.join('Anna', { name: 'Die Roten' }, true);
    match.join('Ben', { name: 'Hellblau' });
    match.join('Cem', { name: 'GRÜN' });
    // Kein Farbname, und Rot ist beim zweiten Mal schon vergeben: die erste freie Farbe
    match.join('Dana', { name: 'Karottenbrot' });
    match.join('Eva', { name: 'Rotkehlchen' });
    expect(['Die Roten', 'Hellblau', 'GRÜN', 'Karottenbrot', 'Rotkehlchen'].map(wordOf)).toEqual([
      'rot',
      'hellblau',
      'grün',
      'blau',
      'orange',
    ]);

    match.act(anna, { type: 'renameTeam', team: 't1', name: 'Gelb' });
    expect(wordOf('Gelb')).toBe('gelb');
    match.act(anna, { type: 'renameTeam', team: 't1', name: 'Grünspecht' });
    // Grün gehört schon Cems Team.
    expect(wordOf('Grünspecht')).toBe('gelb');
  });

  test('Namen gibt es nur einmal, auch in anderer Schreibweise', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    expect(() => match.join('anna', { id: 't1' })).toThrow('„anna“ gibt es schon.');
    expect(() => match.join('Ben', { name: 'ROT' })).toThrow('„ROT“ gibt es schon.');
    expect(match.state.players).toHaveLength(1);
    match.act(anna, { type: 'rename', name: 'ANNA' });
    expect(match.state.players[0].name).toBe('ANNA');
  });

  test('den Teamnamen ändert, wer im Team ist, oder der Host', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    const ben = match.join('Ben', { name: 'Blau' });
    match.act(ben, { type: 'renameTeam', team: 't2', name: 'Hellblau' });
    expect(() => match.act(ben, { type: 'renameTeam', team: 't1', name: 'Rosa' })).toThrow('Host');
    match.act(anna, { type: 'renameTeam', team: 't2', name: 'Türkis' });
    expect(teamNames(match)).toEqual(['Rot', 'Türkis']);
  });

  test('irgendwann ist das Spiel voll', () => {
    const match = new Match();
    match.join('Person 0', { name: 'Alle' });
    for (let i = 1; i < LIMITS.players; i++) match.join(`Person ${i}`, { id: 't1' });
    expect(() => match.join('Eine zu viel', { id: 't1' })).toThrow('Das Spiel ist voll.');
  });
});

describe('Host', () => {
  test('gibt sein Amt weiter und kann dann gehen', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    const ben = match.join('Ben', { name: 'Blau' });
    expect(() => match.act(anna, { type: 'leave' })).toThrow('Mach zuerst jemand anderen zum Host.');
    expect(() => match.act(ben, { type: 'makeHost', player: ben })).toThrow('nur der Host');
    match.act(anna, { type: 'makeHost', player: ben });
    match.act(anna, { type: 'leave' });
    expect(match.state.players.map((p) => p.name)).toEqual(['Ben']);
    expect(() => match.act(anna, { type: 'rename', name: 'Anja' })).toThrow('nicht mehr dabei');
  });

  test('entfernt andere, aber nicht sich selbst', () => {
    const match = new Match();
    const anna = match.join('Anna', { name: 'Rot' }, true);
    const ben = match.join('Ben', { name: 'Blau' });
    expect(() => match.act(ben, { type: 'removePlayer', player: anna })).toThrow('nur der Host');
    expect(() => match.act(anna, { type: 'removePlayer', player: anna })).toThrow('Dich selbst');
    match.act(anna, { type: 'removePlayer', player: ben });
    expect(match.act(anna, { type: 'removePlayer', player: ben })).toEqual([]);
    expect(match.state.players).toHaveLength(1);
  });
});

describe('Rollen während der Runde', () => {
  test('das versteckte Team darf nicht zu den Suchenden wechseln', () => {
    const { match, cem } = startedMatch();
    expect(() => match.act(cem, { type: 'joinTeam', team: 't1' })).toThrow('Du kennst das Versteck.');
    expect(() => match.act(cem, { type: 'newTeam', name: 'Neu' })).toThrow('Du kennst das Versteck.');
  });

  test('wer mitten in der Runde ins versteckte Team möchte, wartet auf dessen Ja', () => {
    const { match, anna, cem, dora } = startedMatch();
    match.choose(cem, 'n1');
    const eva = match.join('Eva', { id: 't2' });
    expect(match.view(eva).role).toBe('waiting');
    expect(JSON.stringify(match.view(eva))).not.toContain('Anger');
    expect(match.hider(dora).requests).toEqual([eva]);

    const accept = { type: 'answerRequest', player: eva, accept: true } as const;
    expect(() => match.act(anna, accept)).toThrow('Das entscheidet das versteckte Team.');
    expect(() => match.act(eva, accept)).toThrow('Das entscheidet das versteckte Team.');
    match.act(dora, accept);
    expect(match.hider(eva).round.station!.name).toBe('Anger');
    // Cem tippt kurz nach Dora ebenfalls auf eine Antwort.
    expect(match.act(cem, { ...accept, accept: false })).toEqual([]);
  });

  test('wer abgelehnt wird oder nicht warten will, sucht mit', () => {
    const { match, cem } = startedMatch();
    const eva = match.join('Eva', { id: 't2' });
    match.act(cem, { type: 'answerRequest', player: eva, accept: false });
    expect(match.view(eva)).toMatchObject({ role: 'waiting', me: { request: null } });
    match.act(eva, { type: 'joinTeam', team: 't2' });
    expect(match.view(eva)).toMatchObject({ role: 'waiting', me: { request: 't2' } });
    match.act(eva, { type: 'joinTeam', team: 't1' });
    expect(match.view(eva)).toMatchObject({ role: 'seeker', me: { request: null } });
    expect(match.hider(cem).requests).toEqual([]);
  });

  test('wer schon sucht, sucht weiter, solange die Anfrage offen ist', () => {
    const { match, ben, cem } = startedMatch();
    match.act(ben, { type: 'joinTeam', team: 't2' });
    expect(match.seeker(ben).me.request).toBe('t2');
    expect(match.act(ben, { type: 'joinTeam', team: 't2' })).toEqual([]);
    // Zurück ins eigene Team nimmt die Anfrage zurück.
    match.act(ben, { type: 'joinTeam', team: 't1' });
    expect(match.seeker(ben).me.request).toBeNull();
    match.act(ben, { type: 'joinTeam', team: 't2' });
    match.act(cem, { type: 'answerRequest', player: ben, accept: true });
    expect(match.view(ben).role).toBe('hider');
  });

  test('nach der Runde ist jede offene Anfrage erledigt', () => {
    const { match, anna } = startedMatch();
    const eva = match.join('Eva', { id: 't2' });
    match.act(anna, { type: 'abortRound' });
    expect(teamOf(match, eva)).toBe('t2');
    expect(match.view(eva).me.request).toBeNull();
  });

  test('wechseln dabei alle aus einem Team, verschwindet es', () => {
    const { match, anna, ben } = startedMatch();
    for (const player of [anna, ben]) match.act(player, { type: 'joinTeam', team: 't2' });
    expect(teamNames(match)).toEqual(['Rot', 'Blau']);
    match.act(anna, { type: 'abortRound' });
    expect(teamNames(match)).toEqual(['Blau']);
  });

  test('die letzte versteckte Person kann nicht einfach verschwinden', () => {
    const { match, anna, cem, dora } = startedMatch();
    match.act(cem, { type: 'leave' });
    expect(() => match.act(dora, { type: 'leave' })).toThrow('Brecht zuerst die Runde ab.');
    expect(() => match.act(anna, { type: 'removePlayer', player: dora })).toThrow('Brecht zuerst');
    match.pass(MINUTE);
    match.act(anna, { type: 'abortRound' });
    match.act(dora, { type: 'leave' });
    expect(teamNames(match)).toEqual(['Rot']);
  });
});
