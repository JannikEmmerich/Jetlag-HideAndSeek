import { useState } from 'react';
import type { HiderView, RoundView } from '@app/spiel';
import { Button, Notice } from '../../ui/controls.tsx';
import { StartEndgame } from './endgame.tsx';
import { ActionButton, ActionDialog, nameOf, teamOf, usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';

/** Was gerade eine Entscheidung braucht. Es steht über den Fragen und bleibt beim Scrollen da. */
export function Situation({ view }: { view: InRound }) {
  const { snapshot } = usePlay();
  const { claim } = view.round;
  const card = claim ? (
    claim.side === view.role ? (
      <OwnClaim view={view} by={claim.by} />
    ) : (
      <OtherClaim view={view} claim={claim} />
    )
  ) : snapshot.unsentClaim && !snapshot.online ? (
    <Notice>
      „Gefunden“ geht raus, sobald du wieder Netz hast. Es zählt der Moment, in dem du getippt hast.
    </Notice>
  ) : (
    view.role === 'hider' && view.round.approach?.ready && <SeekersAreHere view={view} />
  );
  return (
    card && (
      <div className="situation" role="status">
        {card}
      </div>
    )
  );
}

function OtherClaim({ view, claim }: { view: InRound; claim: NonNullable<RoundView['claim']> }) {
  const action = { type: 'answerClaim' as const, round: view.round.number };
  return (
    <Notice kind="warning">
      <strong>{nameOf(view, claim.by)} meldet „Gefunden“. Stimmt das?</strong>
      Bis ihr antwortet, steht die gezählte Zeit.
      <div className="actions">
        <ActionButton action={{ ...action, accept: false }}>Stimmt nicht</ActionButton>
        <ActionButton variant="main" action={{ ...action, accept: true }}>
          Stimmt
        </ActionButton>
      </div>
    </Notice>
  );
}

/** Die eigene Seite hat „Gefunden“ gemeldet und wartet. */
function OwnClaim({ view, by }: { view: InRound; by: string }) {
  const [helping, setHelping] = useState(false);
  const { number, hidingTeam } = view.round;
  const team = teamOf(view, hidingTeam)?.name;
  return (
    <Notice>
      <strong>{by === view.me.id ? 'Du hast' : `${nameOf(view, by)} hat`} „Gefunden“ gemeldet</strong>
      {view.role === 'hider' ? 'Jetzt müssen die Suchenden' : `Jetzt muss ${team}`} zustimmen. Bis
      dahin steht die gezählte Zeit.
      <div className="actions">
        <ActionButton
          className="button--small"
          action={{ type: 'answerClaim', round: number, accept: false }}
        >
          Zurücknehmen
        </ActionButton>
        {view.me.host && (
          <Button className="button--small" onClick={() => setHelping(true)}>
            Für sie zustimmen
          </Button>
        )}
      </div>
      {helping && (
        <ActionDialog
          title="Für sie zustimmen?"
          submit="Runde beenden"
          action={() => ({ type: 'answerClaim', round: number, accept: true })}
          onClose={() => setHelping(false)}
        >
          <p>
            Das ist für den Fall, dass auf der anderen Seite kein Handy mehr geht. Die Runde ist
            damit vorbei.
          </p>
        </ActionDialog>
      )}
    </Notice>
  );
}

function SeekersAreHere({ view }: { view: HiderView }) {
  return (
    <div className="notice notice--row">
      <span>
        <strong>Die Suchenden sind da</strong>
        <small>zu Fuß in eurer Zone</small>
      </span>
      <StartEndgame view={view} small />
    </div>
  );
}
