import { union, type Geom } from 'polyclip-ts';
import { ringAreaM2, type MultiPolygonCoords } from '@app/spiel';
import type { AreaPart } from './parts.ts';

// Eigene Datei: Die Bibliothek dahinter braucht nur, wer ein Gebiet anlegt.

/** Kleinere Löcher entstehen nur dort, wo zwei Grenzen nicht genau aufeinanderliegen. */
const MIN_HOLE_M2 = 50_000;

/** Fasst alle Teile zu einer Fläche zusammen. Was sich überlappt, zählt nur einmal. */
export function mergeParts(parts: AreaPart[]): MultiPolygonCoords | null {
  if (parts.length === 0) return null;
  const [first, ...rest] = parts.map((p) => p.area);
  if (rest.length === 0) return first;
  const merged = union(first as Geom, ...(rest as Geom[])) as MultiPolygonCoords;
  return merged.map(([outer, ...holes]) => [
    outer,
    ...holes.filter((hole) => ringAreaM2(hole) >= MIN_HOLE_M2),
  ]);
}
