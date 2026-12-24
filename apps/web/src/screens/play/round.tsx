import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  activeStations,
  editedTransit,
  type ActiveStation,
  type Bbox,
  type HiderView,
  type Line,
  type LonLat,
  type SeekerView,
} from '@app/spiel';
import { usePlayedRegion } from '../../game/region-data.ts';
import { useWakeLock } from '../../game/wake-lock.ts';
import { Button, Loading, Notice } from '../../ui/controls.tsx';
import { Split } from '../../ui/split.tsx';
import { HiderPanel } from './hider-panel.tsx';
import { OwnPlace } from './own-place.tsx';
import { usePlay } from './play.tsx';
import { RoundHead } from './round-head.tsx';
import { RoundMap, zoneBox } from './round-map.tsx';
import { SeekerPanel } from './seeker-panel.tsx';
import { SelectionCard } from './selection.tsx';
import { Strips } from './strips.tsx';

export type InRound = HiderView | SeekerView;

/** Was auf der Karte angetippt ist */
export type Selection = { station: string } | { position: LonLat };

/** Haltestellen und Linien, die in dieser Runde mitspielen */
export interface Network {
  stations: ActiveStation[];
  lines: Map<string, Line>;
}

const NO_NETWORK: Network = { stations: [], lines: new Map() };

/** Eine laufende Runde: Karte, Uhr und darunter, was die eigene Rolle braucht */
export default function Round({ view }: { view: InRound }) {
  const { snapshot, accessKey } = usePlay();
  const [played, reload] = usePlayedRegion(view.map, accessKey);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [camera, setCamera] = useState<Bbox | null>(null);
  const wakeLock = useWakeLock();

  const data = played.status === 'ready' ? played.data : null;
  const network = useMemo<Network>(() => {
    if (!data) return NO_NETWORK;
    const { lines } = editedTransit(data.region, data.edits);
    return {
      stations: activeStations(data.region, data.edits),
      lines: new Map(lines.map((line) => [line.id, line])),
    };
  }, [data]);

  // Im Funkloch gescheitert? Mit Netz geht es von selbst weiter.
  const failed = played.status === 'failed';
  useEffect(() => {
    if (failed && snapshot.online) reload();
  }, [failed, snapshot.online, reload]);

  // Im Funkloch gilt die eigene Wahl schon, bevor der Server sie kennt.
  const chosenId = view.role === 'hider' ? (snapshot.unsentStation ?? view.round.station?.id) : null;
  const chosen = network.stations.find((s) => s.id === chosenId) ?? null;

  const { zoneRadiusM } = view.settings;
  const show = useCallback(
    (station: ActiveStation) => {
      setSelection({ station: station.id });
      setCamera(zoneBox(station.position, zoneRadiusM));
    },
    [zoneRadiusM],
  );
  const flyTo = useCallback(([lon, lat]: LonLat) => setCamera([lon, lat, lon, lat]), []);

  return (
    <div className="round">
      <Strips view={view} />
      <Split
        map={
          data ? (
            <RoundMap
              view={view}
              region={data.region}
              stations={network.stations}
              chosen={chosen}
              selection={selection}
              onSelect={setSelection}
              camera={camera}
              onCamera={setCamera}
            />
          ) : (
            <div className="map map--empty">
              {played.status === 'failed' ? (
                <Notice kind="error">
                  {played.message}
                  <Button onClick={reload}>Noch einmal versuchen</Button>
                </Notice>
              ) : (
                <Loading label="Gebiet wird geladen" />
              )}
            </div>
          )
        }
      >
        <div className="panel__head">
          <RoundHead view={view} />
        </div>
        {selection && (
          <SelectionCard
            view={view}
            selection={selection}
            network={network}
            chosen={chosen}
            onClose={() => setSelection(null)}
          />
        )}
        <div className="panel__body stack stack--wide">
          {view.role === 'hider' ? (
            <HiderPanel
              view={view}
              network={network}
              chosen={chosen}
              onShow={show}
              onFlyTo={flyTo}
            />
          ) : (
            <SeekerPanel view={view} onFlyTo={flyTo} />
          )}
          <OwnPlace view={view} network={network} wakeLock={wakeLock} />
        </div>
      </Split>
    </div>
  );
}
