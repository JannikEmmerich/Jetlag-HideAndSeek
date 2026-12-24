import { useState } from 'react';
import { SETTLED_MS, type Approach, type HiderView, type SeekerView } from '@app/spiel';
import { count } from '../../lib/format.ts';
import { Button, Notice } from '../../ui/controls.tsx';
import { ActionButton, ActionDialog, teamOf, usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';

/** Die letzten Schritte einer Runde: Die Endphase beginnt, jemand wird gefunden. */

export function HiderEndgame({ view }: { view: HiderView }) {
  const { phase, approach, claim } = view.round;
  if (phase === 'endgame') {
    return (
      <section className="stack">
        <h2>Bleibt jetzt, wo ihr seid</h2>
        <p>
          Bis sie euch finden, steht ihr an einem Ort, den alle ohne Weiteres erreichen können. Eure
          Antworten gelten ab jetzt für genau diesen Ort.
        </p>
        <div className="actions">
          <CancelEndgame view={view} />
          <FoundButton view={view} main />
        </div>
      </section>
    );
  }
  return (
    <section className="stack">
      <h2>Endphase</h2>
      <p>{approachText(approach)}</p>
      <div className="actions">
        <FoundButton view={view} />
        {/* Sind alle da, steht der Knopf schon oben im Hinweis. */}
        {(!approach?.ready || claim) && <StartEndgame view={view} />}
      </div>
    </section>
  );
}

/** Erst danach ist klar, dass niemand nur durchfährt. */
const SETTLED = `${SETTLED_MS / 1000} Sekunden`;
const NOBODY_KNOWN = 'Von den Suchenden kommt gerade kein Standort an.';

function approachText(approach: Approach | null): string {
  if (approach?.ready) return 'Alle mit aktuellem Standort sind zu Fuß in eurer Zone unterwegs.';
  const promise = `Die App meldet sich, sobald alle seit ${SETTLED} zu Fuß in eurer Zone sind.`;
  if (!approach?.count) return promise;
  if (approach.count.total === 0) return `${NOBODY_KNOWN} Startet die Endphase, sobald ihr sie seht.`;
  return `${whoIsThere(approach.count)} ${promise}`;
}

/** Zum Beispiel „2 von 3 Suchenden sind in eurer Zone.“ */
function whoIsThere({ inside, total, unknown }: NonNullable<Approach['count']>): string {
  const missing =
    unknown > 0 ? ` Von ${count(unknown, 'Person', 'Personen')} kommt gerade kein Standort an.` : '';
  return `${inside} von ${total + unknown} Suchenden ${inside === 1 ? 'ist' : 'sind'} in eurer Zone.${missing}`;
}

export function StartEndgame({ view, small = false }: { view: HiderView; small?: boolean }) {
  const [asking, setAsking] = useState(false);
  const { number, approach, claim } = view.round;
  return (
    <>
      <Button
        className={small ? 'button--small' : undefined}
        variant={approach?.ready ? 'main' : 'plain'}
        disabled={claim !== null}
        onClick={() => setAsking(true)}
      >
        Endphase starten
      </Button>
      {asking && (
        <ActionDialog
          title="Endphase starten?"
          submit="Endphase starten"
          action={() => ({ type: 'startEndgame', round: number })}
          onClose={() => setAsking(false)}
        >
          <p>
            Ab dann bleibt ihr an einem öffentlich zugänglichen Ort stehen, bis sie euch finden.
            {view.settings.move && ' Umziehen könnt ihr nicht mehr.'}
          </p>
          <p>Die Suchenden erfahren, dass die Endphase läuft.</p>
          {!approach?.ready && <TooEarly there={approach?.count ?? null} />}
        </ActionDialog>
      )}
    </>
  );
}

/** Warum sich die App noch nicht gemeldet hat. Starten dürfen sie trotzdem. */
function TooEarly({ there }: { there: Approach['count'] }) {
  if (there && there.total > 0 && there.inside === there.total) {
    return (
      <Notice>
        {whoIsThere(there)} Ob sie zu Fuß sind oder nur durchfahren, weiß die App erst nach{' '}
        {SETTLED}. Seht ihr sie schon, müsst ihr nicht darauf warten.
      </Notice>
    );
  }
  const known = there
    ? there.total > 0
      ? whoIsThere(there)
      : NOBODY_KNOWN
    : `Soweit die App weiß, sind noch nicht alle seit ${SETTLED} zu Fuß in eurer Zone.`;
  return <Notice kind="warning">{known} Startet nur, wenn ihr sie schon seht.</Notice>;
}

function CancelEndgame({ view }: { view: HiderView }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button onClick={() => setAsking(true)}>Doch keine Endphase</Button>
      {asking && (
        <ActionDialog
          title="Doch keine Endphase?"
          submit="Zurück zur Suche"
          action={() => ({ type: 'cancelEndgame', round: view.round.number })}
          onClose={() => setAsking(false)}
        >
          <p>
            Ihr dürft euch dann wieder in der ganzen Zone bewegen. Die Suchenden erfahren davon, und
            eure letzten Antworten zählen wie alle davor.
          </p>
        </ActionDialog>
      )}
    </>
  );
}

export function SeekerEndgame({ view }: { view: SeekerView }) {
  return (
    <section className="stack">
      <h2>Ihr seid ganz nah</h2>
      <p>
        {teamOf(view, view.round.hidingTeam)?.name} bleibt jetzt an einem Ort stehen, den alle
        erreichen können. Sobald ihr davorsteht, tippt auf „Gefunden“.
      </p>
      <div className="actions">
        <FoundButton view={view} main />
      </div>
    </section>
  );
}

/** Auch ohne Endphase kann die Suche plötzlich vorbei sein. */
export function SeekerFound({ view }: { view: SeekerView }) {
  const team = teamOf(view, view.round.hidingTeam)?.name;
  return (
    <section className="stack">
      <h2>{team} entdeckt?</h2>
      <p>Mit „Gefunden“ steht die Zeit sofort. {team} muss noch zustimmen.</p>
      <div className="actions">
        <FoundButton view={view} />
      </div>
    </section>
  );
}

/** Ohne Rückfrage, denn hier zählt der Moment. Zurücknehmen lässt es sich hinterher. */
function FoundButton({ view, main = false }: { view: InRound; main?: boolean }) {
  const { snapshot } = usePlay();
  const { number, claim } = view.round;
  return (
    <ActionButton
      variant={main ? 'main' : 'plain'}
      disabled={claim !== null || snapshot.unsentClaim}
      action={{ type: 'claimFound', round: number }}
    >
      Gefunden
    </ActionButton>
  );
}
