import { useId, useState, type FormEvent } from 'react';
import { LIMITS, type Curse, type HiderView, type SeekerView } from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatAge } from '../../lib/format.ts';
import { Button, NumberField, Switch, TextField } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Countdown } from './countdown.tsx';
import { ActionButton, nameOf, usePlay } from './play.tsx';
import { Photo, PhotoInput } from './questions/photo.tsx';
import type { InRound } from './round-context.ts';

const SECTION = 'flueche';

function showCurses() {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(SECTION)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
}

/** Eine Zeile im Kopf der Suchenden, damit niemand einen Fluch übersieht oder vergisst */
export function CurseStrip({ view }: { view: SeekerView }) {
  const active = view.round.curses.filter((curse) => curse.doneBy === null);
  const newest = active.at(-1);
  if (!newest || view.round.claim) return null;
  return (
    <button type="button" className="curse-strip" onClick={showCurses}>
      <span className="curse-strip__text">
        <strong>{active.length === 1 ? 'Fluch' : `${active.length} Flüche`}:</strong> {newest.text}
      </span>
      {newest.endsAt !== null && (
        <Countdown view={view} until={newest.endsAt} label="Zeit für den neuesten Fluch" />
      )}
    </button>
  );
}

/** Flüche: Das versteckte Team schickt sie, die Suchenden haken sie ab. */
export function Curses({ view }: { view: InRound }) {
  const { snapshot } = usePlay();
  const { curses, phase } = view.round;
  const { unsentCurses } = snapshot;
  const active = curses.filter((curse) => curse.doneBy === null);
  const done = curses.filter((curse) => curse.doneBy !== null);
  const maySend = view.role === 'hider' && (phase === 'seeking' || phase === 'endgame');
  if (!maySend && curses.length === 0) return null;
  return (
    <section className="stack" id={SECTION}>
      <h2>Flüche</h2>
      {[...active].reverse().map((curse) => (
        <CurseCard key={curse.id} view={view} curse={curse} />
      ))}
      {unsentCurses.length > 0 && (
        <p role="status">
          Noch unterwegs: {unsentCurses.map((text) => `„${text}“`).join(', ')}.
          {!snapshot.online && ' Das geht raus, sobald du wieder Netz hast.'}
        </p>
      )}
      {maySend && <SendCurse view={view} />}
      {done.length > 0 && (
        <details>
          <summary>Abgehakt ({done.length})</summary>
          <div className="stack">
            {[...done].reverse().map((curse) => (
              <CurseCard key={curse.id} view={view} curse={curse} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function CurseCard({ view, curse }: { view: InRound; curse: Curse }) {
  const { game } = usePlay();
  const now = useServerTime(game, 5_000);
  const { id, text, photo, by, sentAt, endsAt, doneBy } = curse;
  const mark = (done: boolean) => ({
    type: 'markCurse' as const,
    round: view.round.number,
    curse: id,
    done,
  });
  return (
    <div className="card curse">
      <p className="curse__text">{text}</p>
      {photo && <Photo id={photo} alt="Foto zum Fluch" />}
      <div className="curse__foot">
        <small>
          {nameOf(view, by)}, {formatAge(now - sentAt)}
          {doneBy && `, abgehakt von ${nameOf(view, doneBy)}`}
        </small>
        {doneBy === null && endsAt !== null && (
          <Countdown view={view} until={endsAt} label="Zeit für den Fluch" />
        )}
        {doneBy !== null ? (
          <ActionButton className="button--small" action={mark(false)}>
            Gilt noch
          </ActionButton>
        ) : (
          view.role === 'seeker' && (
            <ActionButton className="button--small" action={mark(true)}>
              Abhaken
            </ActionButton>
          )
        )}
      </div>
    </div>
  );
}

function SendCurse({ view }: { view: HiderView }) {
  const [writing, setWriting] = useState(false);
  const { paused, round } = view;
  return (
    <>
      <div className="actions">
        <Button
          disabled={paused !== null || round.claim !== null}
          onClick={() => setWriting(true)}
        >
          Fluch schicken
        </Button>
      </div>
      {writing && <CurseDialog round={round.number} onClose={() => setWriting(false)} />}
    </>
  );
}

const USUAL_MINUTES = 10;

function CurseDialog({ round, onClose }: { round: number; onClose: () => void }) {
  const { game } = usePlay();
  const form = useId();
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState<number | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const send = (event: FormEvent) => {
    event.preventDefault();
    const action = { type: 'sendCurse' as const, round, text, minutes };
    // Kommt der Fluch nicht gleich an, steht das über dem Knopf.
    void game.do(photo ? { ...action, photo } : action);
    onClose();
  };
  return (
    <Dialog title="Fluch schicken" onClose={onClose}>
      <form id={form} className="stack" onSubmit={send}>
        <TextField
          label="Was müssen die Suchenden tun?"
          required
          maxLength={LIMITS.curseText}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Switch
          label="Mit Zeitlimit"
          hint="Eine Pause hält auch diese Uhr an."
          checked={minutes !== null}
          onChange={(on) => setMinutes(on ? USUAL_MINUTES : null)}
        />
        {minutes !== null && (
          <NumberField
            label="Zeit in Minuten"
            {...LIMITS.curseMinutes}
            value={minutes}
            onChange={setMinutes}
          />
        )}
      </form>
      <section className="stack">
        <h3>Foto dazu, wenn ihr mögt</h3>
        <PhotoInput value={photo} onChange={setPhoto} optional />
        {photo && <Button onClick={() => setPhoto(null)}>Ohne Foto</Button>}
      </section>
      <Button type="submit" form={form} variant="main">
        Abschicken
      </Button>
    </Dialog>
  );
}
