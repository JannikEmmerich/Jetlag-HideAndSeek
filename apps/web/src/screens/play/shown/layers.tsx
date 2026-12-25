import { useMemo } from 'react';
import type { FeatureCollection } from 'geojson';
import type { ExpressionSpecification } from 'maplibre-gl';
import type { LonLat } from '@app/spiel';
import { collection, feature, point, useLayers } from '../../../map/layers.ts';
import { label, labelPaint } from '../../../map/look.ts';
import { useRound } from '../round-context.ts';
import { useBoard } from '../use-board.ts';
import type { ShownItem } from './items.ts';

/** Zeichnet alles, was jemand eingeblendet hat. Muss nach den Haltestellen kommen. */
export function ShownLayers() {
  const { terrain, shown } = useRound();
  return shown.items.map((item) => {
    const key = `${item.kind}/${item.id}`;
    if (item.kind === 'line') return <Route key={key} {...item} />;
    if (item.kind === 'level') return <Borders key={key} {...item} />;
    const isCourse = terrain.placeTypes.get(item.id)?.reference === 'course';
    return isCourse ? <Courses key={key} {...item} /> : <Places key={key} {...item} />;
  });
}

export const placesLayer = (type: string) => `orte-${type}`;

/** Aus der Ferne wären Scheiben mit Kürzel und Namen nur noch ein Klecks. */
const NEAR = 12;

/** Aus der Ferne sind Linien dünner, sonst liegt das ganze Gebiet darunter. */
const lineWidth = (near: number): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  near / 3,
  NEAR,
  near,
];

/** Unter diesen Ebenen liegen die Orte, und unter den getönten Flächen dann die Linien. */
const BELOW_POINTS = ['frage-orte', 'haltestellen'];
const BELOW_LINES = ['frage-flaeche', 'zonen-flaeche'];

function Places({ id: type, colour }: ShownItem) {
  const { shown } = useRound();
  const found = useBoard('placesOfType', [type]);
  const points = useMemo(
    () =>
      collection(
        (found?.sites ?? []).map(({ name, position }) => {
          const [lon, lat] = position;
          return point(position, { type, name: name ?? '', lon, lat });
        }),
      ),
    [found, type],
  );
  const layer = placesLayer(type);
  useLayers(
    layer,
    points,
    [
      {
        id: layer,
        type: 'circle',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, NEAR, 8, 16, 12],
          'circle-color': colour,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
      },
      {
        id: `${layer}-kuerzel`,
        type: 'symbol',
        minzoom: NEAR,
        layout: {
          'text-field': shown.codes.get(type) ?? '',
          'text-size': ['interpolate', ['linear'], ['zoom'], NEAR, 9.5, 16, 14],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': '#ffffff' },
      },
      { id: `${layer}-name`, type: 'symbol', minzoom: NEAR, layout: label, paint: labelPaint },
    ],
    BELOW_POINTS,
  );
  return null;
}

/** Flüsse, Küsten und andere Verläufe */
function Courses({ id: type, colour }: ShownItem) {
  const found = useBoard('placesOfType', [type]);
  const lines = useMemo(
    () =>
      collection(
        (found?.courses ?? []).map(({ name, lines }) =>
          feature({ type: 'MultiLineString', coordinates: lines }, { name: name ?? '' }),
        ),
      ),
    [found],
  );
  useNamedLines(`verlauf-${type}`, lines, colour);
  return null;
}

/** Eine Bahn- oder Buslinie von Haltestelle zu Haltestelle */
function Route({ id, colour }: ShownItem) {
  const { terrain } = useRound();
  const lines = useMemo(() => {
    const line = terrain.lines.get(id);
    const ways = (line?.variants ?? []).map(({ stations }) =>
      stations.flatMap((station): LonLat[] => {
        const position = terrain.stations.get(station)?.position;
        return position ? [position] : [];
      }),
    );
    return collection(
      ways
        .filter((way) => way.length > 1)
        .map((way) => feature({ type: 'LineString', coordinates: way }, { name: line!.ref })),
    );
  }, [terrain, id]);
  useNamedLines(`linie-${id}`, lines, colour);
  return null;
}

/** Linien mit hellem Rand, damit sie sich vom Untergrund abheben, und ihrem Namen */
function useNamedLines(source: string, lines: FeatureCollection, colour: string): void {
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
  useLayers(
    source,
    lines,
    [
      {
        id: `${source}-saum`,
        type: 'line',
        layout,
        paint: { 'line-color': '#ffffff', 'line-width': lineWidth(6), 'line-opacity': 0.8 },
      },
      {
        id: source,
        type: 'line',
        layout,
        paint: { 'line-color': colour, 'line-width': lineWidth(3.5) },
      },
      {
        id: `${source}-name`,
        type: 'symbol',
        minzoom: 10,
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 13 },
        paint: labelPaint,
      },
    ],
    BELOW_LINES,
  );
}

function Borders({ id: level, colour }: ShownItem) {
  const { terrain } = useRound();
  const found = useBoard('districtsOf', [level]);
  const lines = useMemo(
    () =>
      collection(
        (found ?? []).map(({ border }) =>
          feature({ type: 'MultiLineString', coordinates: border }),
        ),
      ),
    [found],
  );
  const names = useMemo(
    () => collection((found ?? []).map(({ middle, name }) => point(middle, { name }))),
    [found],
  );
  const levels = [...terrain.adminLevels.keys()];
  const larger = levels.slice(0, levels.indexOf(level)).reverse();
  const smaller = levels.slice(levels.indexOf(level) + 1);
  const layer = (id: string) => `grenze-${id}`;
  // Grenzen fallen oft zusammen. Die der größeren Gebiete sind breiter und liegen darunter.
  useLayers(
    layer(level),
    lines,
    [
      {
        id: layer(level),
        type: 'line',
        layout: { 'line-join': 'round' },
        paint: { 'line-color': colour, 'line-width': lineWidth(2 + 1.5 * smaller.length) },
      },
    ],
    [...smaller.map(layer), ...BELOW_LINES],
  );
  // Wird der Platz knapp, gehen die Namen der größeren Gebiete vor. Sie liegen deshalb darüber.
  useLayers(
    `${layer(level)}-name`,
    names,
    [
      {
        id: `${layer(level)}-name`,
        type: 'symbol',
        layout: { 'text-field': ['get', 'name'], 'text-size': 14, 'text-max-width': 8 },
        paint: { ...labelPaint, 'text-color': colour },
      },
    ],
    [...larger.map((id) => `${layer(id)}-name`), 'haltestellen'],
  );
  return null;
}
