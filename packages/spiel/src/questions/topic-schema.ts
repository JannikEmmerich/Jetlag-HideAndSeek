import { z } from 'zod';
import { idSchema } from '../config.ts';
import { LIMITS } from '../game/settings.ts';
import { osmId } from '../region.ts';
import { whole } from '../validation.ts';
import type { QuestionKind } from './topic.ts';

const distanceM = whole(LIMITS.questionDistanceM);
export const questionTextSchema = z
  .string()
  .trim()
  .min(1, 'Der Text fehlt')
  .max(LIMITS.questionText, `Der Text darf höchstens ${LIMITS.questionText} Zeichen haben`);

/**
 * match: Ist es bei beiden dasselbe?
 * measure: Ist es bis dorthin näher als bei der fragenden Person?
 */
const compared = z.enum(['match', 'measure'] satisfies QuestionKind[]);
/**
 * Was die Suchenden statt der Vorauswahl genommen haben. Fehlt es, zählt ihr Standort. Was
 * ihnen näher liegt als ihre Wahl, zählt bei dieser Frage für beide Seiten nicht.
 */
const own = osmId.optional();

/** Wonach gefragt wird. Dazu kommt bei jeder Frage der Standort der fragenden Person. */
export const topicSchema = z.union([
  /** Der nächste Ort dieses Typs */
  z.strictObject({ kind: compared, place: idSchema, own }),
  /** Die eigene Gemeinde, der eigene Stadtteil … */
  z.strictObject({ kind: z.literal('match'), level: idSchema, own }),
  /** … oder die nächste Grenze */
  z.strictObject({ kind: z.literal('measure'), level: idSchema }),
  /** Hält diese Fahrt an der gewählten Haltestelle? */
  z.strictObject({
    kind: z.literal('match'),
    line: z.string().min(1).max(200),
    variant: z.string().min(1).max(40),
  }),
  z.strictObject({ kind: z.literal('radar'), radiusM: distanceM }),
  z.strictObject({ kind: z.literal('thermometer'), distanceM }),
  z.strictObject({ kind: z.literal('tentacle'), place: idSchema, radiusM: distanceM }),
  z.strictObject({ kind: z.literal('photo'), text: questionTextSchema }),
  z.strictObject({
    kind: z.literal('free'),
    text: questionTextSchema,
    draw: whole(LIMITS.cards),
    keep: whole(LIMITS.cards),
  }),
]);
