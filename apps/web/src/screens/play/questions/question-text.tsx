import type { Landmark, Question } from '@app/spiel';
import type { Facts } from '../../../game/board.ts';
import { useRound, type InRound } from '../round-context.ts';
import { ignoredText, nearestText, sentenceOf } from './wording.ts';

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
  here?: Landmark | null;
}) {
  const { terrain } = useRound();
  const own = facts?.own ?? null;
  const byHand = 'own' in topic && topic.own !== undefined;
  // Bei Gemeinden und Stadtteilen steht der Name schon im Satz.
  const named = topic.kind === 'match' && 'level' in topic && !byHand;
  const theirs = named ? null : nearestText(topic, own);
  const ignored = own && ignoredText(own.ignored);
  const mine = nearestText(topic, here);
  return (
    <div className="question">
      <p className="question__text">{sentenceOf(topic, own, terrain)}</p>
      {theirs && (
        <p>
          {role === 'seeker' ? 'Bei uns' : 'Bei den Suchenden'}: {theirs}
          {byHand && ', von Hand gewählt'}
        </p>
      )}
      {ignored && <p>{ignored}</p>}
      {mine && <p>Bei dir: {mine}</p>}
    </div>
  );
}
