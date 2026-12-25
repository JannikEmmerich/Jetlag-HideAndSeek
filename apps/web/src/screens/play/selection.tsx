import { distance, type SeekerView } from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { Button, IconButton, LineBadges } from '../../ui/controls.tsx';
import { Districts } from '../../ui/districts.tsx';
import { ActionButton, teamOf, usePlay } from './play.tsx';
import { known, revealedIn, useRound, type InRound } from './round-context.ts';
import type { Selection } from './round.tsx';
import { useBoard } from './use-board.ts';

/** Was gerade angetippt ist und was sich damit machen lässt */
export function SelectionCard({
  view,
  selection,
  onClose,
}: {
  view: InRound;
  selection: Selection;
  onClose: () => void;
}) {
  const { game, own } = usePlay();
  const { terrain, chosen } = useRound();
  const station = 'station' in selection ? terrain.stations.get(selection.station) : undefined;
  const place = 'position' in selection ? selection.place : undefined;
  const position = 'position' in selection ? selection.position : station?.position;
  const locatedIn = useBoard('locate', position ? [position] : null);
  if (!position) return null;
  const from = own.position?.position;
  const { phase } = view.round;
  const wasThere = station !== undefined && revealedIn(view).includes(station.id);
  const mayHide =
    station &&
    station.id !== chosen?.id &&
    !wasThere &&
    view.role === 'hider' &&
    (phase === 'hiding' || phase === 'moving' || view.round.station === null);

  return (
    <div className="selection">
      <div className="selection__what">
        <strong>
          {station?.name ?? (place ? (place.name ?? 'Ohne Namen') : 'Punkt auf der Karte')}
        </strong>
        {station && <LineBadges lines={station.lines.map((id) => terrain.lines.get(id)!)} />}
        {(place || from) && (
          <small>
            {[
              ...(place ? [terrain.placeTypes.get(place.type)?.name] : []),
              ...(from ? [`${formatDistance(distance(from, position))} von dir entfernt`] : []),
            ].join(', ')}
          </small>
        )}
        {locatedIn && <Districts of={locatedIn} />}
        {wasThere ? (
          <small>
            {view.role === 'hider'
              ? 'Von hier seid ihr weggezogen'
              : `Von hier ist ${teamOf(view, view.round.hidingTeam)?.name} weggezogen`}
          </small>
        ) : (
          station &&
          view.role === 'seeker' && (
            <WhyExcluded key={station.id} view={view} station={station.id} />
          )
        )}
      </div>
      <IconButton icon="close" label="Auswahl schließen" onClick={onClose} />
      <div className="actions">
        {mayHide && (
          <Button
            variant="main"
            onClick={() => {
              const { number } = view.round;
              void game.do({ type: 'chooseStation', round: number, station: station.id });
              onClose();
            }}
          >
            Hier verstecken
          </Button>
        )}
        {station && !wasThere && view.role === 'seeker' && (
          <CrossOut view={view} station={station.id} />
        )}
        <Button
          onClick={() => {
            own.setByHand(position);
            onClose();
          }}
        >
          {view.testMode ? 'Hierhin gehen' : 'Ich bin hier'}
        </Button>
      </div>
    </div>
  );
}

const andList = new Intl.ListFormat('de', { type: 'conjunction' });

/** Warum eine Haltestelle nicht mehr infrage kommt */
function WhyExcluded({ view, station }: { view: SeekerView; station: string }) {
  const { questions, crossedOut } = view.round;
  const against = useBoard('against', [view.settings.zoneRadiusM, questions.map(known), station]) ?? [];
  const reasons = [
    ...(crossedOut.includes(station) ? ['von Hand'] : []),
    ...against.map((id) => `durch Frage ${questions.findIndex((q) => q.id === id) + 1}`),
  ];
  return reasons.length > 0 && <small>Ausgeschlossen {andList.format(reasons)}</small>;
}

function CrossOut({ view, station }: { view: SeekerView; station: string }) {
  const { number, crossedOut } = view.round;
  const excluded = !crossedOut.includes(station);
  return (
    <ActionButton
      action={{ type: 'markStations', round: number, stations: [station], excluded }}
    >
      {excluded ? 'Ausschließen' : 'Nicht mehr von Hand ausschließen'}
    </ActionButton>
  );
}
