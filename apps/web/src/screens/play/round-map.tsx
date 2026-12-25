import { useEffect, useMemo, useState } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  bboxOf,
  bboxOfArea,
  circlePolygon,
  type ActiveStation,
  type Bbox,
  type LonLat,
  type MultiPolygonCoords,
} from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatAge, teamColour } from '../../lib/format.ts';
import {
  collection,
  nearestFeature,
  point,
  polygons,
  useLayers,
  type Properties,
} from '../../map/layers.ts';
import {
  byState,
  DARK,
  GREY,
  label,
  labelPaint,
  LIME,
  PETROL,
  radius,
  type LayerState,
} from '../../map/look.ts';
import { FlyTo, isAlive, MapView, useMap } from '../../map/map-view.tsx';
import { MapMarker } from '../../map/marker.tsx';
import { Outline } from '../../map/outline.tsx';
import { IconButton } from '../../ui/controls.tsx';
import { nameOf, teamOf, usePlay } from './play.tsx';
import { EndgameArea, excludingIn, QuestionArea, zoneBox } from './questions/area.tsx';
import { useRound, type InRound } from './round-context.ts';
import type { Selection } from './round.tsx';
import { ShowDialog } from './shown/dialog.tsx';
import { ShownKey } from './shown/key.tsx';
import { placesLayer, ShownLayers } from './shown/layers.tsx';

/** Ab diesem Alter gilt ein Standort als alt. */
export const OLD_POSITION_MS = 60_000;

/** Bis zu so vielen möglichen Haltestellen zeichnet die Karte deren Zonen. */
const FEW_STATIONS = 40;

interface RoundMapProps {
  view: InRound;
  area: MultiPolygonCoords;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  camera: Bbox | null;
  onCamera: (camera: Bbox) => void;
}

export function RoundMap(props: RoundMapProps) {
  const { area, camera, onCamera, view } = props;
  const { info, own } = usePlay();
  const { chosen, exclusionsShown, showExclusions, shown } = useRound();
  const [choosing, setChoosing] = useState(false);
  const bounds = useMemo(() => bboxOfArea(area), [area]);
  const me = own.position?.position;
  const notes = (
    <>
      <QuestionArea view={view} bounds={bounds} onCamera={onCamera} />
      {view.role === 'seeker' && view.round.phase === 'endgame' && (
        <EndgameArea view={view} onCamera={onCamera} />
      )}
      <ShownKey />
    </>
  );
  return (
    <MapView styleUrl={info.mapStyle} bounds={bounds} notes={notes}>
      <Outline area={area} />
      <Zones {...props} />
      <OwnAccuracy />
      <Stations {...props} />
      <ShownLayers />
      <People view={view} />
      {props.selection && 'position' in props.selection && (
        <MapMarker position={props.selection.position}>
          <span className="marker marker--target" />
        </MapMarker>
      )}
      <FlyTo bbox={camera} />
      <div className="map__tools">
        {me && (
          <IconButton
            icon="locate"
            label="Zu mir"
            className="map__tool"
            onClick={() => onCamera(bboxOf([me]))}
          />
        )}
        {chosen && (
          <button
            type="button"
            className="map__tool map__tool--text"
            onClick={() => onCamera(zoneBox(chosen.position, view.settings.zoneRadiusM))}
          >
            Zone
          </button>
        )}
        <IconButton
          icon="area"
          label="Ganzes Gebiet"
          className="map__tool"
          onClick={() => onCamera([...bounds])}
        />
        {shown.offered.length > 0 && (
          <button
            type="button"
            className="map__tool map__tool--text"
            onClick={() => setChoosing(true)}
          >
            Orte
          </button>
        )}
        {excludingIn(view.round.questions).length > 0 && (
          <button
            type="button"
            className="map__tool map__tool--text"
            aria-pressed={exclusionsShown}
            onClick={() => showExclusions(!exclusionsShown)}
          >
            Ausschlüsse
          </button>
        )}
      </div>
      {choosing && <ShowDialog onClose={() => setChoosing(false)} />}
    </MapView>
  );
}

