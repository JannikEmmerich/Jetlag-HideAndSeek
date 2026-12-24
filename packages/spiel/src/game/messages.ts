import { z } from 'zod';
import { lonLatSchema } from '../region.ts';
import { whole } from '../validation.ts';
import { GAME_SIZES, LIMITS, type GameSettings } from './settings.ts';
import type { GameView, PlayerPosition } from './views.ts';

/**
 * Was sich Handy und Server während des Spiels schicken. Vom Handy kommen Aktionen und
 * Standorte, vom Server der Stand, wie ihn die Rolle sehen darf.
 */

/** Ändert sich, wenn alte Oberflächen den Server nicht mehr verstehen. */
export const PROTOCOL_VERSION = 1;

const playerId = z.string().regex(/^p\d{1,6}$/);
const teamId = z.string().regex(/^t\d{1,6}$/);
const stationId = z.string().regex(/^[nwr]\d{1,18}$/);

const personName = z
  .string()
  .trim()
  .min(1, 'Der Name fehlt')
  .max(LIMITS.name, `Der Name darf höchstens ${LIMITS.name} Zeichen haben`);

export const settingsSchema: z.ZodType<GameSettings> = z.object({
  hidingMinutes: whole(LIMITS.hidingMinutes),
  zoneRadiusM: whole(LIMITS.zoneRadiusM),
  seekersVisible: z.boolean(),
});

const sizeSchema = z.enum(GAME_SIZES);

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rename'), name: personName }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('newTeam'), name: personName }),
  z.object({ type: z.literal('renameTeam'), team: teamId, name: personName }),
  z.object({ type: z.literal('joinTeam'), team: teamId }),
  /** Das versteckte Team entscheidet, ob jemand mitten in der Runde dazukommt. */
  z.object({ type: z.literal('answerRequest'), player: playerId, accept: z.boolean() }),
  z.object({ type: z.literal('makeHost'), player: playerId }),
  z.object({ type: z.literal('removePlayer'), player: playerId }),
  z.object({ type: z.literal('changeSettings'), size: sizeSchema, settings: settingsSchema }),
  z.object({ type: z.literal('startRound'), team: teamId }),
  z.object({ type: z.literal('abortRound') }),
  /** `round`: Eine Wahl aus dem Funkloch gilt nicht für eine spätere Runde. */
  z.object({ type: z.literal('chooseStation'), round: z.number().int(), station: stationId }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('setSpeed'), speed: whole({ min: 1, max: LIMITS.speed }) }),
]);

export type Action = z.infer<typeof actionSchema>;

const timeSchema = z.number().int().positive();

const positionSchema = z.object({
  /** Zeitpunkt der Ortung, umgerechnet auf die Uhr des Servers */
  at: timeSchema,
  position: lonLatSchema,
  /** null: von Hand gesetzt oder simuliert */
  accuracyM: z.number().min(0).max(1_000_000).nullable(),
  source: z.enum(['gps', 'manual', 'simulated']),
});

export type Position = z.infer<typeof positionSchema>;

export const clientMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), version: z.number(), key: z.string().max(100) }),
  /** `id` ist auf dem Handy ausgedacht. Kommt sie doppelt an, zählt die Aktion einmal. */
  z.object({
    t: z.literal('do'),
    id: z.string().regex(/^[\w-]{8,64}$/),
    madeAt: timeSchema,
    action: actionSchema,
  }),
  z.object({ t: z.literal('position'), position: positionSchema }),
  z.object({ t: z.literal('ping'), sent: z.number() }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ServerMessage =
  | { t: 'view'; now: number; view: GameView }
  /** `all`: Die Liste ersetzt alle bisherigen Standorte, sonst ergänzt sie diese. */
  | { t: 'positions'; now: number; all: boolean; list: PlayerPosition[] }
  | { t: 'result'; id: string; error: string | null }
  | { t: 'pong'; sent: number; now: number }
  /** Danach trennt der Server die Verbindung, neu verbinden bringt nichts. */
  | { t: 'bye'; reason: 'unknown' | 'outdated' };

/** Ein bestehendes Team oder der Name für ein neues */
const teamChoiceSchema = z.union([z.object({ id: teamId }), z.object({ name: personName })]);

export type TeamChoice = z.infer<typeof teamChoiceSchema>;

export const newGameSchema = z.object({
  region: z.string().regex(/^[0-9a-f]{1,40}$/),
  size: sizeSchema,
  testMode: z.boolean(),
  name: personName,
  team: personName,
});

export type NewGame = z.infer<typeof newGameSchema>;

export const joinRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Der Spielcode hat sechs Ziffern'),
  name: personName,
  team: teamChoiceSchema,
});

export type JoinRequest = z.infer<typeof joinRequestSchema>;
