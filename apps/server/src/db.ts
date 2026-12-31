import Database from 'better-sqlite3';

export type Db = Database.Database;

export class DbError extends Error {
  override name = 'DbError';
}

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
  `
  CREATE TABLE games (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    region_id TEXT NOT NULL REFERENCES regions (id),
    edits TEXT NOT NULL
  ) STRICT;

  CREATE TABLE game_events (
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    at INTEGER NOT NULL,
    event TEXT NOT NULL,
    PRIMARY KEY (game_id, seq)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE game_actions (
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    player TEXT NOT NULL,
    id TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (game_id, player, id)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE game_keys (
    key_hash TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    player TEXT NOT NULL
  ) STRICT;

  CREATE TABLE positions (
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    player TEXT NOT NULL,
    at INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (game_id, player)
  ) STRICT, WITHOUT ROWID;
  `,
  `
  CREATE TABLE photos (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    data BLOB NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE server_values (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE push_targets (
    endpoint TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    player TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    contact TEXT NOT NULL
  ) STRICT;

  CREATE TABLE finished_games (
    id TEXT PRIMARY KEY,
    ended_at INTEGER NOT NULL,
    region TEXT NOT NULL,
    results TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- Aus der Prüfsumme des Passworts ließ sich ein einfaches Passwort erraten.
  DELETE FROM host_sessions;
  ALTER TABLE host_sessions DROP COLUMN password_hash;
  `,
];

/** `source`: Pfad der Datei oder ihr Inhalt. Der Inhalt bleibt im Arbeitsspeicher. */
export function openDb(source: string | Buffer): Db {
  const db = new Database(source);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Gelöschte Standorte sollen auch in der Datei nicht stehen bleiben.
  db.pragma('secure_delete = ON');
  const version = db.pragma('user_version', { simple: true }) as number;
  if (version > MIGRATIONS.length) {
    db.close();
    throw new DbError('Die Datenbank stammt von einer neueren Version der App.');
  }
  for (let next = version; next < MIGRATIONS.length; next++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[next]);
      db.pragma(`user_version = ${next + 1}`);
    })();
  }
  return db;
}
