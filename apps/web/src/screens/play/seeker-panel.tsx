import type { LonLat, SeekerView } from '@app/spiel';
import { Notice } from '../../ui/controls.tsx';
import { teamOf } from './play.tsx';
import { Seekers } from './seekers.tsx';

/** Bedienfeld aller, die suchen */
export function SeekerPanel({
  view,
  onFlyTo,
}: {
  view: SeekerView;
  onFlyTo: (position: LonLat) => void;
}) {
  return (
    <>
      {view.round.stationMissing && (
        <Notice>
          {teamOf(view, view.round.hidingTeam)?.name} hat noch keine Haltestelle gewählt. Die Zeit
          zählt erst danach.
        </Notice>
      )}
      <Seekers view={view} onFlyTo={onFlyTo} />
    </>
  );
}
