import { useMemo } from 'react';
import { bboxOfArea, type MultiPolygonCoords } from '@app/spiel';
import { collection, outsideOf, polygons, useLayers } from './layers.ts';
import { FlyTo } from './map-view.tsx';

const EMPTY = collection([]);

/** Umriss des Spielgebiets, die Umgebung ist abgedunkelt. */
export function Outline({ area, fit = false }: { area: MultiPolygonCoords | null; fit?: boolean }) {
  const outside = useMemo(() => (area ? collection([outsideOf(area)]) : EMPTY), [area]);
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
