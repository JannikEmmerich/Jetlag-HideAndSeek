import { gameTimeIn } from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatDuration } from '../../lib/format.ts';
import { usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';

/** Restzeit einer Frage oder eines Fluchs. In der Pause steht sie. */
export function Countdown({
  view,
  until,
  label,
}: {
  view: InRound;
  /** In Spielzeit */
  until: number;
  label: string;
}) {
  const { game } = usePlay();
  const now = useServerTime(game, 250);
  const left = until - gameTimeIn(view.clock, now);
  return (
    <span
      className={left <= 0 ? 'countdown countdown--over' : 'countdown'}
      role="timer"
      aria-label={label}
    >
      {left > 0 ? formatDuration(left, Math.ceil) : 'Zeit um'}
    </span>
  );
}
