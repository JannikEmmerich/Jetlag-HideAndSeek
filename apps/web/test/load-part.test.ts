import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchFile, loadPart } from '../src/lib/load-part.ts';
import { windowStorage } from '../src/lib/storage.ts';

const MINUTE = 60_000;

const reload = vi.fn();
let answer: (signal: AbortSignal) => Promise<Response>;

const noNetwork = () => Promise.reject(new TypeError('Kein Netz'));
const lost = () => Promise.reject(new TypeError('Der Teil kam nicht an'));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 31) });
  windowStorage.removeItem('neu-geladen');
  reload.mockReset();
  answer = () => Promise.resolve(new Response('da'));
  vi.stubGlobal('window', { location: { reload } });
  vi.stubGlobal('fetch', (_: string, { signal }: { signal: AbortSignal }) => answer(signal));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Teile der App nachladen', () => {
  test('kommt der Teil an, bleibt die Seite, wie sie ist', async () => {
    expect(await loadPart(() => Promise.resolve('Karte'))).toBe('Karte');
    expect(reload).not.toHaveBeenCalled();
  });

  test('sonst lädt die Seite neu, sobald der Server wieder antwortet', async () => {
    answer = noNetwork;
    const done = vi.fn();
    loadPart(lost).then(done, done);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(reload).not.toHaveBeenCalled();

    answer = () => Promise.resolve(new Response('da'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(reload).toHaveBeenCalledOnce();
    // Bis die neue Seite da ist, zeigt die alte weder die Ansicht noch einen Fehler.
    expect(done).not.toHaveBeenCalled();
  });

  test('sie lädt höchstens einmal pro Minute neu, danach kommt der Fehler an', async () => {
    void loadPart(lost);
    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    await expect(loadPart(lost)).rejects.toThrow('Der Teil kam nicht an');
    expect(reload).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(1);
    void loadPart(lost);
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  test('eine Datei holt sie so lange, bis sie ganz da ist', async () => {
    const broken = new ReadableStream({ start: (c) => c.error(new TypeError('Abgerissen')) });
    const answers = [
      noNetwork,
      () => Promise.resolve(new Response('', { status: 502 })),
      () => Promise.resolve(new Response(broken)),
      () => Promise.resolve(new Response('da')),
    ];
    answer = () => answers.shift()!();
    const done = vi.fn();
    void fetchFile('/datei').then(done);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledOnce();
    expect(answers).toEqual([]);
  });

  test('sie wartet lange auf den Rest einer Datei, aber nicht auf eine Antwort', async () => {
    let tries = 0;
    answer = (signal) => {
      tries += 1;
      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
      });
      if (tries === 1) return aborted;
      const slow = new ReadableStream({
        start(controller) {
          aborted.catch((reason) => controller.error(reason));
          setTimeout(() => controller.close(), 10 * MINUTE);
        },
      });
      return Promise.resolve(new Response(slow));
    };
    const done = vi.fn();
    void fetchFile('/datei').then(done);
    await vi.advanceTimersByTimeAsync(32_000);
    expect(tries).toBe(2);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(done).toHaveBeenCalledOnce();
    expect(tries).toBe(2);
  });
});
