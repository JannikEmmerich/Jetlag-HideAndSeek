import { z } from 'zod';
import { idSchema } from '../config.ts';
import { questionTextSchema, topicSchema } from '../questions/topic-schema.ts';
import { lonLatSchema, stationIdSchema } from '../region.ts';
import { whole } from '../validation.ts';
import type { Answer } from './questions.ts';
import {
  GAME_SIZES,
  LIMITS,
  REPEATS,
  type GameSettings,
  type QuestionSettings,
} from './settings.ts';
import type { GameView, PlayerPosition } from './views.ts';

/**
 * Was sich Handy und Server während des Spiels schicken. Vom Handy kommen Aktionen und
 * Standorte, vom Server der Stand, wie ihn die Rolle sehen darf.
 */

const playerId = z.string().regex(/^p\d{1,6}$/);
const teamId = z.string().regex(/^t\d{1,6}$/);

const personName = z
  .string()
  .trim()
  .min(1, 'Der Name fehlt')
  .max(LIMITS.name, `Der Name darf höchstens ${LIMITS.name} Zeichen haben`);

const kindFields = { on: z.boolean(), draw: whole(LIMITS.cards), keep: whole(LIMITS.cards) };
const ids = z.array(idSchema).max(60);
const distances = z.array(whole(LIMITS.questionDistanceM)).max(LIMITS.distances);

const questionSettingsSchema: z.ZodType<QuestionSettings> = z.object({
  match: z.object({ ...kindFields, placesOff: ids, levelsOff: ids, lines: z.boolean() }),
  measure: z.object({ ...kindFields, placesOff: ids, levelsOff: ids }),
  radar: z.object({ ...kindFields, radiiM: distances, anyRadius: z.boolean() }),
  thermometer: z.object({ ...kindFields, distancesM: distances }),
  tentacle: z.object({
    ...kindFields,
    circles: z
      .array(z.object({ radiusM: whole(LIMITS.questionDistanceM), places: ids }))
      .max(LIMITS.distances),
  }),
  photo: z.object(kindFields),
  free: z.object(kindFields),
});

export const settingsSchema: z.ZodType<GameSettings> = z.object({
  hidingMinutes: whole(LIMITS.hidingMinutes),
  zoneRadiusM: whole(LIMITS.zoneRadiusM),
  seekersVisible: z.boolean(),
  answerMinutes: whole(LIMITS.answerMinutes),
  photoMinutes: whole(LIMITS.answerMinutes),
  preview: z.boolean(),
  repeat: z.enum(REPEATS),
  refuse: z.boolean(),
  swap: z.boolean(),
  questions: questionSettingsSchema,
});

const sizeSchema = z.enum(GAME_SIZES);

const questionId = z.string().regex(/^q\d{1,4}$/);

/** Antworten als Nachricht. Ein Foto ist dafür zu groß, siehe `photoRequestSchema`. */
const answerSchema = z.union([
  z.strictObject({ choice: z.string().min(1).max(40) }),
  z.strictObject({ photo: z.null() }),
  z.strictObject({ text: questionTextSchema }),
]) satisfies z.ZodType<Answer>;

/** Eine Aktion aus dem Funkloch gilt nicht für eine spätere Runde. */
const inRound = { round: z.number().int() };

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
  z.object({ type: z.literal('chooseStation'), ...inRound, station: stationIdSchema }),
  z.object({ type: z.literal('startTrip'), ...inRound, position: lonLatSchema }),
  z.object({ type: z.literal('cancelTrip'), ...inRound }),
  z.object({ type: z.literal('ask'), ...inRound, topic: topicSchema, position: lonLatSchema }),
  z.object({ type: z.literal('answer'), ...inRound, question: questionId, answer: answerSchema }),
  z.object({ type: z.literal('refuse'), ...inRound, question: questionId }),
  z.object({ type: z.literal('swap'), ...inRound, question: questionId }),
  z.object({ type: z.literal('correct'), ...inRound, question: questionId, answer: answerSchema }),
  z.object({
    type: z.literal('markStations'),
    ...inRound,
    stations: z.array(stationIdSchema).min(1).max(5000),
    excluded: z.boolean(),
  }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('setSpeed'), speed: whole({ min: 1, max: LIMITS.speed }) }),
]);

export type Action = z.infer<typeof actionSchema>;

const timeSchema = z.number().int().positive();
/** Auf dem Handy ausgedacht. Kommt eine Aktion doppelt an, zählt sie einmal. */
const actionId = z.string().regex(/^[\w-]{8,64}$/);

/** Angaben zu einem Foto, als Teil der Adresse. Das Foto selbst ist der Inhalt der Anfrage. */
export const photoRequestSchema = z.object({
  id: actionId,
  madeAt: z.coerce.number().pipe(timeSchema),
  type: z.enum(['answer', 'correct']),
  round: z.coerce.number().int(),
  question: questionId,
});

export type PhotoRequest = z.infer<typeof photoRequestSchema>;

/** Antwort mit Foto. Dessen Kennung vergibt der Server. */
export type PhotoAction = Pick<PhotoRequest, 'type' | 'round' | 'question'> & {
  answer: { photo: string };
};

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
  z.object({ t: z.literal('do'), id: actionId, madeAt: timeSchema, action: actionSchema }),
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
