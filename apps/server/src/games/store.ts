import type { FinishedGame, PlayerPosition, RecordedEvent, RegionEdits } from '@app/spiel';
import type { Db } from '../db.ts';
import type { Recipient } from '../push.ts';
import { SharedData } from '../shared-data.ts';

/**
 * Spiele in der Datenbank: Ereignisse, erledigte Aktionen, Zugänge, Standorte, Fotos und
 * Push-Adressen. Von gelöschten Spielen bleibt nur, wer wie lange versteckt war.
 */

export interface StoredGame {
  id: string;
  createdAt: number;
  regionId: string;
  edits: RegionEdits;
}

/** Ergebnis einer Aktion. Kommt sie noch einmal an, gilt es weiter. */
export interface ActionResult {
  player: string;
  id: string;
  error: string | null;
}

export interface Photo {
  id: string;
  data: Buffer;
}

interface GameRow {
  id: string;
  created_at: number;
  region_id: string;
  edits: string;
}

/** Auf mehr Geräten braucht niemand Push-Nachrichten. Das älteste fällt weg. */
const MAX_DEVICES = 5;

export class GameStore {
  private readonly db: Db;
  private readonly photos = new SharedData();
  /** Seit dem letzten Aufräumen wurde etwas gelöscht. */
  private dirty = false;

  constructor(db: Db) {
    this.db = db;
  }

  /** Führt mehrere Änderungen ganz oder gar nicht aus. */
  atomic<T>(change: () => T): T {
    return this.db.transaction(change)();
  }

