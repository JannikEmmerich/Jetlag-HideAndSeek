import type { z } from 'zod';
import type { topicSchema } from './topic-schema.ts';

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

/** Geprüft wird sie in topic-schema.ts. So bleibt die Prüfung aus der Oberfläche heraus. */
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
