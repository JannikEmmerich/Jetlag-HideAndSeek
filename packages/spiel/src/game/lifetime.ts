import type { GameState } from './state.ts';

/** Wie lange ein Spiel und seine Daten bleiben. Alle Zeiten auf der Uhr des Servers. */

const HOUR_MS = 60 * 60_000;

/** So lange bleibt ein Standort höchstens gespeichert, wenn kein neuer kommt. */
export const POSITION_MAX_AGE_MS = 24 * HOUR_MS;

/** Passiert so lange nichts, endet ein Spiel von selbst. */
const QUIET_MS = 48 * HOUR_MS;

/** Vor der ersten Runde ist noch nichts Heikles gespeichert, und Einladungen gehen früh raus. */
const QUIET_BEFORE_FIRST_ROUND_MS = 14 * 24 * HOUR_MS;

/** So lange nach dem Ende bleibt noch alles da. Danach gibt es nur noch Teamnamen und Zeiten. */
const KEPT_MS = 24 * HOUR_MS;

/** Wann endet das Spiel von selbst? null: Es ist schon zu Ende. */
export function endsAt({ endedAt, roundsEver }: GameState, lastEventAt: number): number | null {
  if (endedAt !== null) return null;
  return lastEventAt + (roundsEver === 0 ? QUIET_BEFORE_FIRST_ROUND_MS : QUIET_MS);
}

/** Wann werden die Daten gelöscht? null: Das Spiel läuft noch. */
export function deletedAt({ endedAt }: Pick<GameState, 'endedAt'>): number | null {
  return endedAt === null ? null : endedAt + KEPT_MS;
}
