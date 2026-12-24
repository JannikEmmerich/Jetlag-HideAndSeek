import type { SeekerView } from '@app/spiel';
import { Button, Notice } from '../../ui/controls.tsx';
import { Curses } from './curses.tsx';
import { SeekerEndgame, SeekerFound } from './endgame.tsx';
import { teamOf } from './play.tsx';
import { History } from './questions/history.tsx';
import { Trips } from './questions/trip.tsx';
import { useRound } from './round-context.ts';
import { Seekers } from './seekers.tsx';

/** Bedienfeld aller, die suchen */
export function SeekerPanel({ view }: { view: SeekerView }) {
  const { phase, stationMissing } = view.round;
  return (
    <>
      {phase === 'moving' && <StandStill view={view} />}
      {phase === 'endgame' && <SeekerEndgame view={view} />}
      {stationMissing && (
        <Notice>
          {teamOf(view, view.round.hidingTeam)?.name} hat noch keine Haltestelle gewählt. Die Zeit
          zählt erst danach.
        </Notice>
      )}
      <Curses view={view} />
      <Trips view={view} />
      <History view={view} />
      <Seekers view={view} />
      {phase === 'seeking' && !stationMissing && <SeekerFound view={view} />}
    </>
  );
}

/** Das versteckte Team zieht um. Die alte Haltestelle ist damit kein Geheimnis mehr. */
function StandStill({ view }: { view: SeekerView }) {
  const { terrain, showStation } = useRound();
  const { hidingTeam, revealed } = view.round;
  const old = revealed.at(-1);
  const station = terrain.stations.get(old?.id ?? '');
  return (
    <section className="stack">
      <h2>Bleibt stehen</h2>
      <p>
        {teamOf(view, hidingTeam)?.name} war bei <strong>{old?.name}</strong> und sucht sich jetzt
        eine andere Haltestelle. Bis es weitergeht, bleibt ihr, wo ihr seid, und stellt keine
        Fragen. Die gezählte Zeit steht.
      </p>
      <p className="muted">Alle Antworten bis hierhin zählen nicht mehr.</p>
      {station && (
        <div className="actions">
          <Button onClick={() => showStation(station)}>{station.name} auf der Karte</Button>
        </div>
      )}
    </section>
  );
}
