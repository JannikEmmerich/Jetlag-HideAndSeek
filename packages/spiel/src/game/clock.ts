/**
 * Die Spieluhr. Sie steht bei Pause still und läuft im Testmodus schneller. Alle Fristen
 * stehen in Spielzeit, deshalb hält eine Pause jeden Timer an, ohne ihn kennen zu müssen.
 */
export interface ClockSegment {
  /** Ab diesem Zeitpunkt auf der Uhr des Servers gilt der Abschnitt … */
  at: number;
  /** … und dann steht die Spieluhr auf diesem Wert. Beides in Millisekunden. */
  game: number;
  /** 0 bei Pause, sonst 1 oder im Testmodus mehr */
  speed: number;
}

/** Alle Abschnitte seit Beginn des Spiels. Der letzte gilt gerade. */
export type Clock = readonly ClockSegment[];

export function startClock(at: number): Clock {
  return [{ at, game: 0, speed: 1 }];
}

export function gameTimeIn(segment: ClockSegment, at: number): number {
  return segment.game + (at - segment.at) * segment.speed;
}

/** Stand der Spieluhr zu einem Zeitpunkt, auch rückwirkend. */
export function gameTime(clock: Clock, at: number): number {
  const segment = clock.findLast((s) => s.at <= at);
  return segment ? gameTimeIn(segment, at) : clock[0].game;
}

/** Zeitpunkt, zu dem die Spieluhr `game` zeigt. null: Sie steht gerade davor still. */
export function whenReached(clock: Clock, game: number): number | null {
  const last = clock[clock.length - 1];
  if (game <= last.game) return last.at;
  return last.speed === 0 ? null : Math.ceil(last.at + (game - last.game) / last.speed);
}

export function withSpeed(clock: Clock, at: number, speed: number): Clock {
  return [...clock, { at, game: gameTime(clock, at), speed }];
}

/** Eine Stoppuhr in Spielzeit */
export interface Stopwatch {
  /** Zeit aus abgeschlossenen Abschnitten */
  done: number;
  /** Seit wann der laufende Abschnitt zählt. null: Die Stoppuhr steht. */
  since: number | null;
}

export function elapsed(watch: Stopwatch, game: number): number {
  return watch.done + (watch.since === null ? 0 : Math.max(0, game - watch.since));
}
