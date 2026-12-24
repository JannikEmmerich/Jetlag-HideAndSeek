import { useState } from 'react';
import type { Approach, HiderView, SeekerView } from '@app/spiel';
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

function approachText(approach: Approach | null): string {
  if (approach?.ready) return 'Alle mit aktuellem Standort sind zu Fuß in eurer Zone unterwegs.';
  const promise = 'Sobald alle zu Fuß in eurer Zone unterwegs sind, meldet sich die App.';
  if (!approach?.count) return promise;
  const { inside, total, unknown } = approach.count;
  if (total === 0) {
    return 'Von den Suchenden kommt gerade kein Standort an. Startet die Endphase, sobald ihr sie seht.';
  }
  const missing =
    unknown > 0 ? ` Von ${count(unknown, 'Person', 'Personen')} kommt gerade kein Standort an.` : '';
  return `${inside} von ${total + unknown} Suchenden ${inside === 1 ? 'ist' : 'sind'} in eurer Zone.${missing} ${promise}`;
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
          {!approach?.ready && (
            <Notice kind="warning">
              Nach allem, was die App weiß, sind noch nicht alle zu Fuß in eurer Zone. Startet nur,
              wenn ihr es besser wisst.
            </Notice>
          )}
        </ActionDialog>
      )}
    </>
  );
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
