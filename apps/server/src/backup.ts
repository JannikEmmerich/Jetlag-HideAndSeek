import Database from 'better-sqlite3';
import { DbError, openDb, type Db } from './db.ts';

/**
 * Nur diese Tabellen kommen in eine Sicherung: die Gebiete mit allem, was der Host daran
 * geändert hat, und die Ergebnisse früherer Spiele. Laufende Spiele fehlen mit Absicht.
 * Ihre Standorte sollen spätestens nach 24 Stunden weg sein, in einer Sicherung blieben sie.
 */
export const SAVED_TABLES = ['regions', 'finished_games'] as const;

/** Zahl der Einträge je Tabelle */
export type Counts = Record<(typeof SAVED_TABLES)[number], number>;

/** Sichert die Datenbank unter diesem Pfad. Der Server darf dabei laufen. */
export function save(path: string): { file: Buffer; counts: Counts } {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  const copy = new Database(':memory:');
  try {
    // Der Aufbau kommt aus der Datenbank selbst, damit sie auf ihrer Version bleibt.
    const schema = db.prepare('SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL').pluck().all();
    copy.exec((schema as string[]).join(';'));
    copy.pragma(`user_version = ${db.pragma('user_version', { simple: true }) as number}`);
    const counts = copyTables(db, copy);
    return { file: copy.serialize(), counts };
  } finally {
    copy.close();
    db.close();
  }
}

/** Ergänzt, was in der Datenbank fehlt. Was schon da ist, bleibt, wie es ist. */
export function restore(db: Db, file: Buffer): Counts {
  const backup = openBackup(file);
  try {
    return db.transaction(() => copyTables(backup, db))();
  } finally {
    backup.close();
  }
}

function openBackup(file: Buffer): Db {
  if (file.length === 0) throw new DbError('Die Sicherung ist leer.');
  try {
    return openDb(file);
  } catch (error) {
    if (error instanceof DbError) throw error;
    throw new DbError('Das ist keine Sicherung dieser App, oder sie ist beschädigt.');
  }
}

function copyTables(from: Db, to: Db): Counts {
  const counts = SAVED_TABLES.map((table) => {
    const select = from.prepare(`SELECT * FROM ${table}`);
    const names = select.columns().map((column) => column.name);
    const values = names.map((name) => `@${name}`);
    const insert = to.prepare(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${values.join(', ')})
       ON CONFLICT DO NOTHING`,
    );
    let count = 0;
    for (const row of select.iterate()) count += insert.run(row).changes;
    return [table, count];
  });
  return Object.fromEntries(counts) as Counts;
}
