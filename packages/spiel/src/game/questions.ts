import type { LonLat } from '../geo.ts';
import type { AnswerKey, Asked } from '../questions/evaluate.ts';
import type { Clue } from '../questions/narrowing.ts';
import { topicKey, type Topic } from '../questions/topic.ts';
import type { Cards } from './settings.ts';

/** Eine gestellte Frage. Ablehnen und Austauschen schließen sie ohne Antwort. */
export interface Question extends Asked, Cards {
  id: string;
  by: string;
  /** Auf der Uhr des Servers */
  askedAt: number;
  /** Bis dahin sollte die Antwort da sein, in Spielzeit */
  answerBy: number;
  status: 'open' | 'answered' | 'refused' | 'swapped';
  /** So oft hintereinander zieht das versteckte Team Karten. */
  draws: number;
  /** Die Zeit ist ohne Antwort abgelaufen. Dann gibt es keine Karten. */
  late: boolean;
  answer: Answer | null;
  /** Wer geantwortet, abgelehnt oder ausgetauscht hat */
  closedBy: string | null;
  corrections: Correction[];
  /** In der Endphase beantwortet. Da bleibt das versteckte Team an einem Ort. */
  endgame: boolean;
  /** Danach ist das versteckte Team umgezogen. Die Antwort zählt nicht mehr. */
  outdated: boolean;
}

export type Answer =
  /** „Ja“, „nein“ oder ein genannter Ort. Daraus folgt, welche Haltestellen möglich bleiben. */
  | { choice: AnswerKey }
  /** null: Ein Foto geht gerade nicht. */
  | { photo: string | null }
  | { text: string }
  /** Es gibt keinen passenden Ort. Das weiß der Server schon beim Stellen der Frage. */
  | { none: true };

export interface Correction {
  by: string;
  at: number;
  /** Die Antwort davor. null: ein Foto, das danach nicht mehr zu sehen ist */
  before: Answer | null;
}

/** Startpunkt für „wärmer oder kälter“. Dieselbe Person fragt später am Ziel. */
export interface Trip {
  player: string;
  from: LonLat;
  startedAt: number;
  /** Nur nach dieser Strecke darf gefragt werden, weil die Frage ausgetauscht wurde. */
  onlyM: number | null;
}

export function openQuestion<Q extends Pick<Question, 'status'>>(
  { questions }: { questions: Q[] },
): Q | undefined {
  return questions.find((q) => q.status === 'open');
}

/**
 * Wie oft wurde das in dieser Runde schon gefragt? Ausgetauschte Fragen zählen nicht, und nach
 * einem Umzug ist jede Frage wieder neu.
 */
export function timesAsked(
  { questions }: { questions: Pick<Question, 'topic' | 'status' | 'outdated'>[] },
  topic: Topic,
): number {
  const key = topicKey(topic);
  return questions.filter(
    (q) => q.status !== 'swapped' && !q.outdated && topicKey(q.topic) === key,
  ).length;
}

/** Bringt die Antwort Karten? */
export function givesCards({ status, late }: Pick<Question, 'status' | 'late'>): boolean {
  return status === 'answered' && !late;
}

/** Was von einer Frage für die Eingrenzung zählt */
export type KnownQuestion = Pick<
  Question,
  'id' | 'topic' | 'at' | 'from' | 'answer' | 'endgame' | 'outdated'
>;

/** Alle Antworten, aus denen folgt, welche Haltestellen möglich bleiben */
export function cluesOf(questions: KnownQuestion[]): Clue[] {
  return questions.flatMap(({ id, topic, at, from, answer, endgame, outdated }) =>
    answer && 'choice' in answer && !outdated
      ? [{ id, asked: { topic, at, from }, answer: answer.choice, endgame }]
      : [],
  );
}

export function sameAnswer(a: Answer | null, b: Answer | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
