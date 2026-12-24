import { useEffect, useMemo } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  bboxOf,
  bboxOfArea,
  circlePolygon,
  type ActiveStation,
  type Bbox,
  type LonLat,
  type Region,
} from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatAge, teamColour } from '../../lib/format.ts';
import { collection, nearestFeature, point, polygons, useLayers } from '../../map/layers.ts';
import { byState, DARK, GREY, label, labelPaint, LIME, PETROL, radius } from '../../map/look.ts';
import { FlyTo, isAlive, MapView, useMap } from '../../map/map-view.tsx';
import { MapMarker } from '../../map/marker.tsx';
import { Outline } from '../../map/outline.tsx';
import { IconButton } from '../../ui/controls.tsx';
import { nameOf, teamOf, usePlay } from './play.tsx';
import type { InRound, Selection } from './round.tsx';

/** Ab diesem Alter gilt ein Standort als alt. */
export const OLD_POSITION_MS = 60_000;

interface RoundMapProps {
  view: InRound;
  region: Region;
  stations: ActiveStation[];
  /** Haltestelle des eigenen Teams, nur bei Versteckten */
  chosen: ActiveStation | null;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  camera: Bbox | null;
  onCamera: (camera: Bbox) => void;
}

export function RoundMap(props: RoundMapProps) {
  const { region, chosen, camera, onCamera, view } = props;
  const { info, own } = usePlay();
  const bounds = useMemo(() => bboxOfArea(region.area), [region]);
  const me = own.position?.position;
  return (
    <MapView styleUrl={info.mapStyle} bounds={bounds}>
      <Outline area={region.area} />
      <Zones {...props} />
      <OwnAccuracy />
      <Stations {...props} />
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
            className="button button--small"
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
      </div>
    </MapView>
  );
}

/** Ausschnitt, in dem die ganze Zone zu sehen ist */
export function zoneBox(centre: LonLat, radiusM: number): Bbox {
  return bboxOf(circlePolygon(centre, radiusM)[0]);
}

function Zones({ view, stations, chosen, selection }: RoundMapProps) {
  const { zoneRadiusM } = view.settings;
  const selected = selection && 'station' in selection ? selection.station : null;
  const zones = useMemo(() => {
    const preview = stations.find((s) => s.id === selected && s.id !== chosen?.id);
    const zone = (station: ActiveStation, kind: string) =>
      polygons([circlePolygon(station.position, zoneRadiusM, 96)], { kind });
    return collection([
      ...(chosen ? [zone(chosen, 'own')] : []),
      ...(preview ? [zone(preview, 'preview')] : []),
    ]);
  }, [stations, chosen, selected, zoneRadiusM]);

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

function Stations({ stations, chosen, selection, onSelect }: RoundMapProps) {
  const map = useMap();
  const selected = selection && 'station' in selection ? selection.station : null;
  const points = useMemo(
    () =>
      collection(
        stations.map((s) =>
          point(s.position, {
            id: s.id,
            name: s.name,
            state: s.id === selected || s.id === chosen?.id ? 'focus' : 'on',
          }),
        ),
      ),
    [stations, chosen, selected],
  );

  useLayers('haltestellen', points, [
    {
      id: 'haltestellen',
      type: 'circle',
      layout: { 'circle-sort-key': ['case', ['==', ['get', 'state'], 'focus'], 1, 0] },
      paint: {
        'circle-radius': radius(1),
        'circle-color': byState(PETROL, '#ffffff', GREY, LIME),
        'circle-stroke-color': byState('#ffffff', GREY, '#ffffff', DARK),
        'circle-stroke-width': byState(1.5, 2, 0.5, 3),
      },
    },
    { id: 'haltestellen-name', type: 'symbol', minzoom: 13, layout: label, paint: labelPaint },
  ]);

  useEffect(() => {
    const pick = (event: MapMouseEvent) => {
      const hit = nearestFeature(map, event.point, ['haltestellen']);
      const { lng, lat } = event.lngLat.wrap();
      onSelect(hit ? { station: String(hit.id) } : { position: [lng, lat] });
    };
    map.on('click', pick);
    return () => {
      if (isAlive(map)) map.off('click', pick);
    };
  }, [map, onSelect]);
  return null;
}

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
