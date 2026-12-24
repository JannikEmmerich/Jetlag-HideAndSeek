import type { Question } from '@app/spiel';
import type { Facts } from '../../../game/board.ts';
import { useRound, type InRound } from '../round-context.ts';
import { nearestText, sentenceOf } from './wording.ts';

/** Die Frage als Satz und darunter, womit verglichen wird */
export function QuestionText({
  topic,
  facts,
  role,
  here = null,
}: Pick<Question, 'topic'> & {
  facts: Pick<Facts, 'own'> | undefined;
  role: InRound['role'];
  /** Was am eigenen Standort gilt, nur beim Antworten */
  here?: Facts['own'];
}) {
  const { terrain } = useRound();
  const own = facts?.own ?? null;
  // Bei Gemeinden und Stadtteilen steht der Name schon im Satz.
  const named = topic.kind === 'match' && 'level' in topic;
  const theirs = named ? null : nearestText(topic, own);
  const mine = nearestText(topic, here);
  return (
    <div className="question">
      <p className="question__text">{sentenceOf(topic, own, terrain)}</p>
      {theirs && (
        <p>
          {role === 'seeker' ? 'Bei uns' : 'Bei den Suchenden'}: {theirs}
        </p>
      )}
      {mine && <p>Bei dir: {mine}</p>}
    </div>
  );
}
