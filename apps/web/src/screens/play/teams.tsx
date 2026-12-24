import { useState } from 'react';
import { LIMITS, type GameView, type Team } from '@app/spiel';
import { Button, Field, IconButton, TeamName } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { ActionButton, ActionDialog } from './play.tsx';

type Person = GameView['players'][number];

/** Alle Teams mit ihren Leuten. Hier wechselt man das Team, der Host verwaltet Personen. */
export function Teams({ view }: { view: GameView }) {
  const [renaming, setRenaming] = useState<Team | null>(null);
  const [managing, setManaging] = useState<Person | null>(null);
  const [adding, setAdding] = useState(false);
  const { me } = view;
  const hiding = view.role === 'lobby' ? null : view.round.hidingTeam;
  // Wer das Versteck kennt, bleibt bis zum Ende der Runde im Team.
  const mayMove = view.role !== 'hider';
  const waiting = view.players.filter((p) => p.team === null);

  return (
    <div className="stack">
      <ul className="stack">
        {view.teams.map((team) => (
          <li key={team.id} className="card team">
            <div className="team__head">
              <strong>
                <TeamName team={team} />
              </strong>
              {(me.host || me.team === team.id) && (
                <IconButton
                  icon="edit"
                  label={`${team.name} umbenennen`}
                  onClick={() => setRenaming(team)}
                />
              )}
              {mayMove && me.team !== team.id && <JoinButton view={view} team={team} />}
            </div>
            {(team.id === hiding || team.id === me.request) && (
              <p className="team__state">
                {team.id === hiding && <span className="tag">versteckt sich</span>}
                {team.id === me.request && <span className="tag">angefragt</span>}
              </p>
            )}
            <People
              view={view}
              people={view.players.filter((p) => p.team === team.id)}
              onManage={setManaging}
            />
          </li>
        ))}
        {waiting.length > 0 && (
          <li className="card team">
            <strong>Noch ohne Team</strong>
            <People view={view} people={waiting} onManage={setManaging} />
          </li>
        )}
      </ul>
      {mayMove ? (
        <div className="actions">
          <Button onClick={() => setAdding(true)}>Neues Team</Button>
        </div>
      ) : (
        <p className="muted">Das Team wechseln kannst du nach der Runde wieder.</p>
      )}

      {adding && (
        <NameDialog
          title="Neues Team"
          label="Name des Teams"
          submit="Anlegen"
          action={(name) => ({ type: 'newTeam', name })}
          onClose={() => setAdding(false)}
        />
      )}
      {renaming && (
        <NameDialog
          title="Team umbenennen"
          label="Name des Teams"
          submit="Umbenennen"
          initial={renaming.name}
          action={(name) => ({ type: 'renameTeam', team: renaming.id, name })}
          onClose={() => setRenaming(null)}
        />
      )}
      {managing && <PersonDialog person={managing} onClose={() => setManaging(null)} />}
    </div>
  );
}

function JoinButton({ view, team }: { view: GameView; team: Team }) {
  const { me } = view;
  if (me.request === team.id) {
    if (!me.team) return null;
    return (
      <ActionButton className="button--small" action={{ type: 'joinTeam', team: me.team }}>
        Zurückziehen
      </ActionButton>
    );
  }
  const asks = view.role !== 'lobby' && view.round.hidingTeam === team.id;
  return (
    <ActionButton className="button--small" action={{ type: 'joinTeam', team: team.id }}>
      {asks ? 'Anfragen' : 'Beitreten'}
    </ActionButton>
  );
}

function People({
  view,
  people,
  onManage,
}: {
  view: GameView;
  people: Person[];
  onManage: (person: Person) => void;
}) {
  return (
    <ul className="people">
      {people.map((person) => (
        <li key={person.id}>
          <span>
            {person.name}
            {person.id === view.me.id && <span className="muted"> (du)</span>}
          </span>
          {person.host && <span className="tag">Host</span>}
          {view.role === 'lobby' && !view.online.includes(person.id) && (
            <span className="tag">nicht verbunden</span>
          )}
          {view.me.host && person.id !== view.me.id && (
            <IconButton
              icon="more"
              label={`${person.name} verwalten`}
              onClick={() => onManage(person)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Fenster mit einem einzigen Namensfeld */
export function NameDialog({
  title,
  label,
  submit,
  initial = '',
  action,
  onClose,
}: {
  title: string;
  label: string;
  submit: string;
  initial?: string;
  action: (name: string) => Parameters<typeof ActionButton>[0]['action'];
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <ActionDialog title={title} submit={submit} action={() => action(name)} onClose={onClose}>
      <Field
        label={label}
        required
        autoFocus
        maxLength={LIMITS.name}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </ActionDialog>
  );
}

function PersonDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const [step, setStep] = useState<'choose' | 'host' | 'remove'>('choose');
  if (step === 'host') {
    return (
      <ActionDialog
        title={`${person.name} zum Host machen?`}
        submit="Zum Host machen"
        action={() => ({ type: 'makeHost', player: person.id })}
        onClose={onClose}
      >
        <p>Hosts starten Runden, ändern Einstellungen und entfernen Personen.</p>
      </ActionDialog>
    );
  }
  if (step === 'remove') {
    return (
      <ActionDialog
        title={`${person.name} entfernen?`}
        submit="Entfernen"
        danger
        action={() => ({ type: 'removePlayer', player: person.id })}
        onClose={onClose}
      >
        <p>Mit dem Spielcode kann {person.name} neu beitreten.</p>
      </ActionDialog>
    );
  }
  return (
    <Dialog title={person.name} onClose={onClose}>
      <div className="stack">
        {!person.host && <Button onClick={() => setStep('host')}>Zum Host machen</Button>}
        <Button variant="danger" onClick={() => setStep('remove')}>
          Aus dem Spiel entfernen
        </Button>
      </div>
    </Dialog>
  );
}
