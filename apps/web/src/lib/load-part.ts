import { windowStorage } from './storage.ts';

/**
 * Teile der App, die erst später aufs Handy kommen. Wechselt es dabei zwischen WLAN und
 * Mobilfunk, bricht der Browser das Laden ab.
 */

const RELOADED = 'neu-geladen';
const RELOAD_PAUSE_MS = 60_000;
const RETRY_MS = 2_000;
/** So lange wartet das Handy auf eine Antwort. Danach darf die Datei beliebig lange brauchen. */
const ANSWER_MS = 30_000;

/** Lädt die Seite neu. Hat das gerade erst nicht geholfen, lässt es sie stehen und liefert false. */
export function reloadPage(): boolean {
  const last = Number(windowStorage.getItem(RELOADED) ?? 0);
  if (Date.now() - last < RELOAD_PAUSE_MS) return false;
  windowStorage.setItem(RELOADED, String(Date.now()));
  window.location.reload();
  return true;
}

/** Holt eine Datei in den Speicher des Browsers und versucht es, bis sie ganz da ist. */
export async function fetchFile(url: string): Promise<void> {
  for (;;) {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), ANSWER_MS);
    try {
      const response = await fetch(url, { signal: giveUp.signal });
      clearTimeout(timer);
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // Gerade kein Netz
    }
    clearTimeout(timer);
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

/**
 * Lädt eine Ansicht nach. Klappt das nicht, lädt die Seite neu, sobald der Server wieder
 * antwortet. Ein zweiter Versuch ohne Neuladen scheitert auf dem iPhone sofort.
 */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    await fetchFile('/api/info');
    if (!reloadPage()) throw error;
    // Bis die Seite neu lädt, soll sie keinen Fehler zeigen.
    return new Promise(() => {});
  }
}
