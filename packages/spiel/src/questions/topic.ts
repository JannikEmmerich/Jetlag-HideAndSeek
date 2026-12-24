import { z } from 'zod';
import { idSchema } from '../config.ts';
import { LIMITS } from '../game/settings.ts';
import { whole } from '../validation.ts';

/** Die Fragearten. In der Oberfläche heißen sie anders, siehe docs/etappe-3.md. */
export const QUESTION_KINDS = [
  'match',
  'measure',
  'radar',
  'thermometer',
  'tentacle',
  'photo',
  'free',
] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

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

/** Wonach gefragt wird. Dazu kommt bei jeder Frage der Standort der fragenden Person. */
export const topicSchema = z.union([
  /** Der nächste Ort dieses Typs */
  z.strictObject({ kind: compared, place: idSchema }),
  /** Die eigene Gemeinde, der eigene Stadtteil … oder deren nächste Grenze */
  z.strictObject({ kind: compared, level: idSchema }),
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

export type Topic = z.infer<typeof topicSchema>;

/**
 * Gleicher Schlüssel heißt: dieselbe Frage noch einmal. Der Standort zählt dabei nicht, und
 * bei Linien auch nicht, um welche es geht.
 */
export function topicKey(topic: Topic): string {
  switch (topic.kind) {
    case 'match':
    case 'measure':
      if ('place' in topic) return `${topic.kind}/place/${topic.place}`;
      if ('level' in topic) return `${topic.kind}/level/${topic.level}`;
      return `${topic.kind}/line`;
    case 'radar':
      return `radar/${topic.radiusM}`;
    case 'thermometer':
      return `thermometer/${topic.distanceM}`;
    case 'tentacle':
      return `tentacle/${topic.place}/${topic.radiusM}`;
    case 'photo':
    case 'free':
      return `${topic.kind}/${topic.text.toLocaleLowerCase('de').replace(/\s+/g, ' ')}`;
  }
}
