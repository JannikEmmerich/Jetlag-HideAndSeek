import type { Team } from './state.ts';

/** Ergebnis einer Runde. Mehr bleibt von ihr nicht übrig. */
export interface Result {
  round: number;
  /** So, wie es zuletzt hieß. Das bleibt auch stehen, wenn niemand mehr im Team ist. */
  team: Team;
  /** Gezählte Zeit bis „Gefunden“ */
  timeMs: number;
  /** Aus den Handkarten. null: noch nicht eingetragen */
  bonusMinutes: number | null;
  /** Name der Haltestelle, an der das Team gefunden wurde */
  station: string;
}

export function totalOf({ timeMs, bonusMinutes }: Pick<Result, 'timeMs' | 'bonusMinutes'>): number {
  return timeMs + (bonusMinutes ?? 0) * 60_000;
}

export interface Rank<R> {
  place: number;
  /** Die längste Runde des Teams */
  best: R;
}

/** Es gewinnt das Team mit der längsten einzelnen Zeit. Gleiche Zeiten teilen sich den Platz. */
export function ranking<R extends Pick<Result, 'team' | 'timeMs' | 'bonusMinutes'>>(
  results: readonly R[],
): Rank<R>[] {
  const best = new Map<string, R>();
  for (const result of results) {
    const known = best.get(result.team.id);
    if (!known || totalOf(result) > totalOf(known)) best.set(result.team.id, result);
  }
  const sorted = [...best.values()].sort((a, b) => totalOf(b) - totalOf(a));
  return sorted.map((result) => ({
    place: sorted.findIndex((other) => totalOf(other) === totalOf(result)) + 1,
    best: result,
  }));
}
