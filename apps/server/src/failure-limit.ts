const WINDOW_MS = 10 * 60 * 1000;

/** Zählt Fehlversuche je Adresse, damit niemand Passwort oder Spielcodes durchprobiert. */
export class FailureLimit {
  private readonly max: number;
  private readonly now: () => number;
  private readonly failures = new Map<string, number[]>();

  constructor(max: number, now: () => number) {
    this.max = max;
    this.now = now;
  }

  /** true, wenn von dieser Adresse in den letzten zehn Minuten zu viele Fehlversuche kamen */
  isBlocked(address: string): boolean {
    return this.recent(address).length >= this.max;
  }

  add(address: string): void {
    this.failures.set(address, [...this.recent(address), this.now()]);
  }

  clear(address: string): void {
    this.failures.delete(address);
  }

  private recent(address: string): number[] {
    const since = this.now() - WINDOW_MS;
    const recent = (this.failures.get(address) ?? []).filter((t) => t > since);
    if (recent.length === 0) this.failures.delete(address);
    return recent;
  }
}
