import { createHash } from 'node:crypto';
import {
  type GameList,
  type JoinInfo,
  type JoinRequest,
  type JoinResult,
  type NewGame,
  type SizeDefaults,
} from '@app/spiel';
import type { Db } from '../db.ts';
import { HttpError } from '../http-error.ts';
import type { PushSender } from '../push.ts';
import type { RegionStore } from '../regions.ts';
import type { Time } from '../time.ts';
import { Game, type GameParts } from './game.ts';
import { Notifier } from './notifier.ts';
import { GameStore } from './store.ts';

export interface HubOptions {
  db: Db;
  regions: RegionStore;
  push: PushSender;
  sizes: SizeDefaults;
  time: Time;
  /** Zufallsbytes für Kennungen, Spielcodes und Schlüssel */
  random: (size: number) => Buffer;
  onError: (message: string) => void;
}

/** Alle Spiele auf diesem Server. Sie laufen auch weiter, wenn gerade kein Handy verbunden ist. */
export class GameHub {
  readonly notifier: Notifier;
  private readonly options: HubOptions;
  private readonly parts: GameParts;
  private readonly games = new Map<string, Game>();

  constructor(options: HubOptions) {
    const { db, regions, push, time, random, onError } = options;
    const store = new GameStore(db);
    this.options = options;
    this.notifier = new Notifier(store, push, onError);
    this.parts = {
      store,
      regions,
      time,
      random,
      notify: (game, notice) => this.notifier.notify(game, notice),
      expire: (game) => this.expire(game),
    };
    for (const stored of store.all()) {
      try {
        const game = new Game(stored, this.parts);
        this.games.set(stored.id, game);
        game.update();
      } catch (error) {
        // Ein beschädigtes Spiel soll die anderen nicht aufhalten.
        this.games.delete(stored.id);
        onError(`Das Spiel ${stored.id} lässt sich nicht laden: ${String(error)}`);
      }
    }
  }

  list(): GameList {
    const games = [...this.games.values()]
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
        ended: state.endedAt !== null,
      }));
    return { games, finished: this.parts.store.finished() };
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

  /** Löscht ein Spiel auf Wunsch des Hosts, auch wenn davon nur noch die Zeiten da sind. */
  remove(id: string): void {
    this.forget(id, () => this.parts.store.removeFinished(id));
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
      ended: state.endedAt !== null,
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
    for (const game of this.games.values()) game.close();
    this.options.push.close();
  }

  /** Einen Tag nach dem Ende bleiben von einem Spiel nur Teamnamen und Zeiten. */
  private expire({ id, state }: Game): void {
    const { results, map, endedAt } = state;
    this.forget(id, () => {
      if (results.length === 0) return;
      this.parts.store.addFinished({
        id,
        region: map.name,
        endedAt: new Date(endedAt!).toISOString(),
        results: results.map(({ round, team, timeMs, bonusMinutes }) => ({
          round,
          team,
          timeMs,
          bonusMinutes,
        })),
      });
    });
  }

  private forget(id: string, alongside: () => void): void {
    const { store } = this.parts;
    const game = this.games.get(id);
    store.atomic(() => {
      store.remove(id);
      alongside();
    });
    store.tidyUp();
    this.games.delete(id);
    game?.close('unknown');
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
}

/** Gespeichert wird nur die Prüfsumme. Aus der Datenbank lässt sich kein Zugang ablesen. */
function hashOf(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
