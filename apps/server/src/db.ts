import Database from 'better-sqlite3';

export type Db = Database.Database;

/** Jeder Eintrag bringt die Datenbank eine Version weiter. Alte Einträge nie ändern. */
const MIGRATIONS = [
  `
  CREATE TABLE host_sessions (
    token_hash TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE regions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    data BLOB NOT NULL,
    info TEXT NOT NULL,
    edits TEXT NOT NULL
  ) STRICT;

  CREATE TABLE geocode_cache (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  `,
];

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true }) as number;
  if (version > MIGRATIONS.length) {
    db.close();
    throw new Error(`Die Datenbank ${path} stammt von einer neueren Version der App.`);
  }
  for (let next = version; next < MIGRATIONS.length; next++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[next]);
      db.pragma(`user_version = ${next + 1}`);
    })();
  }
  return db;
}
