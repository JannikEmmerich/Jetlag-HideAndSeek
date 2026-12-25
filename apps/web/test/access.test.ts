import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  currentKey,
  describeAccess,
  enterGame,
  forgetAccess,
  forgetDeleted,
  isKnown,
  lastName,
  listAccess,
  openStartKey,
  switchAccess,
} from '../src/game/access.ts';
import { deviceStorage, windowStorage } from '../src/lib/storage.ts';

const details = (name: string) => ({ name, code: '123456', region: 'Testdorf' });

/** Ein neues Fenster oder ein Neustart der App: Nur der Speicher des Geräts bleibt. */
const newWindow = () => windowStorage.removeItem('zugang');

beforeEach(() => {
  newWindow();
  for (const name of ['zugaenge', 'zugang', 'name']) deviceStorage.removeItem(name);
});

describe('Zugänge auf einem Gerät', () => {
  test('nach dem Beitritt lädt die Seite mit der persönlichen Adresse neu', () => {
    const replace = vi.fn();
    vi.stubGlobal('window', { location: { replace } });
    enterGame('anna', details('Anna'));
    expect(replace).toHaveBeenCalledWith('/start/anna');
    expect(currentKey()).toBe('anna');
    expect(lastName()).toBe('Anna');
    expect(listAccess()).toEqual([{ key: 'anna', gone: false, ...details('Anna') }]);
    vi.unstubAllGlobals();
  });

  test('zwei Fenster können zwei verschiedene Personen sein', () => {
    switchAccess('anna');
    const annasWindow = windowStorage.getItem('zugang')!;
    newWindow();
    switchAccess('ben');
    expect(currentKey()).toBe('ben');
    windowStorage.setItem('zugang', annasWindow);
    expect(currentKey()).toBe('anna');
    // Ein drittes Fenster beginnt mit der zuletzt benutzten Person.
    newWindow();
    expect(currentKey()).toBe('ben');
  });

  test('ein persönlicher Link gilt auf einem neuen Gerät sofort', () => {
    expect(isKnown('anna')).toBe(false);
    openStartKey('anna');
    expect(isKnown('anna')).toBe(true);
    expect(currentKey()).toBe('anna');
  });

  test('das Symbol auf dem Home-Bildschirm öffnet das neueste Spiel, nicht das von damals', () => {
    openStartKey('erstes');
    switchAccess('zweites');
    newWindow();
    openStartKey('erstes');
    expect(currentKey()).toBe('zweites');
  });

  test('ein beendetes Spiel verschwindet und kommt nur auf Wunsch zurück', () => {
    switchAccess('anna');
    describeAccess('anna', details('Anna'));
    switchAccess('ben');
    forgetAccess('ben');
    expect(listAccess().map((access) => access.key)).toEqual(['anna']);
    expect(currentKey()).toBeNull();
    expect(isKnown('ben')).toBe(true);
    openStartKey('ben');
    expect(currentKey()).toBe('ben');
  });

  test('was der Server nicht mehr kennt, verschwindet, alles andere bleibt', async () => {
    const answers: Record<string, () => Response> = {
      läuft: () => Response.json(details('Anna')),
      gelöscht: () => Response.json({ message: 'Diesen Zugang gibt es nicht mehr.' }, { status: 403 }),
      kaputt: () => new Response('', { status: 502 }),
      funkloch: () => {
        throw new TypeError('Failed to fetch');
      },
    };
    vi.stubGlobal('fetch', async (_: string, { headers }: { headers: Headers }) =>
      answers[headers.get('Authorization')!.replace('Bearer ', '')](),
    );
    for (const key of Object.keys(answers)) switchAccess(key);
    await forgetDeleted();
    expect(listAccess().map((access) => access.key)).toEqual(['funkloch', 'kaputt', 'läuft']);
    vi.unstubAllGlobals();
  });

  test('alte Zugänge machen irgendwann Platz', () => {
    for (let i = 0; i < 30; i++) switchAccess(`spiel-${i}`);
    expect(listAccess()).toHaveLength(20);
    expect(currentKey()).toBe('spiel-29');
  });
});
