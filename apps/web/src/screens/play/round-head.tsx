import { elapsed, gameTimeIn } from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatDuration } from '../../lib/format.ts';
import { Menu } from './menu.tsx';
import { ActionButton, nameOf, teamOf, usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';

/** Wer gerade was tut, die große Uhr und der Pausenknopf */
export function RoundHead({ view }: { view: InRound }) {
  const { paused } = view;
  return (
    <div className="round-head">
      <div>
        <p className="round-head__what">{headlineOf(view)}</p>
        <RoundClock view={view} />
        {paused && <p role="status">Pause von {nameOf(view, paused.by)}. Alle Uhren stehen.</p>}
      </div>
      <div className="round-head__buttons">
        <ActionButton
          variant={paused ? 'main' : 'plain'}
          action={{ type: paused ? 'resume' : 'pause' }}
        >
          {paused ? 'Weiter' : 'Pause'}
        </ActionButton>
        <Menu view={view} />
      </div>
    </div>
  );
}

function headlineOf(view: InRound): string {
  const { phase, hidingTeam } = view.round;
  const hider = view.role === 'hider';
  const team = teamOf(view, hidingTeam)?.name ?? 'Das Team';
  switch (phase) {
    case 'hiding':
      return hider ? 'Ihr versteckt euch' : `${team} versteckt sich`;
    case 'seeking':
      return hider ? 'Ihr werdet gesucht' : `Ihr sucht ${team}`;
    case 'moving':
      return hider ? 'Ihr zieht um' : `${team} zieht um`;
    case 'endgame':
      return hider ? 'Endphase, ihr werdet gesucht' : `Endphase, ihr sucht ${team}`;
  }
}

/** Solange das versteckte Team unterwegs ist, zählt die Uhr rückwärts. */
const COUNTDOWNS = {
  hiding: { label: 'Restliche Versteckzeit', text: 'bis zur Suche', over: 'Die Versteckzeit ist um.' },
  moving: { label: 'Restliche Umzugszeit', text: 'bis es weitergeht', over: 'Die Umzugszeit ist um.' },
};

function RoundClock({ view }: { view: InRound }) {
  const { game, snapshot } = usePlay();
  const now = useServerTime(game, 250);
  const time = gameTimeIn(view.clock, now);
  const { phase, hidingEndsAt, counted, number } = view.round;
  const countdown = phase === 'hiding' || phase === 'moving' ? COUNTDOWNS[phase] : null;
  const left = hidingEndsAt - time;
  // Im Funkloch erfährt das Handy nicht, dass die Suche begonnen hat.
  const unsure = countdown && left <= 0 && !snapshot.online;
  return (
    <p className="clock">
      <span role="timer" aria-label={countdown?.label ?? 'Gezählte Zeit'}>
        {countdown ? formatDuration(left, Math.ceil) : formatDuration(elapsed(counted, time))}
      </span>
      <small>
        {unsure
          ? `${countdown.over} Den genauen Stand gibt es mit Netz.`
          : `${countdown?.text ?? 'gezählte Zeit'}, Runde ${number}`}
      </small>
    </p>
  );
}