  all(): StoredGame[] {
    const rows = this.db
      .prepare('SELECT id, created_at, region_id, edits FROM games ORDER BY created_at DESC, id')
      .all() as GameRow[];
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      regionId: row.region_id,
      edits: JSON.parse(row.edits) as RegionEdits,
    }));
  }

  idByCode(code: string): string | null {
    const row = this.db.prepare('SELECT id FROM games WHERE code = ?').get(code) as
      | { id: string }
      | undefined;
    return row?.id ?? null;
  }

  add(game: StoredGame, code: string): void {
    this.db
      .prepare('INSERT INTO games (id, code, created_at, region_id, edits) VALUES (?, ?, ?, ?, ?)')
      .run(game.id, code, game.createdAt, game.regionId, JSON.stringify(game.edits));
  }

  remove(id: string): void {
    this.delete('DELETE FROM games WHERE id = ?', id);
  }

  setEdits(id: string, edits: RegionEdits): void {
    this.db.prepare('UPDATE games SET edits = ? WHERE id = ?').run(JSON.stringify(edits), id);
  }

  events(id: string): RecordedEvent[] {
    const rows = this.db
      .prepare('SELECT at, event FROM game_events WHERE game_id = ? ORDER BY seq')
      .all(id) as { at: number; event: string }[];
    return rows.map((row) => ({
      at: row.at,
      event: JSON.parse(row.event) as RecordedEvent['event'],
    }));
  }

  /** `from`: laufende Nummer des ersten neuen Ereignisses */
  addEvents(id: string, from: number, events: readonly RecordedEvent[]): void {
    const insert = this.db.prepare(
      'INSERT INTO game_events (game_id, seq, at, event) VALUES (?, ?, ?, ?)',
    );
    events.forEach(({ at, event }, i) => insert.run(id, from + i, at, JSON.stringify(event)));
  }

  result(id: string, player: string, action: string): { error: string | null } | null {
    const row = this.db
      .prepare('SELECT error FROM game_actions WHERE game_id = ? AND player = ? AND id = ?')
      .get(id, player, action) as { error: string | null } | undefined;
    return row ?? null;
  }

  addResult(id: string, { player, id: action, error }: ActionResult): void {
    this.db
      .prepare('INSERT INTO game_actions (game_id, player, id, error) VALUES (?, ?, ?, ?)')
      .run(id, player, action, error);
  }

  addKey(id: string, player: string, keyHash: string): void {
    this.db
      .prepare('INSERT INTO game_keys (key_hash, game_id, player) VALUES (?, ?, ?)')
      .run(keyHash, id, player);
  }

  byKey(keyHash: string): { game: string; player: string } | null {
    const row = this.db
      .prepare('SELECT game_id AS game, player FROM game_keys WHERE key_hash = ?')
      .get(keyHash) as { game: string; player: string } | undefined;
    return row ?? null;
  }

  positions(id: string): PlayerPosition[] {
    const rows = this.db
      .prepare('SELECT data FROM positions WHERE game_id = ? ORDER BY player')
      .all(id) as { data: string }[];
    return rows.map((row) => JSON.parse(row.data) as PlayerPosition);
  }

  /** Gespeichert wird immer nur der letzte Standort. */
  setPosition(id: string, position: PlayerPosition): void {
    this.db
      .prepare('INSERT OR REPLACE INTO positions (game_id, player, at, data) VALUES (?, ?, ?, ?)')
      .run(id, position.player, position.at, JSON.stringify(position));
  }

  removePosition(id: string, player: string): void {
    this.delete('DELETE FROM positions WHERE game_id = ? AND player = ?', id, player);
  }

  photo(id: string): Buffer | null {
    const select = this.db.prepare('SELECT data FROM photos WHERE id = ?').pluck();
    return this.photos.get(id, () => (select.get(id) as Buffer | undefined) ?? null);
  }

  addPhoto(game: string, { id, data }: Photo): void {
    this.db.prepare('INSERT INTO photos (id, game_id, data) VALUES (?, ?, ?)').run(id, game, data);
  }

  removePhoto(id: string): void {
    this.photos.forget(id);
    this.delete('DELETE FROM photos WHERE id = ?', id);
  }

  /** Wohin Push-Nachrichten an diese Person gehen. Sie kann mehrere Geräte haben. */
  recipients(id: string, player: string): Recipient[] {
    const rows = this.db
      .prepare('SELECT * FROM push_targets WHERE game_id = ? AND player = ? ORDER BY rowid')
      .all(id, player) as { endpoint: string; p256dh: string; auth: string; contact: string }[];
    return rows.map(({ endpoint, p256dh, auth, contact }) => ({
      endpoint,
      keys: { p256dh, auth },
      contact,
    }));
  }

  /** Ein Gerät gehört immer nur zu einem Spiel, dem letzten, in dem es sich angemeldet hat. */
  addRecipient(id: string, player: string, { endpoint, keys, contact }: Recipient): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO push_targets (endpoint, game_id, player, p256dh, auth, contact)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(endpoint, id, player, keys.p256dh, keys.auth, contact);
    const tooMany = this.recipients(id, player).slice(0, -MAX_DEVICES);
    for (const old of tooMany) this.removeRecipient(old.endpoint);
  }

  removeRecipient(endpoint: string): void {
    this.delete('DELETE FROM push_targets WHERE endpoint = ?', endpoint);
  }

  removeRecipients(id: string, player: string): void {
    this.delete('DELETE FROM push_targets WHERE game_id = ? AND player = ?', id, player);
  }

  finished(): FinishedGame[] {
    const rows = this.db
      .prepare('SELECT * FROM finished_games ORDER BY ended_at DESC, id')
      .all() as { id: string; ended_at: number; region: string; results: string }[];
    return rows.map(({ id, ended_at, region, results }) => ({
      id,
      region,
      endedAt: new Date(ended_at).toISOString(),
      results: JSON.parse(results) as FinishedGame['results'],
    }));
  }

  addFinished({ id, region, endedAt, results }: FinishedGame): void {
    this.db
      .prepare('INSERT INTO finished_games (id, ended_at, region, results) VALUES (?, ?, ?, ?)')
      .run(id, Date.parse(endedAt), region, JSON.stringify(results));
  }

  removeFinished(id: string): void {
    this.delete('DELETE FROM finished_games WHERE id = ?', id);
  }

  /**
   * Was gelöscht ist, steht noch in der zweiten Datei der Datenbank (-wal), bis SQLite sie
   * irgendwann leert. Hier passiert das sofort, damit nichts davon auf der Platte bleibt.
   */
  tidyUp(): void {
    if (!this.dirty || this.db.inTransaction) return;
    this.db.pragma('wal_checkpoint(TRUNCATE)');
    this.dirty = false;
  }

  private delete(sql: string, ...values: string[]): void {
    if (this.db.prepare(sql).run(...values).changes > 0) this.dirty = true;
  }
}
