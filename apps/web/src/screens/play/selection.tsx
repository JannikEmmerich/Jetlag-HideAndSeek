import { distance, type ActiveStation } from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { Button, IconButton, LineBadges } from '../../ui/controls.tsx';
import { usePlay } from './play.tsx';
import type { InRound, Network, Selection } from './round.tsx';

/** Was gerade angetippt ist und was sich damit machen lässt */
export function SelectionCard({
  view,
  selection,
  network,
  chosen,
  onClose,
}: {
  view: InRound;
  selection: Selection;
  network: Network;
  chosen: ActiveStation | null;
  onClose: () => void;
}) {
  const { game, own } = usePlay();
  const station =
    'station' in selection ? network.stations.find((s) => s.id === selection.station) : undefined;
  const position = 'position' in selection ? selection.position : station?.position;
  if (!position) return null;
  const from = own.position?.position;
  const mayHide =
    station &&
    station.id !== chosen?.id &&
    view.role === 'hider' &&
    (view.round.phase === 'hiding' || view.round.station === null);

  return (
    <div className="selection">
      <div className="selection__what">
        <strong>{station ? station.name : 'Punkt auf der Karte'}</strong>
        {station && <LineBadges lines={station.lines.map((id) => network.lines.get(id)!)} />}
        {from && <small>{formatDistance(distance(from, position))} von dir entfernt</small>}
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
