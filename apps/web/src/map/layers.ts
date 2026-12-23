import { useEffect } from 'react';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { GeoJSONSource, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import type { LonLat, MultiPolygonCoords } from '@app/spiel';
import { isAlive, labelFont, useMap } from './map-view.tsx';

/** Hilfen für eigene Ebenen über der Hintergrundkarte */

export type Properties = Record<string, string | number | boolean>;
type OwnLayer = LayerSpecification extends infer L ? (L extends { source: string } ? Omit<L, 'source'> : never) : never;

export function collection(features: Feature[]): FeatureCollection {
  return { type: 'FeatureCollection', features };
}

export function feature(geometry: Geometry, properties: Properties = {}): Feature {
  return { type: 'Feature', geometry, properties };
}

export function point(position: LonLat, properties?: Properties): Feature {
  return feature({ type: 'Point', coordinates: position }, properties);
}

export function polygons(area: MultiPolygonCoords, properties?: Properties): Feature {
  return feature({ type: 'MultiPolygon', coordinates: area }, properties);
}

/** Alles außerhalb des Gebiets, zum Abdunkeln */
export function outsideOf(area: MultiPolygonCoords): Feature {
  const world: LonLat[] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  return polygons([
    [world, ...area.map(([outer]) => outer)],
    ...area.flatMap(([, ...holes]) => holes.map((hole) => [hole])),
  ]);
}

/**
 * Legt eine Quelle mit ihren Ebenen an und hält die Daten aktuell. Reihenfolge und
 * Aussehen der Ebenen stehen beim ersten Anzeigen fest.
 */
export function useLayers(source: string, data: FeatureCollection, layers: OwnLayer[]): void {
  const map = useMap();
  useEffect(() => {
    map.addSource(source, { type: 'geojson', data: collection([]) });
    const font = labelFont(map);
    const usable = layers.filter((l) => l.type !== 'symbol' || font);
    for (const layer of usable) {
      const layout = layer.type === 'symbol' ? { 'text-font': font!, ...layer.layout } : layer.layout;
      map.addLayer({ ...layer, source, ...(layout && { layout }) } as LayerSpecification);
    }
    return () => {
      if (!isAlive(map)) return;
      for (const layer of usable) map.removeLayer(layer.id);
      map.removeSource(source);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, source]);
  useEffect(() => {
    (map.getSource(source) as GeoJSONSource).setData(data);
  }, [map, source, data]);
}

/** Findet beim Tippen das nächste eigene Objekt, auch wenn der Finger knapp danebenliegt. */
export function nearestFeature(
  map: MapLibreMap,
  at: { x: number; y: number },
  layers: string[],
  tolerance = 16,
): Properties | null {
  const hits = map.queryRenderedFeatures(
    [
      [at.x - tolerance, at.y - tolerance],
      [at.x + tolerance, at.y + tolerance],
    ],
    { layers: layers.filter((id) => map.getLayer(id)) },
  );
  let best: Properties | null = null;
  let bestDistance = Infinity;
  for (const hit of hits) {
    if (hit.geometry.type !== 'Point') continue;
    const [lon, lat] = hit.geometry.coordinates;
    const p = map.project([lon, lat]);
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = hit.properties as Properties;
    }
  }
  return best;
}
