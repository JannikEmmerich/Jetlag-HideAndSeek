import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { HostAuth } from '../src/auth.ts';
import { openDb, type Db } from '../src/db.ts';

const MINUTE = 60_000;

/** Wie nach dem Start des Servers, nur dass er das Passwort hier in einem Augenblick prüft. */
const start = (db: Db, password: string, now?: () => number) => new HostAuth(db, password, now, 2);

test('Anmelden, abmelden, Ablauf nach 30 Tagen', () => {
  let time = 0;
  const auth = start(openDb(':memory:'), 'geheim-genug', () => time);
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
  const auth = start(openDb(':memory:'), 'geheim-genug', () => time);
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
  const auth = start(openDb(':memory:'), 'geheim-genug');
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
  const token = start(db, 'geheim-genug').login('geheim-genug', '1.1.1.1')!;
  expect(start(db, 'geheim-genug').isValid(token)).toBe(true);
  expect(start(db, 'neues-passwort').isValid(token)).toBe(false);
  // Sonst käme jemand mit einem kopierten Cookie wieder herein.
  expect(start(db, 'geheim-genug').isValid(token)).toBe(false);
});

/** Damit ließe sich zu Hause in Ruhe ausprobieren, welches Passwort passt. */
const checksum = createHash('sha256').update('geheim-genug').digest('hex');

test('aus der Datenbank lassen sich weder Passwort noch Sitzungsschlüssel erraten', () => {
  const db = openDb(':memory:');
  const token = start(db, 'geheim-genug').login('geheim-genug', '1.1.1.1')!;
  const rows = ['host_sessions', 'server_values'].map((table) =>
    db.prepare(`SELECT * FROM ${table}`).all(),
  );
  const stored = JSON.stringify(rows);
  for (const secret of [token, 'geheim-genug', checksum]) expect(stored).not.toContain(secret);
});

test('an der Datenbank Passwörter auszuprobieren ist mühsam', () => {
  const [one, other] = [openDb(':memory:'), openDb(':memory:')].map((db) => {
    const before = performance.now();
    new HostAuth(db, 'geheim-genug');
    // So lange braucht auch ein schneller Rechner für jeden Versuch.
    expect(performance.now() - before).toBeGreaterThan(50);
    return db.prepare('SELECT value FROM server_values').pluck().get();
  });
  // Eine fertige Liste hilft nicht, denn jeder Server speichert etwas anderes.
  expect(one).not.toBe(other);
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
    const auth = start(db, 'geheim-genug');
    // Auch solange der Server läuft, nicht erst beim Beenden
    expect(readFileSync(path).includes(checksum)).toBe(false);
    expect(auth.isValid(auth.login('geheim-genug', '1.1.1.1')!)).toBe(true);
    db.close();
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
