import { useState } from 'react';
import type { Answer, Question } from '@app/spiel';
import { useServerTime } from '../../../game/use-server-time.ts';
import { formatAge, formatNumber } from '../../../lib/format.ts';
import { Button } from '../../../ui/controls.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import type { PhoneAction } from '../../../game/connection.ts';
import { ActionDialog, nameOf, usePlay } from '../play.tsx';
import { useRound, type InRound } from '../round-context.ts';
import { AnswerInput, type Draft } from './answer-input.tsx';
import { hasArea } from './area.tsx';
import { Photo } from './photo.tsx';
import { QuestionText } from './question-text.tsx';
import { cardsText, effectText, kindName, resultText, summaryOf } from './wording.ts';

const RECENT = 3;

/** Alle Fragen dieser Runde, die neueste oben */
export function History({ view }: { view: InRound }) {
  const { questions } = view.round;
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (questions.length === 0) return null;
  const newest = questions.map((question, i) => ({ question, number: i + 1 })).reverse();
  const opened = questions.find((q) => q.id === open);
  return (
    <section className="stack">
      <h2>Fragen</h2>
      <ol className="list">
        {(all ? newest : newest.slice(0, RECENT)).map(({ question, number }) => (
          <li key={question.id}>
            <button type="button" className="list__open" onClick={() => setOpen(question.id)}>
              <Entry question={question} number={number} />
            </button>
          </li>
        ))}
      </ol>
      {questions.length > RECENT && (
        <Button onClick={() => setAll(!all)}>
          {all ? 'Nur die letzten zeigen' : `Alle ${formatNumber(questions.length)} Fragen zeigen`}
        </Button>
      )}
      {opened && <QuestionDialog view={view} question={opened} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Entry({ question, number }: { question: Question; number: number }) {
  const { game } = usePlay();
  const { terrain, overview } = useRound();
  const now = useServerTime(game, 5_000);
  const excluded = overview.remaining?.excluded[question.id];
  return (
    <>
      <small>
        Frage {number}, {kindName(question.topic.kind)}, {formatAge(now - question.askedAt)}
      </small>
      <span className="list__name">
        {summaryOf(question, overview.facts[question.id], terrain)}
        {question.corrections.length > 0 && <span className="tag">geändert</span>}
        {question.endgame && <span className="tag">Endphase</span>}
        {question.outdated && <span className="tag">vor dem Umzug</span>}
      </span>
      {excluded !== undefined && <small>{effectText(excluded)}</small>}
    </>
  );
}

/** Alles zu einer Frage: wer, wann, was sie bringt und wer die Antwort geändert hat */
export function QuestionDialog({
  view,
  question,
  onClose,
}: {
  view: InRound;
  question: Question;
  onClose: () => void;
}) {
  const { game } = usePlay();
  const { terrain, overview, showQuestion } = useRound();
  const [correcting, setCorrecting] = useState(false);
  const now = useServerTime(game, 5_000);
  const { answer, topic, status, by, closedBy, corrections, outdated } = question;
  const facts = overview.facts[question.id];
  const number = view.round.questions.indexOf(question) + 1;
  const excluded = overview.remaining?.excluded[question.id];
  const cards = cardsText(question, view.role);
  const mayCorrect =
    status === 'answered' &&
    !outdated &&
    !(answer && 'none' in answer) &&
    (topic.kind !== 'photo' || view.role === 'hider');
  const result = (given: Answer | null) =>
    resultText({ ...question, answer: given }, facts, terrain);

  if (correcting) {
    return <CorrectDialog view={view} question={question} onClose={() => setCorrecting(false)} />;
  }
  return (
    <Dialog title={`Frage ${number}`} onClose={onClose}>
      <QuestionText topic={topic} facts={facts} role={view.role} />
      <dl className="facts">
        <dt>Gefragt</dt>
        <dd>
          {nameOf(view, by)}, {formatAge(now - question.askedAt)}
        </dd>
        <dt>Antwort</dt>
        <dd>
          <strong>{result(answer)}</strong>
          {closedBy && ` (${nameOf(view, closedBy)})`}
        </dd>
        {excluded !== undefined && (
          <>
            <dt>Wirkung</dt>
            <dd>{effectText(excluded)}</dd>
          </>
        )}
        {outdated && (
          <>
            <dt>Wirkung</dt>
            <dd>zählt seit dem Umzug nicht mehr</dd>
          </>
        )}
      </dl>
      {answer && 'photo' in answer && answer.photo && (
        <Photo id={answer.photo} alt="Foto als Antwort" />
      )}
      {cards && <p>{cards}</p>}
      {corrections.length > 0 && (
        <div>
          <h3>Geändert</h3>
          <ul>
            {corrections.map(({ by: who, at, before }, i) => (
              <li key={at}>
                {before === null
                  ? `${nameOf(view, who)} hat das Foto ersetzt`
                  : `${nameOf(view, who)} hat „${result(before)}“ in „${result(corrections[i + 1]?.before ?? answer)}“ geändert`}
                , {formatAge(now - at)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="actions">
        {hasArea(topic) && answer && 'choice' in answer && (
          <Button
            onClick={() => {
              showQuestion(question.id);
              onClose();
            }}
          >
            Auf der Karte zeigen
          </Button>
        )}
        {mayCorrect && <Button onClick={() => setCorrecting(true)}>Antwort ändern</Button>}
      </div>
    </Dialog>
  );
}

function CorrectDialog({
  view,
  question,
  onClose,
}: {
  view: InRound;
  question: Question;
  onClose: () => void;
}) {
  const { answer } = question;
  const [draft, setDraft] = useState<Draft | null>(() =>
    answer && ('choice' in answer || 'text' in answer) ? answer : null,
  );
  const { number } = view.round;
  return (
    <ActionDialog
      title="Antwort ändern"
      submit="Ändern"
      action={() =>
        ({ type: 'correct', round: number, question: question.id, answer: draft }) as PhoneAction
      }
      onClose={onClose}
    >
      <AnswerInput question={question} value={draft} onChange={setDraft} />
      <p className="muted">
        Alle sehen, wer was geändert hat. An den gezogenen Karten ändert sich nichts.
      </p>
    </ActionDialog>
  );
}
