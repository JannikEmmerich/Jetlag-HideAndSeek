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

const kind = <K extends QuestionKind>(name: K) => z.literal(name);
const distanceM = whole(LIMITS.questionDistanceM);
const text = z
  .string()
  .trim()
  .min(1, 'Der Text fehlt')
  .max(LIMITS.questionText, `Der Text darf höchstens ${LIMITS.questionText} Zeichen haben`);

/** Wonach gefragt wird. Dazu kommt bei jeder Frage der Standort der fragenden Person. */
export const topicSchema = z.union([
  /** Ist der nächste Ort dieses Typs bei beiden derselbe? */
  z.strictObject({ kind: kind('match'), place: idSchema }),
  /** Sind beide in derselben Gemeinde, demselben Stadtteil …? */
  z.strictObject({ kind: kind('match'), level: idSchema }),
  /** Hält diese Fahrt an der gewählten Haltestelle? */
  z.strictObject({
    kind: kind('match'),
    line: z.string().min(1).max(200),
    variant: z.string().min(1).max(40),
  }),
  /** Ist es bis zum nächsten Ort dieses Typs näher als bei der fragenden Person? */
  z.strictObject({ kind: kind('measure'), place: idSchema }),
  /** Dasselbe mit der nächsten Grenze einer Verwaltungsebene */
  z.strictObject({ kind: kind('measure'), level: idSchema }),
  z.strictObject({ kind: kind('radar'), radiusM: distanceM }),
  z.strictObject({ kind: kind('thermometer'), distanceM }),
  z.strictObject({ kind: kind('tentacle'), place: idSchema, radiusM: distanceM }),
  z.strictObject({ kind: kind('photo'), text }),
  z.strictObject({
    kind: kind('free'),
    text,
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
