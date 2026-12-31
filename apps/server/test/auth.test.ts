import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { HostAuth } from '../src/auth.ts';
import { openDb } from '../src/db.ts';

const MINUTE = 60_000;

test('Anmelden, abmelden, Ablauf nach 30 Tagen', () => {
  let time = 0;
  const auth = new HostAuth(openDb(':memory:'), 'geheim-genug', () => time);
  expect(auth.isValid(undefined)).toBe(false);
  expect(auth.isValid('ausgedacht')).toBe(false);
  const [a, b] = [auth.login('geheim-genug', '1.1.1.1')!, auth.login('geheim-genug', '1.1.1.1')!];
  expect(a).not.toBe(b);
  auth.logout(a);
  expect(auth.isValid(a)).toBe(false);
  expect(auth.isValid(b)).toBe(true);
  time = 31 * 24 * 60 * MINUTE;
  expect(auth.isValid(b)).toBe(false);
});

test('nach zehn falschen Passwörtern ist die Adresse zehn Minuten gesperrt', () => {
  let time = 0;
  const auth = new HostAuth(openDb(':memory:'), 'geheim-genug', () => time);
  for (let i = 0; i < 10; i++) {
    expect(auth.isBlocked('1.1.1.1')).toBe(false);
    expect(auth.login('falsch', '1.1.1.1')).toBeNull();
    time += 1000;
  }
  expect(auth.isBlocked('1.1.1.1')).toBe(true);
  expect(auth.isBlocked('2.2.2.2')).toBe(false);
  time += 10 * MINUTE;
  expect(auth.isBlocked('1.1.1.1')).toBe(false);
});

test('mit IPv6 hilft es nicht, die Adresse zu wechseln', () => {
  const auth = new HostAuth(openDb(':memory:'), 'geheim-genug');
  for (let i = 0; i < 10; i++) auth.login('falsch', `2001:db8:7:${i}::${i}`);
  expect(auth.isBlocked('2001:db8:7:abcd:1:2:3:4')).toBe(true);
  expect(auth.isBlocked('2001:db8:8::1')).toBe(false);
  expect(auth.isBlocked('2001:db8::7')).toBe(false);

  // So schreibt mancher Proxy IPv4-Adressen.
  for (let i = 0; i < 10; i++) auth.login('falsch', '::ffff:203.0.113.7');
  expect(auth.isBlocked('::ffff:203.0.113.7')).toBe(true);
  expect(auth.isBlocked('::ffff:203.0.113.8')).toBe(false);
});

test('nach einem Neustart bleibt man angemeldet, mit neuem Passwort nicht', () => {
  const db = openDb(':memory:');
  const token = new HostAuth(db, 'geheim-genug').login('geheim-genug', '1.1.1.1')!;
  expect(new HostAuth(db, 'geheim-genug').isValid(token)).toBe(true);
  expect(new HostAuth(db, 'neues-passwort').isValid(token)).toBe(false);
});

/** Damit ließe sich zu Hause in Ruhe ausprobieren, welches Passwort passt. */
const checksum = createHash('sha256').update('geheim-genug').digest('hex');

test('aus der Datenbank lassen sich weder Passwort noch Sitzungsschlüssel erraten', () => {
  const db = openDb(':memory:');
  const token = new HostAuth(db, 'geheim-genug').login('geheim-genug', '1.1.1.1')!;
  const stored = JSON.stringify(db.prepare('SELECT * FROM host_sessions').all());
  for (const secret of [token, 'geheim-genug', checksum]) expect(stored).not.toContain(secret);
});

test('aus einer älteren Datenbank verschwindet die Prüfsumme des Passworts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'db-'));
  const path = join(directory, 'spiel.db');
  try {
    const old = openDb(path);
    old.exec(`
      DROP TABLE host_sessions;
      CREATE TABLE host_sessions (
        token_hash TEXT PRIMARY KEY,
        password_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      INSERT INTO host_sessions VALUES ('abc', '${checksum}', ${Date.now() + 60 * MINUTE});
      PRAGMA user_version = 4;
    `);
    old.close();
    expect(readFileSync(path).includes(checksum)).toBe(true);

    const db = openDb(path);
    const auth = new HostAuth(db, 'geheim-genug');
    expect(auth.isValid(auth.login('geheim-genug', '1.1.1.1')!)).toBe(true);
    db.close();
    expect(readFileSync(path).includes(checksum)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test('eine Datenbank aus einer neueren Version wird nicht angefasst', () => {
  const directory = mkdtempSync(join(tmpdir(), 'db-'));
  const path = join(directory, 'spiel.db');
  try {
    const db = openDb(path);
    db.pragma('user_version = 999');
    db.close();
    expect(() => openDb(path)).toThrow('stammt von einer neueren Version der App');
  } finally {
    rmSync(directory, { recursive: true });
  }
});
