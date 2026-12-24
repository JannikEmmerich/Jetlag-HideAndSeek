import { useState } from 'react';
import { distance, type ActiveStation, type HiderView, type LonLat } from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { Button, LineBadges, Notice } from '../../ui/controls.tsx';
import { ActionButton, nameOf, usePlay } from './play.tsx';
import type { Network } from './round.tsx';
import { Seekers } from './seekers.tsx';
import { StationPicker } from './station-picker.tsx';

/** Bedienfeld des versteckten Teams */
export function HiderPanel({
  view,
  network,
  chosen,
  onShow,
  onFlyTo,
}: {
  view: HiderView;
  network: Network;
  chosen: ActiveStation | null;
  onShow: (station: ActiveStation) => void;
  onFlyTo: (position: LonLat) => void;
}) {
  return (
    <>
      {view.requests.map((player) => (
        <Request key={player} player={player} name={nameOf(view, player)} />
      ))}
      <OwnStation view={view} network={network} chosen={chosen} onShow={onShow} />
      {view.settings.seekersVisible ? (
        <Seekers view={view} onFlyTo={onFlyTo} />
      ) : (
        <p className="muted">
          Wo die Suchenden sind, seht ihr in diesem Spiel nicht. Das steht so in den Einstellungen.
        </p>
      )}
    </>
  );
}

function Request({ player, name }: { player: string; name: string }) {
  return (
    <Notice>
      {name} möchte in euer Team und sieht dann euer Versteck.
      <div className="actions">
        <ActionButton action={{ type: 'answerRequest', player, accept: false }}>Ablehnen</ActionButton>
        <ActionButton variant="main" action={{ type: 'answerRequest', player, accept: true }}>
          Aufnehmen
        </ActionButton>
      </div>
    </Notice>
  );
}

function OwnStation({
  view,
  network,
  chosen,
  onShow,
}: {
  view: HiderView;
  network: Network;
  chosen: ActiveStation | null;
  onShow: (station: ActiveStation) => void;
}) {
  const { game, own, snapshot } = usePlay();
  const [changing, setChanging] = useState(false);
  const { round } = view;
  const from = own.position?.position;
  const picker = (
    <StationPicker
      network={network}
      from={from}
      label="Haltestelle suchen"
      onPick={(station) => {
        setChanging(false);
        onShow(station);
      }}
    />
  );

  if (!chosen && !round.station) {
    const nearest = from && nearestTo(network.stations, from);
    return (
      <section className="stack">
        <h2>Wählt eure Haltestelle</h2>
        {round.stationMissing ? (
          <Notice kind="warning">
            Die Versteckzeit ist um, aber ihr habt noch keine Haltestelle. Eure Zeit zählt erst,
            wenn ihr eine wählt.
            {nearest && (
              <Button
                variant="main"
                onClick={() =>
                  void game.do({
                    type: 'chooseStation',
                    round: round.number,
                    station: nearest.id,
                  })
                }
              >
                {nearest.name} wählen ({formatDistance(distance(from, nearest.position))})
              </Button>
            )}
          </Notice>
        ) : (
          <p className="muted">
            Tippe auf die Karte oder nimm eine aus der Liste. Bis die Versteckzeit um ist, könnt
            ihr noch wechseln.
          </p>
        )}
        {picker}
      </section>
    );
  }

  return (
    <section className="stack">
      <h2>Eure Haltestelle</h2>
      <div className="station">
        <strong>{chosen?.name ?? round.station?.name}</strong>
        {chosen && <LineBadges lines={chosen.lines.map((id) => network.lines.get(id)!)} />}
      </div>
      {snapshot.unsentStation && !snapshot.online && (
        <p role="status">Deine Wahl wird verschickt, sobald du wieder Netz hast.</p>
      )}
      <ZoneStatus centre={chosen?.position ?? round.station!.position} radiusM={view.settings.zoneRadiusM} />
      {round.phase === 'hiding' && (
        <div className="actions">
          <Button aria-expanded={changing} onClick={() => setChanging(!changing)}>
            Andere Haltestelle wählen
          </Button>
        </div>
      )}
      {changing && round.phase === 'hiding' && picker}
    </section>
  );
}

function ZoneStatus({ centre, radiusM }: { centre: LonLat; radiusM: number }) {
  const { own } = usePlay();
  if (!own.position) return null;
  const left = radiusM - distance(centre, own.position.position);
  return left >= 0 ? (
    <p>Du bist in eurer Zone, bis zum Rand sind es {formatDistance(left)}.</p>
  ) : (
    <Notice kind="warning">Du bist {formatDistance(-left)} außerhalb eurer Zone.</Notice>
  );
}

function nearestTo(stations: ActiveStation[], from: LonLat): ActiveStation | null {
  let best: ActiveStation | null = null;
  let bestDistance = Infinity;
  for (const station of stations) {
    const d = distance(from, station.position);
    if (d < bestDistance) {
      best = station;
      bestDistance = d;
    }
  }
  return best;
}
