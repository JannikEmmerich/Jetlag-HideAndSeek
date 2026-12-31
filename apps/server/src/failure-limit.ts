const WINDOW_MS = 10 * 60 * 1000;

/** Zählt Fehlversuche je Anschluss, damit niemand Passwort oder Spielcodes durchprobiert. */
export class FailureLimit {
  private readonly max: number;
  private readonly now: () => number;
  private readonly failures = new Map<string, number[]>();

  constructor(max: number, now: () => number) {
    this.max = max;
    this.now = now;
  }

  /** true, wenn von dort in den letzten zehn Minuten zu viele Fehlversuche kamen */
  isBlocked(address: string): boolean {
    return this.recent(networkOf(address)).length >= this.max;
  }

  add(address: string): void {
    const network = networkOf(address);
    this.failures.set(network, [...this.recent(network), this.now()]);
  }

  clear(address: string): void {
    this.failures.delete(networkOf(address));
  }

  private recent(network: string): number[] {
    const since = this.now() - WINDOW_MS;
    const recent = (this.failures.get(network) ?? []).filter((t) => t > since);
    if (recent.length === 0) this.failures.delete(network);
    return recent;
  }
}

/**
 * Mit IPv6 hat ein Anschluss unzählige Adressen und kann sie ständig wechseln. Die ersten
 * drei Blöcke bleiben dabei gleich, deshalb zählen dort nur sie.
 */
export function networkOf(address: string): string {
  if (address.includes('.')) return address;
  const [a, b = '', c = ''] = address.split('::')[0].split(':');
  return [a, b, c].join(':');
}
