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

/** Eine Frage, zu der die App etwas vorauswählt: den nächsten Ort oder das eigene Gebiet */
export type PreselectingTopic =
  | Extract<Topic, { kind: 'match' | 'measure'; place: string }>
  | Extract<Topic, { kind: 'match'; level: string }>;

export function isPreselecting(topic: Topic): topic is PreselectingTopic {
  if (topic.kind === 'match') return !('line' in topic);
  return topic.kind === 'measure' && 'place' in topic;
}

/**
 * Gleicher Schlüssel heißt: dieselbe Frage noch einmal. Der Standort zählt dabei nicht, auch
 * nicht eine eigene Wahl oder um welche Linie es geht.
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
