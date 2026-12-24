import { useEffect, useMemo } from 'react';
import type { ExpressionSpecification, MapMouseEvent, SymbolLayerSpecification } from 'maplibre-gl';
import {
  placeKey,
  polygonAreaM2,
  type ActiveStation,
  type LonLat,
  type MultiPolygonCoords,
  type Region,
  type RegionEdits,
} from '@app/spiel';
import { collection, feature, nearestFeature, point, polygons, useLayers } from '../../map/layers.ts';
import { isAlive, useMap } from '../../map/map-view.tsx';
import type { View } from './state.ts';

/** Zeichnet Haltestellen, Linien, Orte und Grenzen passend zur Ansicht im Bedienfeld. */

const DARK = '#0d1f1d';
const PETROL = '#0b5c58';
const LIME = '#c8f24a';
const MAGENTA = '#a3126f';
const GREY = '#7a8785';
/** Unterscheidbare Töne für benachbarte Flächen */
const AREA_COLOURS = ['#0b5c58', '#a3126f', '#5a6b00', '#2f5fa8', '#8a4b14', '#5b3f9e'];

type State = 'on' | 'off' | 'dim' | 'focus';

const byState = (on: number | string, off: number | string, dim: number | string, focus: number | string) =>
  ['match', ['get', 'state'], 'on', on, 'off', off, 'dim', dim, focus] as ExpressionSpecification;

/** Radius, der mit der Vergrößerung wächst */
const radius = (factor: number): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  9,
  byState(2 * factor, 2 * factor, 1.5 * factor, 6),
  12,
  byState(4 * factor, 3.5 * factor, 2.5 * factor, 9),
  16,
  byState(10 * factor, 8 * factor, 6 * factor, 13),
];

const label: SymbolLayerSpecification['layout'] = {
  'text-field': ['get', 'name'],
  'text-size': 13,
  'text-offset': [0, 1.1],
  'text-anchor': 'top',
  'text-optional': true,
  'text-max-width': 9,
};

const labelPaint = { 'text-color': DARK, 'text-halo-color': '#ffffff', 'text-halo-width': 2 };

interface RegionLayersProps {
  region: Region;
  edits: RegionEdits;
  stations: ActiveStation[];
  view: View;
  onPick: (view: View) => void;
}

