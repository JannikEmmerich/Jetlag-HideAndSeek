import { useState, type ReactNode } from 'react';
import { openQuestion, type HiderView, type Question, type SeekerView } from '@app/spiel';
import { count, formatDistance, formatNumber } from '../../../lib/format.ts';
import { readJson, windowStorage, writeJson } from '../../../lib/storage.ts';
import { Button, Notice } from '../../../ui/controls.tsx';
import { Countdown } from '../countdown.tsx';
import { ActionDialog, nameOf, usePlay } from '../play.tsx';
import { useRound, type InRound } from '../round-context.ts';
import { AnswerDialog } from './answer-dialog.tsx';
import { hasArea } from './area.tsx';
import { AskDialog } from './ask-dialog.tsx';
import { QuestionDialog } from './history.tsx';
import { QuestionText } from './question-text.tsx';
import { RemainingDialog } from './remaining.tsx';
import { cardsText, effectText, kindName, resultText, summaryOf, titleOf } from './wording.ts';

/** Bleibt beim Scrollen stehen: fragen, antworten und was gerade offen ist */
export function QuestionBar({ view }: { view: InRound }) {
  const { phase, claim } = view.round;
  if (phase !== 'seeking' && phase !== 'endgame') return null;
  // Erst muss klar sein, ob die Runde überhaupt weitergeht.
  if (claim) return null;
  return (
    <div className="question-bar">
      {view.role === 'seeker' ? <SeekerBar view={view} /> : <HiderBar view={view} />}
    </div>
  );
}

function SeekerBar({ view }: { view: SeekerView }) {
  const { terrain, overview } = useRound();
  const [dialog, setDialog] = useState<'ask' | 'stations' | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const { questions, stationMissing } = view.round;
  const last = questions.at(-1);
  const open = openQuestion(view.round);
  const shown = questions.find((q) => q.id === opened);
  const { remaining } = overview;
  const left = remaining?.stations.length;
  return (
    <>
      <div className="question-bar__row">
        <button type="button" className="link-button" onClick={() => setDialog('stations')}>
          <strong>{left === undefined ? '…' : formatNumber(left)}</strong> von{' '}
          {formatNumber(terrain.stations.size)} möglich
        </button>
        {!open && (
          <Button
            variant="main"
            disabled={view.paused !== null || stationMissing}
            onClick={() => setDialog('ask')}
          >
            Frage stellen
          </Button>
        )}
      </div>
      {open && (
        <button type="button" className="question-card" onClick={() => setOpened(open.id)}>
          <span>
            <small>
              {nameOf(view, open.by)} hat gefragt ({kindName(open.topic.kind)})
            </small>
            <strong>{titleOf(open.topic, terrain)}</strong>
          </span>
          <Countdown view={view} until={open.answerBy} label="Zeit für die Antwort" />
          <Replaced view={view} question={open} />
          {open.late && <small>Die gezählte Zeit steht, bis die Antwort da ist.</small>}
        </button>
      )}
      {!open && (left === 0 || remaining?.contradiction) ? (
        <Contradiction view={view} onOpen={setOpened} />
      ) : (
        last &&
        !last.outdated &&
        !open && (
          <UntilDone view={view} question={last}>
            <button type="button" className="question-card__open" onClick={() => setOpened(last.id)}>
              <small>
                Frage {questions.length}, {kindName(last.topic.kind)}
              </small>
              <strong>{summaryOf(last, overview.facts[last.id], terrain)}</strong>
              <Effect view={view} question={last} />
            </button>
          </UntilDone>
        )
      )}
      {dialog === 'ask' && <AskDialog view={view} onClose={() => setDialog(null)} />}
      {dialog === 'stations' && <RemainingDialog view={view} onClose={() => setDialog(null)} />}
      {shown && <QuestionDialog view={view} question={shown} onClose={() => setOpened(null)} />}
    </>
  );
}

/** Noch mehr Verdächtige auf einmal helfen niemandem weiter. */
const MAX_SUSPECTS = 3;

/**
 * Keine Haltestelle übrig? Oder passen die Antworten aus der Endphase an keinem Ort alle
 * zugleich? Dann stimmt etwas nicht, und die App sagt, wo es klemmen kann.
 */
