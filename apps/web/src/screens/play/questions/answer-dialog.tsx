import { useEffect, useId, useState, type FormEvent } from 'react';
import type { HiderView, Question } from '@app/spiel';
import type { Hint } from '../../../game/board.ts';
import type { PhoneAction } from '../../../game/connection.ts';
import { FRESH_MS } from '../../../game/own-position.ts';
import { useServerTime } from '../../../game/use-server-time.ts';
import { formatDistance } from '../../../lib/format.ts';
import { Button, Notice } from '../../../ui/controls.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import { PlaceCheck } from '../own-place.tsx';
import { usePlay } from '../play.tsx';
import { useRound } from '../round-context.ts';
import { OLD_POSITION_MS } from '../round-map.tsx';
import { AnswerInput, type Draft } from './answer-input.tsx';
import { hasArea } from './area.tsx';
import { QuestionText } from './question-text.tsx';
import { useHint } from './use-hint.ts';
import { choiceText } from './wording.ts';

/** Antworten: Die App ortet und schlägt etwas vor, entscheiden muss ein Mensch. */
export function AnswerDialog({
  view,
  question,
  onClose,
}: {
  view: HiderView;
  question: Question;
  onClose: () => void;
}) {
  const { game, own } = usePlay();
  const { overview } = useRound();
  const form = useId();
  const placeCounts = hasArea(question.topic);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [locating, setLocating] = useState(placeCounts);
  const hint = useHint(view, question);
  const { kind } = question.topic;

  const { locate } = own;
  useEffect(() => {
    if (placeCounts) void locate(FRESH_MS).finally(() => setLocating(false));
  }, [locate, placeCounts]);

  const answer = draft ?? (hint && !locating ? { choice: hint.answer } : null);
  const send = (given: Draft | { photo: null }) => {
    const { number } = view.round;
    // Kommt die Antwort nicht gleich an, steht das in der Leiste über der Liste.
    void game.do({ type: 'answer', round: number, question: question.id, answer: given } as PhoneAction);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (answer) send(answer);
  };

  return (
    <Dialog title="Antworten" onClose={onClose}>
      <QuestionText
        topic={question.topic}
        facts={overview.facts[question.id]}
        role="hider"
        here={hint?.here}
      />
      {locating ? (
        <p role="status">Du wirst gerade geortet …</p>
      ) : hint ? (
        <Advice question={question} hint={hint} />
      ) : (
        placeCounts && <p>Ohne deinen Standort gibt es keinen Vorschlag.</p>
      )}
      <form id={form} className="stack" onSubmit={submit}>
        <AnswerInput question={question} value={answer} onChange={setDraft} />
      </form>
      {placeCounts && <PlaceCheck role="hider" />}
      <div className="actions">
        {kind === 'photo' && <Button onClick={() => send({ photo: null })}>Geht gerade nicht</Button>}
        {/* Außerhalb des Formulars, sonst schickte die Eingabetaste in der Haltestellensuche ab. */}
        <Button type="submit" form={form} variant="main" disabled={!answer}>
          Antwort abschicken
        </Button>
      </div>
    </Dialog>
  );
}

/** Der Vorschlag und wie sicher er ist */
function Advice({ question, hint }: { question: Question; hint: Hint }) {
  const { game, own } = usePlay();
  const { terrain, overview } = useRound();
  const now = useServerTime(game);
  const facts = overview.facts[question.id];
  const { alternatives, marginM, outsideM } = hint;
  const text = (answer: string) => `„${choiceText(question, answer, facts, terrain)}“`;
  const old = own.position !== null && now - own.position.at > OLD_POSITION_MS;
  return (
    <>
      <p>
        Vorschlag der App: <strong>{text(hint.answer)}</strong>.{' '}
        {marginM !== null &&
          alternatives.length === 0 &&
          `Eine andere Antwort würde erst ${formatDistance(marginM)} weiter stimmen.`}
      </p>
      {alternatives.length > 0 && (
        <Notice kind="warning">
          Es ist knapp: So ungenau, wie du geortet bist, könnte auch {text(alternatives[0])} stimmen.
          Sieh auf der Karte nach.
        </Notice>
      )}
      {outsideM > 0 && (
        <Notice kind="warning">
          Du bist {formatDistance(outsideM)} außerhalb eurer Zone. Es zählt ein Ort in der Zone.
        </Notice>
      )}
      {marginM !== null && old && (
        <Notice kind="warning">Dein Standort ist alt. Stimmt er noch? Sonst setz ihn von Hand.</Notice>
      )}
    </>
  );
}
