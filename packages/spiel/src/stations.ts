import { distance, meanOf, type LonLat } from './geo.ts';
import type { Line, Region, RegionEdits, Station } from './region.ts';

/**
 * Nachbessern der Haltestellen: umbenennen, zusammenlegen, aufteilen. Die Importdaten
 * bleiben unverändert. Gemerkt wird nur, welcher Bahnsteig zu einer anderen Haltestelle
 * gehört als beim Import und wie sie heißt. So lässt sich alles wieder zurücknehmen.
 */

/** So heißt eine Haltestelle, für die in OSM kein Name steht. */
export const UNNAMED_STATION = 'Haltestelle ohne Namen';

/** Bahnsteig oder Halt einer Richtung */
export type Stop = Station['stops'][number];

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

export function positionOf(stop: Stop): LonLat {
  return [stop.lon, stop.lat];
}

export function centreOf(stops: Stop[]): LonLat {
  return meanOf(stops.map(positionOf));
}

export type StationEdits = Pick<RegionEdits, 'stationNames' | 'stopsMoved'>;

export interface EditedTransit {
  stations: Station[];
  lines: Line[];
}

/** Haltestellen und Linien, wie sie nach den Änderungen des Hosts aussehen */
export function editedTransit(region: Region, edits: StationEdits): EditedTransit {
  const { stationNames: names = {}, stopsMoved: moved = {} } = edits;
  if (Object.keys(names).length === 0 && Object.keys(moved).length === 0) return region;

  const imported = new Map(region.stations.map((s) => [s.id, s]));
  const stopsOf = new Map<string, Stop[]>();
  /** Haltestellen, die Bahnsteige abgegeben oder bekommen haben */
  const touched = new Set<string>();
  /** Wohin die Bahnsteige einer Haltestelle gekommen sind, die welche abgegeben hat */
  const heirs = new Map<string, Map<string, Stop[]>>();
  for (const station of region.stations) {
    const own = new Map<string, Stop[]>();
    for (const stop of station.stops) {
      const to = moved[stop.id] ?? station.id;
      append(stopsOf, to, stop);
      append(own, to, stop);
      if (to !== station.id) touched.add(to).add(station.id);
    }
    if (own.size > 1 || !own.has(station.id)) heirs.set(station.id, own);
  }

  const stations = [...stopsOf]
    .map(([id, stops]): Station => {
      const old = imported.get(id);
      const name = names[id] ?? old?.name ?? UNNAMED_STATION;
      return old && old.name === name && !touched.has(id) ? old : { id, name, stops };
    })
    .sort((a, b) => compareNames(a.name, b.name));

  const byId = new Map(stations.map((s) => [s.id, s]));
  const centreAt = (id: string) => centreOf(byId.get(id)!.stops);
  const lines = region.lines.map((line): Line => {
    if (!line.variants.some((v) => v.stations.some((id) => heirs.has(id)))) return line;
    const variants = line.variants.map((v) => ({
      ...v,
      stations: reroute(line.id, v.stations, heirs, centreAt),
    }));
    return { ...line, variants };
  });
  return { stations, lines };
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * Überträgt die Haltestellen einer Fahrt auf die neue Aufteilung. Hält die Linie danach an
 * mehreren Teilen, kommt jeder dorthin, wo er den kleinsten Umweg macht.
 */
function reroute(
  line: string,
  stations: string[],
  heirs: Map<string, Map<string, Stop[]>>,
  centreAt: (station: string) => LonLat,
): string[] {
  const sequence: string[] = [];
  const open = new Map<string, LonLat>();
  for (const id of stations) {
    const parts = heirs.get(id);
    if (!parts) {
      sequence.push(id);
      continue;
    }
    const served = [...parts].flatMap(([part, stops]) => {
      const own = stops.filter((s) => s.lines.includes(line));
      return own.length > 0 ? [{ part, centre: centreOf(own) }] : [];
    });
    if (served.length === 1) sequence.push(served[0].part);
    else for (const { part, centre } of served) open.set(part, centre);
  }

  const result = [...new Set(sequence)];
  for (const [part, centre] of open) {
    if (result.includes(part)) continue;
    const toPart = result.map((id) => distance(centreAt(id), centre));
    let best = 0;
    let bestDetour = Infinity;
    for (let i = 0; i <= result.length; i++) {
      const between =
        i > 0 && i < result.length ? distance(centreAt(result[i - 1]), centreAt(result[i])) : 0;
      const detour = (toPart[i - 1] ?? 0) + (toPart[i] ?? 0) - between;
      // Bei Gleichstand hinten, dann bleibt die Reihenfolge der Bahnsteige.
      if (detour <= bestDetour) {
        bestDetour = detour;
        best = i;
      }
    }
    result.splice(best, 0, part);
  }
  return result;
}

/** Hängt Bahnsteige an eine andere Haltestelle, mit `null` an eine neue. */
export function moveStops(
  region: Region,
  edits: RegionEdits,
  stops: string[],
  to: string | null,
  name?: string,
): { edits: RegionEdits; station: string } {
  const { stations } = editedTransit(region, edits);
  const station = to ?? freeId(new Set(stations.map((s) => s.id)));
  const moving = new Set(stops);
  const stopsMoved = { ...edits.stopsMoved };
  for (const { id: home, stops: own } of region.stations) {
    for (const { id } of own) {
      if (!moving.has(id)) continue;
      if (home === station) delete stopsMoved[id];
      else stopsMoved[id] = station;
    }
  }
  // Wer Bahnsteige abgibt oder bekommt, sieht danach anders aus und zählt nicht mehr als geprüft.
  const changed = new Set([station]);
  for (const { id, stops: own } of stations) if (own.some((s) => moving.has(s.id))) changed.add(id);
  const next: RegionEdits = {
    ...edits,
    stopsMoved,
    stationNames: { ...edits.stationNames, ...(name !== undefined && { [station]: name.trim() }) },
    stationsChecked: edits.stationsChecked?.filter((id) => !changed.has(id)),
  };
  return { edits: tidy(region, next), station };
}

/**
 * Legt eine Haltestelle zu einer anderen, deren Name bleibt. Die gemeinsame spielt mit,
 * wenn eine der beiden mitgespielt hat.
 */
export function mergeStations(
  region: Region,
  edits: RegionEdits,
  from: string,
  into: string,
): RegionEdits {
  const stops = editedTransit(region, edits).stations.find((s) => s.id === from)?.stops ?? [];
  const merged = moveStops(region, edits, stops.map((s) => s.id), into).edits;
  const off = edits.stationsOff;
  if (off.includes(from) && off.includes(into)) return merged;
  return { ...merged, stationsOff: merged.stationsOff.filter((id) => id !== into) };
}

export function renameStation(
  region: Region,
  edits: RegionEdits,
  id: string,
  name: string,
): RegionEdits {
  return tidy(region, { ...edits, stationNames: { ...edits.stationNames, [id]: name.trim() } });
}

/** Haltestellen, an denen der Host etwas nachgebessert hat */
export function editedStationIds(region: Region, edits: StationEdits): Set<string> {
  const { stationNames = {}, stopsMoved = {} } = edits;
  const ids = new Set([...Object.keys(stationNames), ...Object.values(stopsMoved)]);
  for (const station of region.stations) {
    if (station.stops.some((stop) => stopsMoved[stop.id] !== undefined)) ids.add(station.id);
  }
  return ids;
}

/** Stellt den Stand vom Import wieder her, auch für die Bahnsteige, die sie abgegeben hat. */
export function resetStation(region: Region, edits: RegionEdits, id: string): RegionEdits {
  const stopsMoved = { ...edits.stopsMoved };
  const changed = new Set([id]);
  for (const station of region.stations) {
    for (const stop of station.stops) {
      const at = stopsMoved[stop.id];
      if (at === undefined || (station.id !== id && at !== id)) continue;
      changed.add(at).add(station.id);
      delete stopsMoved[stop.id];
    }
  }
  const { [id]: _name, ...stationNames } = edits.stationNames ?? {};
  return tidy(region, {
    ...edits,
    stopsMoved,
    stationNames,
    stationsChecked: edits.stationsChecked?.filter((other) => !changed.has(other)),
  });
}

/** „Passt so“: Die Haltestelle gilt als geprüft, oder doch wieder nicht. */
export function markChecked(edits: RegionEdits, id: string, checked: boolean): RegionEdits {
  const rest = (edits.stationsChecked ?? []).filter((other) => other !== id);
  return withoutEmpty({ ...edits, stationsChecked: checked ? [...rest, id] : rest });
}

function freeId(taken: Set<string>): string {
  for (let n = 1; ; n++) if (!taken.has(`x${n}`)) return `x${n}`;
}

/** Entfernt Einträge für Haltestellen, die es nicht mehr gibt, und Namen, die nichts ändern. */
function tidy(region: Region, edits: RegionEdits): RegionEdits {
  const existing = new Set(editedTransit(region, edits).stations.map((s) => s.id));
  const imported = new Map(region.stations.map((s) => [s.id, s.name]));
  return withoutEmpty({
    ...edits,
    stationsOff: edits.stationsOff.filter((id) => existing.has(id)),
    stationNames: Object.fromEntries(
      Object.entries(edits.stationNames ?? {}).filter(
        ([id, name]) => existing.has(id) && name !== '' && name !== imported.get(id),
      ),
    ),
    stationsChecked: edits.stationsChecked?.filter((id) => existing.has(id)),
  });
}

/** Ohne Änderungen fehlen die Felder ganz, dann sind die Einstellungen dieselben wie vorher. */
function withoutEmpty(edits: RegionEdits): RegionEdits {
  const { stationNames, stopsMoved, stationsChecked, ...rest } = edits;
  return {
    ...rest,
    ...(stationNames && Object.keys(stationNames).length > 0 && { stationNames }),
    ...(stopsMoved && Object.keys(stopsMoved).length > 0 && { stopsMoved }),
    ...(stationsChecked && stationsChecked.length > 0 && { stationsChecked }),
  };
}
