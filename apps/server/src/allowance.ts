/**
 * Ein Vorrat für jede Person oder jeden Anschluss, der sich von selbst wieder füllt. Handys
 * kommen damit immer aus, Programme, die den Server mit Anfragen überschütten, nicht.
 */
export class Allowance {
  private readonly most: number;
  private readonly perSecond: number;
  private readonly now: () => number;
  private readonly stocks = new Map<string, { left: number; at: number }>();

  constructor(options: { most: number; perSecond: number; now: () => number }) {
    this.most = options.most;
    this.perSecond = options.perSecond;
    this.now = options.now;
  }

  /** Nimmt etwas aus dem Vorrat. false: So viel ist nicht mehr da. */
  take(who: string, amount = 1): boolean {
    const now = this.now();
    const { left, at } = this.stocks.get(who) ?? { left: this.most, at: now };
    // Die Uhr des Servers kann auch zurückgestellt werden.
    const refill = (Math.max(0, now - at) / 1000) * this.perSecond;
    const stock = Math.min(this.most, left + refill);
    const enough = stock >= amount;
    this.stocks.set(who, { left: enough ? stock - amount : stock, at: now });
    return enough;
  }
}