export function RegionLayers({ region, edits, stations, view, onPick }: RegionLayersProps) {
  const map = useMap();
  const line = view.tab === 'lines' ? region.lines.find((l) => l.id === view.id) : undefined;
  const stationId = view.tab === 'stations' ? view.id : undefined;
  const background = view.tab === 'places' || view.tab === 'borders';
  const positions = useMemo(() => new Map(stations.map((s) => [s.id, s.position])), [stations]);

  const areas = useMemo(() => {
    if (view.tab !== 'borders') return collection([]);
    const level = region.adminLevels.find((l) => l.id === view.level) ?? region.adminLevels.at(-1);
    if (!level) return collection([]);
    return collection(
      level.areas.flatMap((area, i) => [
        polygons(area.area, {
          colour: AREA_COLOURS[i % AREA_COLOURS.length],
          focus: area.id === view.area,
        }),
        point(middleOf(area.area), { name: area.name }),
      ]),
    );
  }, [region, view]);

  const paths = useMemo(() => {
    if (!line) return collection([]);
    const colour = line.colour ?? PETROL;
    return collection(
      line.variants.map((v) =>
        feature(
          {
            type: 'LineString',
            coordinates: v.stations.flatMap((id) => {
              const p = positions.get(id);
              return p ? [p] : [];
            }),
          },
          { colour },
        ),
      ),
    );
  }, [line, positions]);

  // Alle Flüsse, Bahnstrecken und Grenzen auf einmal wären zu viel, sie erscheinen einzeln.
  const courses = useMemo(() => {
    if (view.tab !== 'places' || !view.type) return collection([]);
    const off = new Set(edits.placesOff);
    return collection(
      region.courses
        .filter((c) => c.type === view.type)
        .flatMap((c) => {
          const key = placeKey(c);
          const state: State = key === view.key ? 'focus' : off.has(key) ? 'off' : 'on';
          const part = (coordinates: LonLat[][], own: State) =>
            coordinates.length > 0
              ? [feature({ type: 'MultiLineString', coordinates }, { state: own })]
              : [];
          return [
            ...part(c.linesOutside, edits.placesOutside ? state : 'off'),
            ...part(c.linesInside, state),
          ];
        }),
    );
  }, [region, view, edits.placesOff, edits.placesOutside]);

  const places = useMemo(() => {
    if (view.tab !== 'places') return collection([]);
    const off = new Set(edits.placesOff);
    const typesOff = new Set(edits.placeTypesOff);
    return collection(
      region.places
        .filter((p) => (view.type ? p.type === view.type : !typesOff.has(p.type)))
        .map((p) => {
          const key = placeKey(p);
          const plays = !off.has(key) && (p.inside || edits.placesOutside);
          const state: State = key === view.key ? 'focus' : plays ? 'on' : 'off';
          return point([p.lon, p.lat], { key, type: p.type, name: p.name ?? '', state });
        }),
    );
  }, [region, view, edits.placesOff, edits.placeTypesOff, edits.placesOutside]);

  const stops = useMemo(() => {
    const centre = stationId ? positions.get(stationId) : undefined;
    const station = region.stations.find((s) => s.id === stationId);
    if (!centre || !station || station.stops.length < 2) return collection([]);
    return collection(
      station.stops.flatMap(({ lon, lat }) => [
        feature({ type: 'LineString', coordinates: [centre, [lon, lat]] }),
        point([lon, lat]),
      ]),
    );
  }, [region, stationId, positions]);

  const stationPoints = useMemo(() => {
    const off = new Set(edits.stationsOff);
    const onLine = line && new Set(line.variants.flatMap((v) => v.stations));
    return collection(
      stations.map((s) => {
        const state: State =
          s.id === stationId
            ? 'focus'
            : off.has(s.id)
              ? 'off'
              : background || (onLine && !onLine.has(s.id))
                ? 'dim'
                : 'on';
        return point(s.position, { id: s.id, name: s.name, state });
      }),
    );
  }, [stations, edits.stationsOff, stationId, line, background]);

  useLayers('grenzen', areas, [
    {
      id: 'grenzen-flaeche',
      type: 'fill',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': ['case', ['get', 'focus'], 0.42, 0.18] },
    },
    {
      id: 'grenzen-rand',
      type: 'line',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': ['get', 'colour'], 'line-width': ['case', ['get', 'focus'], 4, 1.5] },
    },
  ]);
  useLayers('verlaeufe', courses, [
    {
      id: 'verlaeufe',
      type: 'line',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': byState(MAGENTA, GREY, GREY, MAGENTA), 'line-width': byState(3, 2, 2, 7) },
    },
  ]);
  useLayers('fahrten', paths, [
    {
      id: 'fahrten',
      type: 'line',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'colour'], 'line-width': 5, 'line-opacity': 0.75 },
    },
  ]);
  useLayers('halte', stops, [
    {
      id: 'halte-linie',
      type: 'line',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': DARK, 'line-width': 1.5 },
    },
    {
      id: 'halte-punkt',
      type: 'circle',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 4,
        'circle-color': '#ffffff',
        'circle-stroke-color': DARK,
        'circle-stroke-width': 2,
      },
    },
  ]);
  useLayers('haltestellen', stationPoints, [
    {
      id: 'haltestellen',
      type: 'circle',
      layout: { 'circle-sort-key': ['case', ['==', ['get', 'state'], 'focus'], 1, 0] },
      paint: {
        'circle-radius': radius(1),
        'circle-color': byState(PETROL, '#ffffff', GREY, LIME),
        'circle-stroke-color': byState('#ffffff', GREY, '#ffffff', DARK),
        'circle-stroke-width': byState(1.5, 2, 0.5, 3),
        'circle-opacity': byState(1, 0.7, 0.55, 1),
      },
    },
    {
      id: 'haltestellen-name',
      type: 'symbol',
      minzoom: 13,
      filter: ['!=', ['get', 'state'], 'dim'],
      layout: label,
      paint: labelPaint,
    },
  ]);
  useLayers('orte', places, [
    {
      id: 'orte',
      type: 'circle',
      layout: { 'circle-sort-key': ['case', ['==', ['get', 'state'], 'focus'], 1, 0] },
      paint: {
        'circle-radius': radius(1.1),
        'circle-color': byState(MAGENTA, '#ffffff', GREY, LIME),
        'circle-stroke-color': byState('#ffffff', GREY, '#ffffff', DARK),
        'circle-stroke-width': byState(1.5, 2, 1, 3),
      },
    },
    { id: 'orte-name', type: 'symbol', minzoom: 11, layout: label, paint: labelPaint },
  ]);
  // Namen der Flächen zuletzt, damit nichts sie verdeckt.
  useLayers('grenzen-namen', areas, [
    {
      id: 'grenzen-name',
      type: 'symbol',
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': ['get', 'name'], 'text-size': 14, 'text-max-width': 8 },
      paint: labelPaint,
    },
  ]);

  useEffect(() => {
    const layers = view.tab === 'places' ? ['orte'] : view.tab === 'borders' ? [] : ['haltestellen'];
    const pick = (event: MapMouseEvent) => {
      const hit = nearestFeature(map, event.point, layers);
      if (!hit) return;
      if (view.tab === 'places') onPick({ tab: 'places', type: String(hit.type), key: String(hit.key) });
      else onPick({ tab: 'stations', id: String(hit.id) });
    };
    const hover = (event: MapMouseEvent) => {
      map.getCanvas().style.cursor = nearestFeature(map, event.point, layers, 6) ? 'pointer' : '';
    };
    map.on('click', pick);
    map.on('mousemove', hover);
    return () => {
      if (!isAlive(map)) return;
      map.off('click', pick);
      map.off('mousemove', hover);
    };
  }, [map, view.tab, onPick]);
  return null;
}

/** Ein Punkt für den Namen: der Schwerpunkt der größten Teilfläche */
function middleOf(area: MultiPolygonCoords): LonLat {
  const largest = area.reduce((a, b) => (polygonAreaM2(b) > polygonAreaM2(a) ? b : a));
  const ring = largest[0];
  let sum = 0;
  let x = 0;
  let y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const w = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    sum += w;
    x += (ring[j][0] + ring[i][0]) * w;
    y += (ring[j][1] + ring[i][1]) * w;
  }
  return sum === 0 ? ring[0] : [x / (3 * sum), y / (3 * sum)];
}
