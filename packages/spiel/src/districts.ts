import { pointInPolygon, type LonLat } from './geo.ts';
import type { AdminLevelInfo } from './region.ts';

export interface LocatedIn {
  /** Zum Beispiel „Gemeinde“ */
  level: string;
  name: string;
}

/** In welchem Stadtteil, welcher Gemeinde und so weiter ein Ort liegt, das Kleinste zuerst */
export function districtsAt(levels: AdminLevelInfo[], position: LonLat): LocatedIn[] {
  return [...levels].reverse().flatMap(({ name: level, areas }) => {
    const found = areas.find(({ area }) => area.some((part) => pointInPolygon(position, part)));
    return found ? [{ level, name: found.name }] : [];
  });
}
