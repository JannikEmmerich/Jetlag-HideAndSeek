import type { SeekerView } from '@app/spiel';
import { Notice } from '../../ui/controls.tsx';
import { teamOf } from './play.tsx';
import { History } from './questions/history.tsx';
import { Trips } from './questions/trip.tsx';
import { Seekers } from './seekers.tsx';

/** Bedienfeld aller, die suchen */
export function SeekerPanel({ view }: { view: SeekerView }) {
  return (
    <>
      {view.round.stationMissing && (
        <Notice>
          {teamOf(view, view.round.hidingTeam)?.name} hat noch keine Haltestelle gewählt. Die Zeit
          zählt erst danach.
        </Notice>
      )}
      <Trips view={view} />
      <History view={view} />
      <Seekers view={view} />
    </>
  );
}
