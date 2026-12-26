import { distance, extentM, splitAtGaps, type LonLat } from './geo.ts';
import type { Region, RegionEdits, Station } from './region.ts';
import { activeLineIds } from './selection.ts';
import {
  centreOf,
  compareNames,
  editedTransit,
  positionOf,
  UNNAMED_STATION,
  type Stop,
} from './stations.ts';

/** Findet Haltestellen, hinter denen ein Fehler in OpenStreetMap stecken könnte. */

/** Weiter ausgedehnt ist keine Haltestelle. */
export const WIDE_STATION_M = 600;
/** So nah beieinander können zwei Einträge noch dieselbe Haltestelle sein. */
export const SAME_STATION_M = 80;
/** Mit verschiedenen Namen sind es darüber fast immer zwei Haltestellen. */
export const CLOSE_STATIONS_M = 40;

/** Warum sich der Host eine Haltestelle ansehen sollte */
export type StationProblem = { station: string } & (
  | { kind: 'wide'; extentM: number }
  | { kind: 'unnamed' }
  | { kind: 'close'; other: string; distanceM: number }
);

/**
 * Auffällige Haltestellen, die schlimmsten zuerst. Es zählt nur, was mitspielt. Ein Paar
 * steht einmal darin: unter der Haltestelle ohne Namen, sonst unter der kleineren.
 */
export function stationProblems(region: Region, edits: RegionEdits): StationProblem[] {
  const lines = activeLineIds(region, edits);
  const off = new Set(edits.stationsOff);
  const checked = new Set(edits.stationsChecked);

  const wide: Extract<StationProblem, { kind: 'wide' }>[] = [];
  const unnamed: StationProblem[] = [];
  const active: { station: Station; centre: LonLat; stops: number }[] = [];
  for (const station of editedTransit(region, edits).stations) {
    if (off.has(station.id)) continue;
    const stops = station.stops.filter((s) => s.lines.some((id) => lines.has(id)));
    if (stops.length === 0) continue;
    active.push({ station, centre: centreOf(stops), stops: stops.length });
    if (checked.has(station.id)) continue;
    const extent = extentM(stops.map(positionOf));
    if (extent > WIDE_STATION_M) wide.push({ station: station.id, kind: 'wide', extentM: extent });
    if (station.name === UNNAMED_STATION) unnamed.push({ station: station.id, kind: 'unnamed' });
  }

  const close = closePairs(active, SAME_STATION_M).flatMap(({ a, b, distanceM }): StationProblem[] => {
    if (checked.has(a.station.id) || checked.has(b.station.id)) return [];
    const bothNamed = [a, b].every(({ station }) => station.name !== UNNAMED_STATION);
    if (bothNamed && distanceM >= CLOSE_STATIONS_M) return [];
    const [station, other] = [a, b].sort(
      (x, y) =>
        Number(y.station.name === UNNAMED_STATION) - Number(x.station.name === UNNAMED_STATION) ||
        x.stops - y.stops ||
        compareNames(x.station.name, y.station.name),
    );
    return [{ station: station.station.id, kind: 'close', other: other.station.id, distanceM }];
  });
  return [...wide.sort((a, b) => b.extentM - a.extentM), ...unnamed, ...close];
}

/** Paare, deren Mittelpunkte keine `maxM` Meter auseinanderliegen, die engsten zuerst */
export function closePairs<T extends { centre: LonLat }>(
  items: T[],
  maxM: number,
): { a: T; b: T; distanceM: number }[] {
  const sorted = [...items].sort((a, b) => a.centre[1] - b.centre[1]);
  const maxLat = maxM / 111_000;
  const pairs: { a: T; b: T; distanceM: number }[] = [];
  sorted.forEach((a, i) => {
    for (let k = i + 1; k < sorted.length; k++) {
      const b = sorted[k];
      if (b.centre[1] - a.centre[1] > maxLat) break;
      const distanceM = distance(a.centre, b.centre);
      if (distanceM < maxM) pairs.push({ a, b, distanceM });
    }
  });
  return pairs.sort((x, y) => x.distanceM - y.distanceM);
}

/**
 * Vorschlag zum Aufteilen: die Bahnsteige jenseits der größten Lücke. Der Name bleibt bei
 * dem Teil, zu dem er in OSM passt, sonst beim größeren.
 */
export function suggestedSplit(station: Station): string[] {
  const parts = splitAtGaps(station.stops.map(positionOf)).map((part) =>
    part.map((i) => station.stops[i]),
  );
  if (parts.length < 2) return [];
  const sameName = (stops: Stop[]) => stops.filter((s) => s.name === undefined).length;
  parts.sort((a, b) => sameName(b) - sameName(a) || b.length - a.length);
  return parts[1].map((s) => s.id);
}
