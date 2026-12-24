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

/**
 * Eine Stoppuhr in Spielzeit: alle Abschnitte, in denen sie lief, der Reihe nach. Weil keiner
 * verloren geht, lässt sie sich auch für einen früheren Zeitpunkt ablesen.
 */
export type Stopwatch = readonly Lap[];

export interface Lap {
  from: number;
  /** null: Der Abschnitt läuft noch. */
  to: number | null;
}

/** Was die Stoppuhr zeigte, als die Spieluhr auf `game` stand */
export function elapsed(watch: Stopwatch, game: number): number {
  return watch.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(to ?? game, game) - from), 0);
}

/** Lässt eine stehende Stoppuhr weiterlaufen, als wäre es gerade `game`. */
export function startWatch(watch: Stopwatch, game: number): Stopwatch {
  return watch.at(-1)?.to === null ? watch : [...watch, { from: game, to: null }];
}

/** Hält sie bei `game` an. Liegt das zurück, fällt weg, was sie danach gezählt hat. */
export function stopWatch(watch: Stopwatch, game: number): Stopwatch {
  return watch
    .filter(({ from }) => from < game)
    .map(({ from, to }) => ({ from, to: Math.min(to ?? game, game) }));
}
