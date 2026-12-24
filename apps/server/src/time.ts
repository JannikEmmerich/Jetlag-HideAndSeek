/** Uhr und Wecker des Servers. Tests stellen die Zeit selbst. */
export interface Time {
  now(): number;
  /** Ruft `run` nach `ms` Millisekunden auf. Das Ergebnis sagt den Aufruf ab. */
  after(ms: number, run: () => void): () => void;
}

/** Länger kann setTimeout nicht warten. */
const LONGEST_MS = 2 ** 31 - 1;

export const systemTime: Time = {
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, Math.min(ms, LONGEST_MS));
    return () => clearTimeout(timer);
  },
};
