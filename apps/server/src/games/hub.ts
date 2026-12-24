import { createHash } from 'node:crypto';
import {
  type GameSummary,
  type JoinInfo,
  type JoinRequest,
  type JoinResult,
  type NewGame,
  type SizeDefaults,
} from '@app/spiel';
import type { Db } from '../db.ts';
import { HttpError } from '../http-error.ts';
import type { RegionStore } from '../regions.ts';
import type { Time } from '../time.ts';
import { Game, type GameParts } from './game.ts';
import { GameStore } from './store.ts';

const HOUR_MS = 60 * 60 * 1000;

export interface HubOptions {
  db: Db;
  regions: RegionStore;
  sizes: SizeDefaults;
  time: Time;
  /** Zufallsbytes für Kennungen, Spielcodes und Schlüssel */
  random: (size: number) => Buffer;
  onError: (message: string) => void;
}

/** Alle Spiele auf diesem Server. Sie laufen auch weiter, wenn gerade kein Handy verbunden ist. */
export class GameHub {
  private readonly options: HubOptions;
  private readonly parts: GameParts;
  private readonly games = new Map<string, Game>();
  private cancelCleanup = () => {};

  constructor(options: HubOptions) {
    const { db, regions, time, random } = options;
    this.options = options;
    this.parts = { store: new GameStore(db), regions, time, random };
    for (const stored of this.parts.store.all()) {
      try {
        this.games.set(stored.id, new Game(stored, this.parts));
      } catch (error) {
        // Ein beschädigtes Spiel soll die anderen nicht aufhalten.
        options.onError(`Das Spiel ${stored.id} lässt sich nicht laden: ${String(error)}`);
      }
    }
    this.cleanUp();
  }

  list(): GameSummary[] {
    return [...this.games.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ id, createdAt, state }) => ({
        id,
        code: state.code,
        region: state.map.name,
        size: state.size,
        testMode: state.testMode,
        createdAt: new Date(createdAt).toISOString(),
        players: state.players.length,
        phase: state.round?.phase ?? null,
      }));
  }

  /** Legt ein Spiel an und nimmt den Host als erste Person auf. */
  create({ region, size, testMode, name, team }: NewGame): JoinResult & { code: string } {
    const { regions, sizes, time, random } = this.options;
    const { store } = this.parts;
    const { version, edits } = regions.snapshot(region);
    const id = random(6).toString('hex');
    const code = this.freeCode();
    const at = time.now();
    const settings = sizes[size];
    const stored = { id, createdAt: at, regionId: region, edits };
    const { game, key } = store.atomic(() => {
      store.add(stored, code);
      const event = { type: 'gameCreated' as const, code, map: version, testMode, size, settings };
      store.addEvents(id, 0, [{ at, event }]);
      const created = new Game(stored, this.parts);
      return { game: created, ...this.addPlayer(created, { name, team: { name: team }, host: true }) };
    });
    this.games.set(id, game);
    return { code, key };
  }

  remove(id: string): void {
    const game = this.games.get(id);
    this.parts.store.remove(id);
    this.games.delete(id);
    game?.close('unknown');
  }

  joinInfo(code: string): JoinInfo {
    const { state } = this.byCode(code);
    return {
      code,
      region: state.map.name,
      testMode: state.testMode,
      teams: state.teams.map((team) => ({
        ...team,
        members: state.players.filter((p) => p.team === team.id).map((p) => p.name),
      })),
      hidingTeam: state.round?.hidingTeam ?? null,
    };
  }

  join({ code, name, team }: JoinRequest, host: boolean): JoinResult {
    return this.addPlayer(this.byCode(code), { name, team, host });
  }

  /** Findet Spiel und Person zu einem persönlichen Schlüssel. */
  find(key: string): { game: Game; player: string } | null {
    const entry = this.parts.store.byKey(hashOf(key));
    const game = entry && this.games.get(entry.game);
    if (!game || !game.state.players.some((p) => p.id === entry.player)) return null;
    return { game, player: entry.player };
  }

  close(): void {
    this.cancelCleanup();
    for (const game of this.games.values()) game.close();
  }

  private byCode(code: string): Game {
    const id = this.parts.store.idByCode(code);
    const game = id && this.games.get(id);
    if (!game) throw new HttpError(404, 'Diesen Spielcode gibt es nicht. Hast du dich vertippt?');
    return game;
  }

  private addPlayer(
    game: Game,
    request: Pick<JoinRequest, 'name' | 'team'> & { host: boolean },
  ): JoinResult {
    const key = this.options.random(32).toString('base64url');
    game.join(request, (player) => this.parts.store.addKey(game.id, player, hashOf(key)));
    return { key };
  }

  private freeCode(): string {
    for (;;) {
      const number = this.options.random(4).readUInt32BE() % 1_000_000;
      const code = String(number).padStart(6, '0');
      if (this.parts.store.idByCode(code) === null) return code;
    }
  }

  /** Löscht jede Stunde Standorte, die zu alt geworden sind. */
  private cleanUp(): void {
    this.cancelCleanup = this.options.time.after(HOUR_MS, () => {
      for (const game of this.games.values()) game.update();
      this.cleanUp();
    });
  }
}

/** Gespeichert wird nur die Prüfsumme. Aus der Datenbank lässt sich kein Zugang ablesen. */
function hashOf(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