function Zones({ view, selection }: RoundMapProps) {
  const { terrain, overview, chosen } = useRound();
  const { zoneRadiusM } = view.settings;
  const selected = selection && 'station' in selection ? selection.station : null;
  const possible = overview.remaining?.stations;
  const zones = useMemo(() => {
    const zone = (id: string, kind: string) => {
      const station = terrain.stations.get(id);
      if (!station) return [];
      return [polygons([circlePolygon(station.position, zoneRadiusM, 96)], { kind })];
    };
    // Viele Zonen übereinander verdecken die Karte. Erst am Ende helfen sie bei der Suche.
    const few = possible && possible.length <= FEW_STATIONS ? possible : [];
    return collection([
      ...few.flatMap((id) => zone(id, 'possible')),
      ...(chosen ? zone(chosen.id, 'own') : []),
      ...(selected && selected !== chosen?.id ? zone(selected, 'preview') : []),
    ]);
  }, [terrain, possible, chosen, selected, zoneRadiusM]);

  useLayers('zonen', zones, [
    {
      id: 'zonen-flaeche',
      type: 'fill',
      paint: {
        'fill-color': ['match', ['get', 'kind'], 'own', LIME, PETROL],
        'fill-opacity': ['match', ['get', 'kind'], 'own', 0.35, 0.12],
      },
    },
    {
      id: 'zonen-moeglich',
      type: 'line',
      filter: ['==', ['get', 'kind'], 'possible'],
      paint: { 'line-color': PETROL, 'line-width': 1 },
    },
    {
      id: 'zonen-rand',
      type: 'line',
      filter: ['==', ['get', 'kind'], 'own'],
      paint: { 'line-color': DARK, 'line-width': 3 },
    },
    {
      id: 'zonen-vorschau',
      type: 'line',
      filter: ['==', ['get', 'kind'], 'preview'],
      paint: { 'line-color': PETROL, 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
    },
  ]);
  return null;
}

function Stations({ view, selection, onSelect }: RoundMapProps) {
  const map = useMap();
  const { terrain, overview, chosen, shown } = useRound();
  const selected = selection && 'station' in selection ? selection.station : null;
  const possible = overview.remaining?.stations;
  const crossedOut = view.role === 'seeker' ? view.round.crossedOut : null;
  const { revealed } = view.round;
  const points = useMemo(() => {
    const left = possible && new Set(possible);
    const byHand = new Set(crossedOut);
    const stateOf = ({ id }: ActiveStation): LayerState => {
      if (id === selected || id === chosen?.id) return 'focus';
      if (byHand.has(id)) return 'off';
      return left?.has(id) === false || revealed.some((s) => s.id === id) ? 'dim' : 'on';
    };
    return collection(
      [...terrain.stations.values()].map((s) =>
        point(s.position, { id: s.id, name: s.name, state: stateOf(s) }),
      ),
    );
  }, [terrain, possible, crossedOut, revealed, chosen, selected]);

  useLayers('haltestellen', points, [
    {
      id: 'haltestellen',
      type: 'circle',
      layout: { 'circle-sort-key': ['match', ['get', 'state'], 'focus', 2, 'on', 1, 0] },
      paint: {
        'circle-radius': radius(1),
        'circle-color': byState(PETROL, '#ffffff', GREY, LIME),
        'circle-stroke-color': byState('#ffffff', GREY, '#ffffff', DARK),
        'circle-stroke-width': byState(1.5, 2, 0.5, 3),
      },
    },
    {
      id: 'haltestellen-name',
      type: 'symbol',
      minzoom: 13,
      layout: label,
      paint: { ...labelPaint, 'text-opacity': byState(1, 0.6, 0.6, 1) },
    },
  ]);

  useEffect(() => {
    const types = shown.items.filter(({ kind }) => kind === 'place').map(({ id }) => id);
    const layers = ['haltestellen', ...types.map(placesLayer)];
    const pick = (event: MapMouseEvent) => {
      const hit = nearestFeature(map, event.point, layers);
      const { lng, lat } = event.lngLat.wrap();
      if (!hit) onSelect({ position: [lng, lat] });
      else if ('type' in hit) onSelect(placeSelection(hit));
      else onSelect({ station: String(hit.id) });
    };
    map.on('click', pick);
    return () => {
      if (isAlive(map)) map.off('click', pick);
    };
  }, [map, onSelect, shown.items]);
  return null;
}

const placeSelection = ({ lon, lat, name, type }: Properties): Selection => ({
  position: [Number(lon), Number(lat)] satisfies LonLat,
  place: { name: String(name) || null, type: String(type) },
});

/** Kreis um den eigenen Standort, so ungenau wie das GPS gerade ist */
function OwnAccuracy() {
  const { own } = usePlay();
  const { position, accuracyM } = own.position ?? {};
  const area = useMemo(
    () =>
      collection(
        position && accuracyM ? [polygons([circlePolygon(position, accuracyM)])] : [],
      ),
    [position, accuracyM],
  );
  useLayers('genauigkeit', area, [
    { id: 'genauigkeit', type: 'fill', paint: { 'fill-color': DARK, 'fill-opacity': 0.12 } },
  ]);
  return null;
}

function People({ view }: { view: InRound }) {
  const { game, snapshot, own } = usePlay();
  const now = useServerTime(game, 5_000);
  return (
    <>
      {view.round.trips.map(({ player, from }) => (
        <MapMarker key={`${player} ${from.join()}`} position={from}>
          <span className="marker marker--start">
            <span className="marker__dot" />
            <span className="marker__name">
              {player === view.me.id ? 'Dein Start' : `Start von ${nameOf(view, player)}`}
            </span>
          </span>
        </MapMarker>
      ))}
      {snapshot.positions
        .filter((p) => p.player !== view.me.id)
        .map(({ player, position, at }) => {
          const team = teamOf(view, view.players.find((p) => p.id === player)?.team ?? null);
          const old = now - at > OLD_POSITION_MS;
          return (
            <MapMarker key={player} position={position}>
              <span className={old ? 'marker marker--old' : 'marker'}>
                <span
                  className="marker__dot"
                  style={{ background: team ? teamColour(team) : GREY }}
                />
                <span className="marker__name">
                  {nameOf(view, player)}
                  {old && <small>{formatAge(now - at)}</small>}
                </span>
              </span>
            </MapMarker>
          );
        })}
      {own.position && (
        <MapMarker position={own.position.position}>
          <span className="marker marker--me">
            <span className="marker__dot" />
            <span className="marker__name">
              Du
              {own.source === 'manual' && <small>von Hand gesetzt</small>}
            </span>
          </span>
        </MapMarker>
      )}
    </>
  );
}
