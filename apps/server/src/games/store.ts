import type { PlayerPosition, RecordedEvent, RegionEdits } from '@app/spiel';
import type { Db } from '../db.ts';

/** Spiele in der Datenbank: Ereignisse, erledigte Aktionen, Zugänge, Standorte und Fotos. */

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

export class GameStore {
  private readonly db: Db;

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
    this.db.prepare('DELETE FROM games WHERE id = ?').run(id);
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
    this.db.prepare('DELETE FROM positions WHERE game_id = ? AND player = ?').run(id, player);
  }

  photo(id: string): Buffer | null {
    const row = this.db.prepare('SELECT data FROM photos WHERE id = ?').get(id) as
      | { data: Buffer }
      | undefined;
    return row?.data ?? null;
  }

  addPhoto(game: string, { id, data }: Photo): void {
    this.db.prepare('INSERT INTO photos (id, game_id, data) VALUES (?, ?, ?)').run(id, game, data);
  }

  removePhoto(id: string): void {
    this.db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  }
}
