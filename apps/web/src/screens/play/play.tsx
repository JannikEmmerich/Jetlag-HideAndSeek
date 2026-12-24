import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';
import type { AppInfo, GameView } from '@app/spiel';
import type { GameConnection, GameSnapshot, PhoneAction } from '../../game/connection.ts';
import type { OwnPosition } from '../../game/own-position.ts';
import type { RemoteBoard } from '../../game/remote-board.ts';
import { Button, Notice, type ButtonProps } from '../../ui/controls.tsx';
import { Dialog } from '../../ui/dialog.tsx';

/** Was alle Ansichten eines laufenden Spiels brauchen */
export interface Play {
  info: AppInfo;
  /** Persönlicher Schlüssel */
  accessKey: string;
  game: GameConnection;
  snapshot: GameSnapshot;
  own: OwnPosition;
  /** Das Gebiet und alles, was sich daraus ausrechnen lässt */
  board: RemoteBoard;
}

export const PlayContext = createContext<Play | null>(null);

export function usePlay(): Play {
  const play = useContext(PlayContext);
  if (!play) throw new Error('usePlay braucht ein laufendes Spiel');
  return play;
}

export function teamOf(view: GameView, id: string | null) {
  return view.teams.find((team) => team.id === id);
}

export function nameOf(view: GameView, player: string): string {
  return view.players.find((p) => p.id === player)?.name ?? 'Jemand';
}

/** Knopf, der genau eine Aktion auslöst. Er wartet sichtbar, bis der Server antwortet. */
export function ActionButton({ action, ...props }: Omit<ButtonProps, 'onClick' | 'busy'> & { action: PhoneAction }) {
  const { game } = usePlay();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    await game.do(action);
    setBusy(false);
  };
  return <Button {...props} busy={busy} onClick={() => void run()} />;
}

/** Fenster mit Eingaben oder Rückfrage, das am Ende eine Aktion auslöst */
export function ActionDialog({
  title,
  action,
  submit,
  danger = false,
  onClose,
  onDone,
  children,
}: {
  title: string;
  action: () => PhoneAction;
  /** Beschriftung des Knopfs */
  submit: string;
  danger?: boolean;
  onClose: () => void;
  onDone?: () => void;
  children?: ReactNode;
}) {
  const { game, snapshot } = usePlay();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const run = async (event: FormEvent) => {
    event.preventDefault();
    setState('busy');
    if (await game.do(action())) {
      onClose();
      onDone?.();
    } else {
      setState('failed');
    }
  };
  const close = () => {
    game.dismissProblem();
    onClose();
  };
  return (
    <Dialog title={title} onClose={close}>
      <form className="stack" onSubmit={(event) => void run(event)}>
        {children}
        {state === 'failed' && snapshot.problem && <Notice kind="error">{snapshot.problem}</Notice>}
        <div className="actions">
          <Button onClick={close}>Abbrechen</Button>
          <Button type="submit" variant={danger ? 'danger' : 'main'} busy={state === 'busy'}>
            {submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
