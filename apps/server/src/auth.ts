import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.ts';
import { FailureLimit } from './failure-limit.ts';

/**
 * Anmeldung des Hosts mit dem Passwort aus HOST_PASSWORT. Mitspielende brauchen
 * keine Anmeldung. Gespeichert wird je Sitzung nur eine Prüfsumme aus ihrem Schlüssel und dem
 * Passwort. Mit einem neuen Passwort gilt sie nicht mehr, und ohne den Schlüssel lässt sich
 * daran auch kein Passwort ausprobieren.
 */

const SESSION_DAYS = 30;
const MAX_FAILURES = 10;

const sha256 = (text: string) => createHash('sha256').update(text).digest();

export class HostAuth {
  private readonly db: Db;
  private readonly passwordHash: Buffer;
  private readonly now: () => number;
  private readonly failures: FailureLimit;

  constructor(db: Db, password: string, now: () => number = Date.now) {
    this.db = db;
    this.passwordHash = sha256(password);
    this.now = now;
    this.failures = new FailureLimit(MAX_FAILURES, now);
    db.prepare('DELETE FROM host_sessions WHERE expires_at < ?').run(now());
  }

  /** true, wenn von dieser Adresse zuletzt zu viele falsche Passwörter kamen */
  isBlocked(address: string): boolean {
    return this.failures.isBlocked(address);
  }

  /** Liefert den Sitzungsschlüssel fürs Cookie oder null bei falschem Passwort. */
  login(password: string, address: string): string | null {
    if (!timingSafeEqual(sha256(password), this.passwordHash)) {
      this.failures.add(address);
      return null;
    }
    this.failures.clear(address);
    const token = randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO host_sessions (token_hash, expires_at) VALUES (?, ?)')
      .run(this.sessionHash(token), this.now() + SESSION_DAYS * 86_400_000);
    return token;
  }

  isValid(token: string | undefined): boolean {
    if (!token) return false;
    const row = this.db
      .prepare('SELECT 1 FROM host_sessions WHERE token_hash = ? AND expires_at > ?')
      .get(this.sessionHash(token), this.now());
    return row !== undefined;
  }

  logout(token: string): void {
    this.db.prepare('DELETE FROM host_sessions WHERE token_hash = ?').run(this.sessionHash(token));
  }

  get cookieMaxAge(): number {
    return SESSION_DAYS * 86_400;
  }

  private sessionHash(token: string): string {
    return createHmac('sha256', this.passwordHash).update(token).digest('hex');
  }
}
