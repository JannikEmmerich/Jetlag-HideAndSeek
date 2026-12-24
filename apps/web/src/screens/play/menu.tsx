import { useState } from 'react';
import type { GameView } from '@app/spiel';
import { forgetAccess } from '../../game/access.ts';
import { personalLink } from '../../game/links.ts';
import { navigate } from '../../lib/router.tsx';
import { IconButton } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { LinkCard } from '../../ui/link-card.tsx';
import { Invite } from './invite.tsx';
import { ActionDialog, usePlay } from './play.tsx';
import { Notifications } from './prepare.tsx';
import { EndGameDialog } from './results.tsx';
import { Settings } from './settings.tsx';
import { NameDialog, Teams } from './teams.tsx';

const ENTRIES = {
  invite: 'Mitspielende einladen',
  teams: 'Teams',
  settings: 'Einstellungen',
  push: 'Benachrichtigungen',
  name: 'Meinen Namen ändern',
  device: 'Auf anderem Gerät weiterspielen',
  abort: 'Runde abbrechen',
  end: 'Spiel beenden',
  leave: 'Spiel verlassen',
  home: 'Zur Startseite',
};

type Entry = keyof typeof ENTRIES;

/** Alles, was man selten braucht. In der Lobby steht ein Teil davon schon auf der Seite. */
export function Menu({ view }: { view: GameView }) {
  const { info, accessKey } = usePlay();
  const [open, setOpen] = useState<Entry | 'menu' | null>(null);
  const close = () => setOpen(null);
  const inRound = view.role !== 'lobby';
  const entries: Entry[] = [
    ...(inRound ? (['invite', 'teams', 'settings', 'push'] as const) : []),
    'name',
    'device',
    ...(inRound && view.me.host ? (['abort'] as const) : []),
    ...(!inRound && view.me.host && view.endedAt === null ? (['end'] as const) : []),
    'leave',
    'home',
  ];
  const choose = (entry: Entry) => (entry === 'home' ? navigate('/') : setOpen(entry));

  return (
    <>
      <IconButton icon="menu" label="Menü" onClick={() => setOpen('menu')} />
      {open === 'menu' && (
        <Dialog title="Menü" onClose={close}>
          <ul className="list">
            {entries.map((entry) => (
              <li key={entry}>
                <button type="button" className="list__open" onClick={() => choose(entry)}>
                  {ENTRIES[entry]}
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {open === 'invite' && (
        <Dialog title={ENTRIES.invite} onClose={close}>
          <Invite code={view.code} />
        </Dialog>
      )}
      {open === 'teams' && (
        <Dialog title={ENTRIES.teams} onClose={close}>
          <Teams view={view} />
        </Dialog>
      )}
      {open === 'settings' && (
        <Dialog title={ENTRIES.settings} onClose={close}>
          <Settings view={view} />
          <p className="muted">Ändern lassen sie sich zwischen den Runden.</p>
        </Dialog>
      )}
      {open === 'push' && (
        <Dialog title={ENTRIES.push} onClose={close}>
          <Notifications />
        </Dialog>
      )}
      {open === 'name' && (
        <NameDialog
          title={ENTRIES.name}
          label="Dein Name"
          submit="Ändern"
          initial={view.me.name}
          action={(name) => ({ type: 'rename', name })}
          onClose={close}
        />
      )}
      {open === 'device' && (
        <Dialog title={ENTRIES.device} onClose={close}>
          <p>
            Scanne den Code mit dem anderen Gerät. Du bist dort dann ebenfalls {view.me.name}.
            Zeig ihn niemandem: Wer ihn hat, spielt als du und sieht, was du siehst.
          </p>
          <LinkCard
            title={`Zugang von ${view.me.name}`}
            url={personalLink(info, accessKey)}
            button="Link an mich schicken"
          />
        </Dialog>
      )}
      {open === 'abort' && (
        <ActionDialog
          title="Runde abbrechen?"
          submit="Runde abbrechen"
          danger
          action={() => ({ type: 'abortRound' })}
          onClose={close}
        >
          <p>Alle kommen zurück in die Lobby. Die Zeit dieser Runde zählt nicht.</p>
        </ActionDialog>
      )}
      {open === 'end' && <EndGameDialog onClose={close} />}
      {open === 'leave' && (
        <ActionDialog
          title="Spiel verlassen?"
          submit="Verlassen"
          danger
          action={() => ({ type: 'leave' })}
          onClose={close}
          onDone={() => {
            forgetAccess(accessKey);
            navigate('/', { replace: true });
          }}
        >
          <p>Mit dem Spielcode kannst du später neu beitreten.</p>
        </ActionDialog>
      )}
    </>
  );
}