function Contradiction({ view, onOpen }: { view: SeekerView; onOpen: (id: string) => void }) {
  const { overview, terrain } = useRound();
  const { questions } = view.round;
  const { suspects = [], byHand = 0, contradiction = false } = overview.remaining ?? {};
  const shown = suspects.slice(0, MAX_SUSPECTS).flatMap(({ question, stations }) => {
    const index = questions.findIndex((q) => q.id === question);
    return index < 0 ? [] : [{ ...questions[index], number: index + 1, stations }];
  });
  const [best] = shown;
  const advice = () => {
    // Welche von zweien falsch ist, die nicht zusammenpassen, kann die App nicht wissen.
    if (shown.length > 1) return 'Vielleicht ist eine dieser Fragen falsch beantwortet:';
    if (best) {
      return `Vielleicht ist Frage ${best.number} (${titleOf(best.topic, terrain)}) falsch beantwortet. Ohne sie ${best.stations === 1 ? 'wäre' : 'wären'} ${count(best.stations, 'Haltestelle', 'Haltestellen')} möglich.`;
    }
    if (byHand > 0 && !contradiction) {
      return `Möglich ${byHand === 1 ? 'wäre' : 'wären'} noch ${count(byHand, 'Haltestelle', 'Haltestellen')}, aber die habt ihr von Hand ausgeschlossen.`;
    }
    return 'Mehrere Antworten passen nicht zusammen. Geht sie noch einmal durch.';
  };
  return (
    <Notice kind="warning">
      {contradiction ? (
        <>
          <strong>Die Antworten aus der Endphase widersprechen sich.</strong>
          Es gibt keinen Ort, an dem alle stimmen. Bis das geklärt ist, zählt jede für sich.{' '}
        </>
      ) : (
        <strong>Keine Haltestelle passt mehr.</strong>
      )}
      {advice()}
      {shown.length > 0 && (
        <div className="actions">
          {shown.map(({ id, number }) => (
            <Button key={id} className="button--small" onClick={() => onOpen(id)}>
              Frage {number} ansehen
            </Button>
          ))}
        </div>
      )}
    </Notice>
  );
}

/** Was die letzte Frage gebracht hat und wie es weitergeht */
function Effect({ view, question }: { view: SeekerView; question: Question }) {
  const { overview } = useRound();
  const { id, status, topic, by } = question;
  const excluded = overview.remaining?.excluded[id];
  const trip = view.round.trips.find((t) => t.player === by && t.onlyM !== null);
  const text = () => {
    if (status === 'refused') return 'Ihr könnt gleich die nächste Frage stellen.';
    if (status === 'swapped') {
      return trip
        ? `${nameOf(view, by)} kann ${formatDistance(trip.onlyM!)} vom Startpunkt entfernt wieder fragen.`
        : 'Denkt euch etwas anderes aus.';
    }
    if (topic.kind === 'photo' || topic.kind === 'free') {
      return 'Was das ausschließt, entscheidet ihr. Tippe dafür auf „möglich“.';
    }
    return excluded !== undefined && effectText(excluded);
  };
  return <small>{text()}</small>;
}

