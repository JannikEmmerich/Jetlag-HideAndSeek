import type { LonLat } from './geo.ts';
import type {
  AdminLevelInfo,
  Course,
  Line,
  Place,
  PlaceTypeInfo,
  Region,
  RegionEdits,
} from './region.ts';
import { editedTransit } from './stations.ts';

/** Wendet die Einstellungen des Hosts auf die Importdaten an. */

export function defaultEdits(region: Region): RegionEdits {
  return {
    modes: region.selectedModes,
    linesOff: [],
    stationsOff: [],
    placesOff: [],
    placeTypesOff: [],
    adminLevelsOff: [],
    placesOutside: true,
  };
}

/** Ein OSM-Objekt kann zu mehreren Ortstypen gehören, zum Beispiel Zoo und Freizeitpark. */
export function placeKey(place: { type: string; id: string }): string {
  return `${place.type}/${place.id}`;
}

/** false: liegt ganz im Umland */
export function touchesArea(place: Place | Course): boolean {
  return 'inside' in place ? place.inside : place.linesInside.length > 0;
}

/** Haltestelle, wie sie im Spiel zählt: nur mit Linien, die mitspielen. */
export interface ActiveStation {
  id: string;
  name: string;
  position: LonLat;
  lines: string[];
}

export function isLineActive(line: Line, edits: RegionEdits): boolean {
  return line.modes.some((m) => edits.modes.includes(m)) && !edits.linesOff.includes(line.id);
}

export function activeLineIds(region: Region, edits: RegionEdits): Set<string> {
  const off = new Set(edits.linesOff);
  const modes = new Set(edits.modes);
  return new Set(
    region.lines
      .filter((line) => !off.has(line.id) && line.modes.some((m) => modes.has(m)))
      .map((line) => line.id),
  );
}

/**
 * Alle Haltestellen mit mindestens einer aktiven Linie. Gestrichene sind mit
 * dabei, wenn `includeRemoved` gesetzt ist, damit der Host sie wieder findet.
 */
export function activeStations(
  region: Region,
  edits: RegionEdits,
  includeRemoved = false,
): ActiveStation[] {
  const lines = activeLineIds(region, edits);
  const removed = new Set(edits.stationsOff);
  const result: ActiveStation[] = [];
  for (const station of editedTransit(region, edits).stations) {
    if (!includeRemoved && removed.has(station.id)) continue;
    let sumLon = 0;
    let sumLat = 0;
    let count = 0;
    const served = new Set<string>();
    for (const stop of station.stops) {
      const active = stop.lines.filter((id) => lines.has(id));
      if (active.length === 0) continue;
      for (const id of active) served.add(id);
      sumLon += stop.lon;
      sumLat += stop.lat;
      count++;
    }
    if (count === 0) continue;
    result.push({
      id: station.id,
      name: station.name,
      position: [sumLon / count, sumLat / count],
      lines: [...served],
    });
  }
  return result;
}

export function activePlaceTypes(region: Region, edits: RegionEdits): PlaceTypeInfo[] {
  return region.placeTypes.filter((t) => !edits.placeTypesOff.includes(t.id));
}

export function activePlaces(region: Region, edits: RegionEdits): Place[] {
  const removed = new Set(edits.placesOff);
  const typesOff = new Set(edits.placeTypesOff);
  return region.places.filter(
    (p) =>
      !typesOff.has(p.type) && !removed.has(placeKey(p)) && (p.inside || edits.placesOutside),
  );
}

/** Verlauf, wie er im Spiel zählt: ohne Umland nur die Stücke im Gebiet. */
export interface ActiveCourse {
  id: string;
  type: string;
  name: string | null;
  lines: LonLat[][];
}

export function activeCourses(region: Region, edits: RegionEdits): ActiveCourse[] {
  const removed = new Set(edits.placesOff);
  const typesOff = new Set(edits.placeTypesOff);
  return region.courses.flatMap((course) => {
    if (typesOff.has(course.type) || removed.has(placeKey(course))) return [];
    const { id, type, name, linesInside, linesOutside } = course;
    const lines = edits.placesOutside ? [...linesInside, ...linesOutside] : linesInside;
    return lines.length > 0 ? [{ id, type, name, lines }] : [];
  });
}

export function activeAdminLevels(region: Region, edits: RegionEdits): AdminLevelInfo[] {
  return region.adminLevels.filter((a) => !edits.adminLevelsOff.includes(a.id));
}
