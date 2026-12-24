import { ranking, totalOf, type Result } from '@app/spiel';
import { formatDuration } from '../lib/format.ts';
import { TeamName } from './controls.tsx';

/** Von jedem Team die längste Runde samt Zeitboni, das beste zuerst */
export function Ranking({ results }: { results: Omit<Result, 'station'>[] }) {
  return (
    <ol className="ranking">
      {ranking(results).map(({ place, best }) => (
        <li key={best.team.id}>
          <span>{place}.</span>
          <TeamName team={best.team} />
          <strong>{formatDuration(totalOf(best))}</strong>
        </li>
      ))}
    </ol>
  );
}
