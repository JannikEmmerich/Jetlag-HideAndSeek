import { describe, expect, test } from 'vitest';
import { actionSchema, clientMessageSchema, joinRequestSchema, LIMITS } from '@app/spiel';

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
        settings: { hidingMinutes, zoneRadiusM: 400, seekersVisible: true },
      }).success;
    expect([0, 1, 1.5, 600, 601].map(minutes)).toEqual([false, true, false, true, false]);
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

  test('Unbekanntes fällt durch', () => {
    expect(valid({ t: 'do', id: 'abcdefgh', madeAt: 1, action: { type: 'win' } })).toBe(false);
    expect(valid({ t: 'do', id: 'kurz', madeAt: 1, action: { type: 'pause' } })).toBe(false);
    expect(valid({ t: 'do', id: 'abcdefgh', madeAt: 1, action: { type: 'pause' } })).toBe(true);
    expect(valid('hallo')).toBe(false);
  });
});
