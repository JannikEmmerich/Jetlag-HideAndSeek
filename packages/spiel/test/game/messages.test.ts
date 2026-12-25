import { describe, expect, test } from 'vitest';
import {
  actionSchema,
  clientMessageSchema,
  joinRequestSchema,
  LIMITS,
  photoAction,
  photoRequestSchema,
} from '@app/spiel';
import { SETTINGS } from '../../../../tests/helpers/match.ts';

const valid = (data: unknown) => clientMessageSchema.safeParse(data).success;

describe('Nachrichten vom Handy', () => {
  test('Namen werden gekürzt um Leerzeichen, leere und zu lange abgelehnt', () => {
    const name = (value: string) => joinRequestSchema.safeParse({ code: '123456', name: value, team: { id: 't1' } });
    expect(name('  Anna ').data?.name).toBe('Anna');
    expect(name('   ').success).toBe(false);
    expect(name('x'.repeat(LIMITS.name)).success).toBe(true);
    expect(name('x'.repeat(LIMITS.name + 1)).success).toBe(false);
  });

  test('Einstellungen nur in vernünftigen Grenzen', () => {
    const minutes = (hidingMinutes: number) =>
      actionSchema.safeParse({
        type: 'changeSettings',
        size: 'S',
        settings: { ...SETTINGS, hidingMinutes },
      }).success;
    expect([0, 1, 1.5, 600, 601].map(minutes)).toEqual([false, true, false, true, false]);
    const radius = (radiusM: number) => {
      const { questions } = SETTINGS;
      const radar = { ...questions.radar, radiiM: [radiusM] };
      const settings = { ...SETTINGS, questions: { ...questions, radar } };
      return actionSchema.safeParse({ type: 'changeSettings', size: 'S', settings }).success;
    };
    expect([49, 50, 1_000_000, 1_000_001].map(radius)).toEqual([false, true, true, false]);
  });

  test('ein Standort braucht gültige Koordinaten und Zeit', () => {
    const position = { at: 1_766_900_000_000, position: [8.4, 49], accuracyM: 12, source: 'gps' };
    expect(valid({ t: 'position', position })).toBe(true);
    expect(valid({ t: 'position', position: { ...position, position: [8.4, 95] } })).toBe(false);
    expect(valid({ t: 'position', position: { ...position, accuracyM: Infinity } })).toBe(false);
    expect(valid({ t: 'position', position: { ...position, at: 0 } })).toBe(false);
  });

  test('zur Wahl stehen OSM-Haltestellen und solche, die der Host abgetrennt hat', () => {
    const choice = (station: string) =>
      actionSchema.safeParse({ type: 'chooseStation', round: 1, station }).success;
    expect(['n1', 'w22', 'r333', 'x1'].map(choice)).toEqual([true, true, true, true]);
    expect(['', 'x', 'park/w1', 'n1 '].map(choice)).toEqual([false, false, false, false]);
  });

  test('zu jeder Frageart gehören genau ihre Angaben', () => {
    const topic = (value: object) =>
      actionSchema.safeParse({ type: 'ask', round: 1, position: [8.4, 49], topic: value }).success;
    expect(topic({ kind: 'match', place: 'park' })).toBe(true);
    expect(topic({ kind: 'match', line: 'r1/1', variant: 'r11' })).toBe(true);
    expect(topic({ kind: 'measure', line: 'r1/1', variant: 'r11' })).toBe(false);
    expect(topic({ kind: 'match', place: 'park', level: 'kreis' })).toBe(false);
    expect(topic({ kind: 'match', place: 'park', own: 'w1' })).toBe(true);
    expect(topic({ kind: 'match', level: 'kreis', own: 'r3' })).toBe(true);
    expect(topic({ kind: 'match', place: 'park', own: 'Stadtpark' })).toBe(false);
    // Von einer Grenze zählt nur, wie weit es bis dorthin ist.
    expect(topic({ kind: 'measure', level: 'kreis', own: 'r3' })).toBe(false);
    expect(topic({ kind: 'radar', radiusM: 5000 })).toBe(true);
    expect(topic({ kind: 'radar', radiusM: 1.5 })).toBe(false);
    expect(topic({ kind: 'photo', text: '   ' })).toBe(false);
    expect(topic({ kind: 'photo', text: 'x'.repeat(LIMITS.questionText + 1) })).toBe(false);
    expect(topic({ kind: 'free', text: 'Wie hoch?', draw: 3 })).toBe(false);
  });

  test('„kein passender Ort“ stellt nur der Server fest', () => {
    const answer = (value: object) =>
      actionSchema.safeParse({ type: 'answer', round: 1, question: 'q1', answer: value }).success;
    expect(answer({ choice: 'yes' })).toBe(true);
    expect(answer({ photo: null })).toBe(true);
    // Welche Kennung ein Foto bekommt, entscheidet der Server.
    expect(answer({ photo: 'a'.repeat(32) })).toBe(false);
    expect(answer({ none: true })).toBe(false);
    expect(answer({ choice: 'yes', text: 'Ja' })).toBe(false);
  });

  test('Flüche brauchen Text, das Zeitlimit ist freiwillig', () => {
    const curse = (text: string, minutes: number | null) =>
      actionSchema.safeParse({ type: 'sendCurse', round: 1, text, minutes }).success;
    expect(curse('Hüpft', null)).toBe(true);
    expect(curse('Hüpft', 10)).toBe(true);
    expect(curse('Hüpft', 0)).toBe(false);
    expect(curse('  ', null)).toBe(false);
    expect(curse('x'.repeat(LIMITS.curseText + 1), null)).toBe(false);
  });

  test('Angaben zu einem Foto kommen als Text in der Adresse an', () => {
    const read = (query: Record<string, string>) =>
      photoRequestSchema.safeParse({ id: 'abcdefgh', madeAt: '5', round: '2', ...query }).data;
    const answer = read({ type: 'answer', question: 'q3' });
    expect(photoAction(answer!, 'ab')).toEqual({
      type: 'answer',
      round: 2,
      question: 'q3',
      answer: { photo: 'ab' },
    });
    const curse = { type: 'sendCurse', round: 2, text: 'Hüpft', photo: 'ab' };
    expect(photoAction(read({ type: 'sendCurse', text: ' Hüpft ', minutes: '10' })!, 'ab')).toEqual({
      ...curse,
      minutes: 10,
    });
    expect(photoAction(read({ type: 'sendCurse', text: 'Hüpft' })!, 'ab')).toEqual({
      ...curse,
      minutes: null,
    });
    expect(read({ type: 'sendCurse', text: 'Hüpft', minutes: '' })).toBeUndefined();
    expect(read({ type: 'sendCurse' })).toBeUndefined();
    expect(read({ type: 'answer' })).toBeUndefined();
  });

  test('Unbekanntes fällt durch', () => {
    expect(valid({ t: 'do', id: 'abcdefgh', madeAt: 1, action: { type: 'win' } })).toBe(false);
    expect(valid({ t: 'do', id: 'kurz', madeAt: 1, action: { type: 'pause' } })).toBe(false);
    expect(valid({ t: 'do', id: 'abcdefgh', madeAt: 1, action: { type: 'pause' } })).toBe(true);
    expect(valid('hallo')).toBe(false);
  });
});
