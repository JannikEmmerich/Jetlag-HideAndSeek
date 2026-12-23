import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.ts';

/**
 * Anmeldung des Hosts mit dem Passwort aus HOST_PASSWORT. Mitspielende brauchen
 * keine Anmeldung. Gespeichert wird nur der Hash des Sitzungsschlüssels.
 */

const SESSION_DAYS = 30;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;

const sha256 = (text: string) => createHash('sha256').update(text).digest();

export class HostAuth {
  private readonly db: Db;
  private readonly passwordHash: Buffer;
  private readonly now: () => number;
  private readonly failures = new Map<string, number[]>();

  constructor(db: Db, password: string, now: () => number = Date.now) {
    this.db = db;
    this.passwordHash = sha256(password);
    this.now = now;
    // Mit einem neuen Passwort gelten alte Anmeldungen nicht mehr.
    db.prepare('DELETE FROM host_sessions WHERE password_hash <> ? OR expires_at < ?').run(
      this.passwordHash.toString('hex'),
      now(),
    );
  }

  /** true, wenn von dieser Adresse zuletzt zu viele falsche Passwörter kamen */
  isBlocked(address: string): boolean {
    return this.recentFailures(address).length >= MAX_FAILURES;
  }

  /** Liefert den Sitzungsschlüssel fürs Cookie oder null bei falschem Passwort. */
  login(password: string, address: string): string | null {
    if (!timingSafeEqual(sha256(password), this.passwordHash)) {
      this.failures.set(address, [...this.recentFailures(address), this.now()]);
      return null;
    }
    this.failures.delete(address);
    const token = randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO host_sessions (token_hash, password_hash, expires_at) VALUES (?, ?, ?)')
      .run(
        sha256(token).toString('hex'),
        this.passwordHash.toString('hex'),
        this.now() + SESSION_DAYS * 86_400_000,
      );
    return token;
  }

  isValid(token: string | undefined): boolean {
    if (!token) return false;
    const row = this.db
      .prepare('SELECT 1 FROM host_sessions WHERE token_hash = ? AND expires_at > ?')
      .get(sha256(token).toString('hex'), this.now());
    return row !== undefined;
  }

  logout(token: string): void {
    this.db
      .prepare('DELETE FROM host_sessions WHERE token_hash = ?')
      .run(sha256(token).toString('hex'));
  }

  get cookieMaxAge(): number {
    return SESSION_DAYS * 86_400;
  }

  private recentFailures(address: string): number[] {
    const since = this.now() - FAILURE_WINDOW_MS;
    const recent = (this.failures.get(address) ?? []).filter((t) => t > since);
    if (recent.length === 0) this.failures.delete(address);
    return recent;
  }
}
