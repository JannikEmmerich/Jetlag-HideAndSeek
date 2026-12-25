import { mkdtempSync, rmSync } from 'node:fs';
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

test('in der Datenbank steht weder das Passwort noch der Sitzungsschlüssel', () => {
  const db = openDb(':memory:');
  const token = new HostAuth(db, 'geheim-genug').login('geheim-genug', '1.1.1.1')!;
  const stored = JSON.stringify(db.prepare('SELECT * FROM host_sessions').all());
  expect(stored).not.toContain(token);
  expect(stored).not.toContain('geheim-genug');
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