function HiderBar({ view }: { view: HiderView }) {
  const { snapshot } = usePlay();
  const { terrain, overview, showQuestion } = useRound();
  const [dialog, setDialog] = useState<'answer' | 'refuse' | 'swap' | null>(null);
  const { questions, number } = view.round;
  const question = questions.at(-1);
  if (!question || question.outdated) return null;
  const close = () => setDialog(null);
  const facts = overview.facts[question.id];
  const { unsentAnswer } = snapshot;

  if (question.status !== 'open') {
    const cards = cardsText(question, 'hider');
    return (
      cards && (
        <UntilDone view={view} question={question}>
          <span>
            <small>Eure Antwort: {resultText(question, facts, terrain)}</small>
            <strong>{cards}</strong>
          </span>
        </UntilDone>
      )
    );
  }

  const { refuse, swap } = view.settings;
  const action = { round: number, question: question.id };
  return (
    <>
      <div className="question-card question-card--open">
        <small>
          {nameOf(view, question.by)} fragt ({kindName(question.topic.kind)})
        </small>
        <Countdown view={view} until={question.answerBy} label="Zeit für die Antwort" />
        <QuestionText topic={question.topic} facts={facts} role="hider" />
        <Replaced view={view} question={question} />
        {question.late && (
          <p>
            Die Zeit ist um. Karten gibt es nicht mehr, und eure gezählte Zeit steht, bis ihr
            antwortet.
          </p>
        )}
        {unsentAnswer?.question === question.id ? (
          <p role="status">
            Eure Antwort „
            {resultText({ ...question, status: 'answered', answer: unsentAnswer.answer }, facts, terrain)}
            “ {snapshot.online ? 'ist unterwegs.' : 'wird verschickt, sobald du wieder Netz hast.'}
          </p>
        ) : (
          <div className="actions">
            <Button variant="main" onClick={() => setDialog('answer')}>
              Antworten
            </Button>
            {hasArea(question.topic) && (
              <Button onClick={() => showQuestion(question.id)}>Auf der Karte</Button>
            )}
            {refuse && <Button onClick={() => setDialog('refuse')}>Ablehnen</Button>}
            {swap && <Button onClick={() => setDialog('swap')}>Austauschen</Button>}
          </div>
        )}
      </div>
      {dialog === 'answer' && <AnswerDialog view={view} question={question} onClose={close} />}
      {dialog === 'refuse' && (
        <ActionDialog
          title="Frage ablehnen?"
          submit="Ablehnen"
          action={() => ({ type: 'refuse', ...action })}
          onClose={close}
        >
          <p>
            Das geht nur mit der passenden Karte. Die Suchenden bekommen keine Antwort, und ihr
            zieht keine Karten.
          </p>
        </ActionDialog>
      )}
      {dialog === 'swap' && (
        <ActionDialog
          title="Frage austauschen?"
          submit="Austauschen"
          action={() => ({ type: 'swap', ...action })}
          onClose={close}
        >
          <p>Das geht nur mit der passenden Karte. {swapText(question)}</p>
        </ActionDialog>
      )}
    </>
  );
}

function swapText({ topic }: Question): string {
  switch (topic.kind) {
    case 'photo':
    case 'free':
      return 'Die Suchenden müssen sich danach etwas anderes ausdenken.';
    case 'thermometer':
      return 'Die App lost eine andere Strecke aus. Gefragt wird erst, wenn die Suchenden sie gefahren sind.';
    default:
      return 'Die App lost eine andere Frage derselben Art aus, gefragt von derselben Stelle. Die Antwortzeit beginnt von vorn.';
  }
}

/** Eine frisch ausgeloste Frage hat niemand gestellt. Das soll keine Seite verwirren. */
function Replaced({ view, question }: { view: InRound; question: Question }) {
  const { terrain } = useRound();
  const { questions } = view.round;
  const before = questions[questions.indexOf(question) - 1];
  if (before?.status !== 'swapped' || !hasReplacement(before)) return null;
  return <small>Ausgelost anstelle von „{titleOf(before.topic, terrain)}“</small>;
}

/** Bei den übrigen Arten müssen die Suchenden selbst noch einmal fragen. */
function hasReplacement({ topic: { kind } }: Question): boolean {
  return kind !== 'photo' && kind !== 'free' && kind !== 'thermometer';
}

/** Zeigt den Ausgang der letzten Frage, bis ihn jemand auf diesem Handy abhakt. */
function UntilDone({
  view,
  question,
  children,
}: {
  view: InRound;
  question: Question;
  children: ReactNode;
}) {
  const { accessKey } = usePlay();
  const key = `erledigt-${accessKey.slice(0, 12)}`;
  const id = `${view.round.number}/${question.id}`;
  const [done, setDone] = useState(() => readJson<string | null>(windowStorage, key, null));
  if (done === id) return null;
  return (
    <div className="question-card">
      {children}
      <Button
        className="button--small"
        onClick={() => {
          setDone(id);
          writeJson(windowStorage, key, id);
        }}
      >
        Erledigt
      </Button>
    </div>
  );
}
