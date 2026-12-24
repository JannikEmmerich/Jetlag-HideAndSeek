import { elapsed, gameTimeIn } from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatDuration } from '../../lib/format.ts';
import { Menu } from './menu.tsx';
import { ActionButton, nameOf, teamOf, usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';

/** Wer gerade was tut, die große Uhr und der Pausenknopf */
export function RoundHead({ view }: { view: InRound }) {
  const { round, paused } = view;
  const team = teamOf(view, round.hidingTeam)?.name ?? 'Das Team';
  const hider = view.role === 'hider';
  const text =
    round.phase === 'hiding'
      ? hider
        ? 'Ihr versteckt euch'
        : `${team} versteckt sich`
      : hider
        ? 'Ihr werdet gesucht'
        : `Ihr sucht ${team}`;
  return (
    <div className="round-head">
      <div>
        <p className="round-head__what">{text}</p>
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

function RoundClock({ view }: { view: InRound }) {
  const { game, snapshot } = usePlay();
  const now = useServerTime(game, 250);
  const time = gameTimeIn(view.clock, now);
  const { round } = view;
  const left = round.hidingEndsAt - time;
  const hiding = round.phase === 'hiding';
  // Im Funkloch erfährt das Handy nicht, dass die Suche begonnen hat.
  const unsure = hiding && left <= 0 && !snapshot.online;
  return (
    <p className="clock">
      <span role="timer" aria-label={hiding ? 'Restliche Versteckzeit' : 'Gezählte Zeit'}>
        {hiding ? formatDuration(left, Math.ceil) : formatDuration(elapsed(round.counted, time))}
      </span>
      <small>
        {unsure
          ? 'Die Versteckzeit ist um. Den genauen Stand gibt es mit Netz.'
          : `${hiding ? 'bis zur Suche' : 'gezählte Zeit'}, Runde ${round.number}`}
      </small>
    </p>
  );
}
