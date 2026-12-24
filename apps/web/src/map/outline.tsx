import { useMemo } from 'react';
import { bboxOfArea, everythingBut, type MultiPolygonCoords } from '@app/spiel';
import { collection, polygons, useLayers } from './layers.ts';
import { FlyTo } from './map-view.tsx';

const EMPTY = collection([]);

interface OutlineProps {
  area: MultiPolygonCoords | null;
  /** Bewegt die Karte zum Gebiet. */
  fit?: boolean;
  /** Dunkelt die Umgebung ab. */
  shade?: boolean;
}

/** Umriss des Spielgebiets */
export function Outline({ area, fit = false, shade = true }: OutlineProps) {
  const outside = useMemo(
    () => (area && shade ? collection([polygons(everythingBut(area))]) : EMPTY),
    [area, shade],
  );
  const border = useMemo(() => (area ? collection([polygons(area)]) : EMPTY), [area]);
  const bbox = useMemo(() => (fit && area ? bboxOfArea(area) : null), [fit, area]);

  useLayers('gebiet-aussen', outside, [
    {
      id: 'gebiet-aussen',
      type: 'fill',
      paint: { 'fill-color': '#0d1f1d', 'fill-opacity': 0.28 },
    },
  ]);
  useLayers('gebiet', border, [
    {
      id: 'gebiet-rand',
      type: 'line',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': '#0b5c58', 'line-width': 3 },
    },
  ]);

  return <FlyTo bbox={bbox} />;
}
