/** Speicher des Browsers. Ist er gesperrt, gilt alles nur bis zum Neuladen. */

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function inMemory(): SimpleStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function open(name: 'localStorage' | 'sessionStorage'): SimpleStorage {
  try {
    const storage = window[name];
    storage.setItem('probe', '1');
    storage.removeItem('probe');
    return storage;
  } catch {
    return inMemory();
  }
}

/** Bleibt, bis jemand die Browserdaten löscht. */
export const deviceStorage = open('localStorage');
/** Gilt nur für dieses Fenster. */
export const windowStorage = open('sessionStorage');

export function readJson<T>(storage: SimpleStorage, key: string, fallback: T): T {
  try {
    const text = storage.getItem(key);
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(storage: SimpleStorage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Kein Platz mehr: Dann gilt der Wert nur bis zum Neuladen.
  }
}
