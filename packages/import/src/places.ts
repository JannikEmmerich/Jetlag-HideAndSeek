import {
  bboxCenter,
  bboxesOverlap,
  compareNames,
  densify,
  EARTH_RADIUS_M,
  expandBbox,
  extendBbox,
  emptyBbox,
  roundLonLat,
  simplifyLine,
  toVec,
  type Bbox,
  type Course,
  type LonLat,
  type Note,
  type Place,
  type PlaceTypeConfig,
  type PlaceTypeInfo,
} from '@app/spiel';
import { AreaIndex } from './area.ts';
import type { OsmSource, RawPlace } from './source.ts';
import { matchesFilter } from './tagfilter.ts';
import { byOsmId, comparableName } from './transit.ts';
import { UnionFind } from './union-find.ts';

/**
 * Lädt Orte mit Puffer um das Spielgebiet und prüft, ob der Puffer reicht.
 *
 * Für „nächster Ort“-Fragen muss von jedem Punkt aus der wirklich nächste Ort bekannt
 * sein. Ist der nächste geladene Ort höchstens d entfernt, reicht ein Puffer von d.
 * Zonen ragen über den Rand hinaus, deshalb kommt Spielraum dazu.
 */

export interface PlacesResult {
  placeTypes: PlaceTypeInfo[];
  places: Place[];
  courses: Course[];
  notes: Note[];
}

/** Weiter weg sucht der Import nicht. */
export const MAX_BUFFER_KM = 150;
/** Zonen ragen über den Rand, und Suchende stehen manchmal davor. So weit draußen stimmt alles. */
export const OUTSIDE_KM = 2;
/** Doppelt, denn von dort sind die geladenen Orte weiter weg und die nicht geladenen näher. */
const MARGIN_KM = 2 * OUTSIDE_KM;
/** Gleichnamige Orte desselben Typs in diesem Abstand sind meist ein Ort in mehreren Teilen. */
const SAME_PLACE_RADIUS_M = 300;
/**
 * Was so nah am Rand verläuft, zählt zum Gebiet. Grenzflüsse und Grenzen liegen
 * selten genau auf dem Umriss.
 */
const EDGE_M = 100;
const GRID_POINTS = 6000;

export async function importPlaces(
  source: OsmSource,
  types: PlaceTypeConfig[],
  area: AreaIndex,
  onReload: (types: PlaceTypeConfig[]) => void = () => {},
): Promise<PlacesResult> {
  if (types.length === 0) return { placeTypes: [], places: [], courses: [], notes: [] };

  const grid = area.grid(GRID_POINTS);
  const samples = toVectors([...grid.points, ...area.borderPoints(grid.spacingM)]);
  // Zwischen den Gitterpunkten kann der Abstand noch um dieses Stück wachsen.
  const slackKm = (1.21 * grid.spacingM) / 1000;

  interface State {
    type: PlaceTypeConfig;
    bufferKm: number;
    found: RawPlace[];
    maxDistanceKm: number | null;
  }

  const load = async (states: State[]): Promise<void> => {
    const raw = await source.loadPlaces(
      states.map((s) => ({
        filter: s.type.filter,
        bbox: expandBbox(area.bbox, s.bufferKm * 1000),
        withCourse: s.type.reference === 'course',
      })),
    );
    for (const state of states) {
      const limit = state.bufferKm * 1000;
      state.found = raw.filter(
        (place) =>
          matchesFilter(state.type.filter, place.tags) &&
          (state.type.reference === 'course'
            ? place.ways.length > 0
            : area.distanceTo(bboxCenter(place.bbox)) <= limit),
      );
      if (state.type.reference === 'course') {
        state.found = state.found
          .map((place) => ({ ...place, ways: cropWays(place.ways, area, limit) }))
          .filter((place) => place.ways.length > 0);
      }
      const targets =
        state.type.reference === 'course'
          ? state.found.flatMap((p) => p.ways.flatMap((w) => densify(w.line, 500)))
          : state.found.map((p) => bboxCenter(p.bbox));
      state.maxDistanceKm =
        targets.length > 0 ? farthestNearest(samples, toVectors(targets)) / 1000 + slackKm : null;
    }
  };

  const states: State[] = types.map((type) => ({
    type,
    bufferKm: Math.min(type.bufferKm, MAX_BUFFER_KM),
    found: [],
    maxDistanceKm: null,
  }));
  await load(states);

  const needed = (s: State) =>
    s.maxDistanceKm === null ? MAX_BUFFER_KM : Math.ceil(s.maxDistanceKm + MARGIN_KM);
  const tooSmall = states.filter((s) => s.bufferKm < Math.min(MAX_BUFFER_KM, needed(s)));
  if (tooSmall.length > 0) {
    onReload(tooSmall.map((s) => s.type));
    for (const s of tooSmall) s.bufferKm = Math.min(MAX_BUFFER_KM, needed(s));
    await load(tooSmall);
  }

  const coveredKm = source.coverageKm(area, Math.max(...states.map((s) => s.bufferKm)));
  const result: PlacesResult = { placeTypes: [], places: [], courses: [], notes: [] };
  const missing: string[] = [];
  const uncertain: string[] = [];
  let merged = 0;
  for (const { type, bufferKm, found, maxDistanceKm } of states) {
    const reliableKm = Math.min(bufferKm, coveredKm);
    const complete = maxDistanceKm !== null && maxDistanceKm + MARGIN_KM <= reliableKm;
    result.placeTypes.push({
      id: type.id,
      name: type.name,
      plural: type.plural,
      reference: type.reference,
      bufferKm: round1(reliableKm),
      maxDistanceKm: maxDistanceKm === null ? null : round1(maxDistanceKm),
      complete,
    });
    if (maxDistanceKm === null) missing.push(type.plural);
    else if (!complete) uncertain.push(type.plural);
    if (type.reference === 'course') {
      for (const course of buildCourses(type.id, found, area)) result.courses.push(course);
    } else {
      const { places, duplicates } = buildPlaces(type.id, found, area);
      for (const place of places) result.places.push(place);
      merged += duplicates;
    }
  }

  if (missing.length > 0) {
    const where =
      coveredKm < MAX_BUFFER_KM ? 'im geladenen Auszug' : `im Umkreis von ${MAX_BUFFER_KM} km`;
    result.notes.push({
      kind: 'info',
      text: `Nichts gefunden ${where}: ${missing.join(', ')}. Fragen danach bringen hier nichts.`,
    });
  }
  if (uncertain.length > 0) {
    const reach =
      coveredKm < 2
        ? 'endet etwa am Rand des Gebiets'
        : `reicht nur etwa ${Math.floor(coveredKm)} km über das Gebiet hinaus`;
    result.notes.push({
      kind: 'warning',
      text:
        coveredKm < MAX_BUFFER_KM
          ? `Der OSM-Auszug ${reach}. Bei diesen Ortstypen könnte am Rand ein näherer Ort fehlen: ${uncertain.join(', ')}. Nimm einen größeren Auszug, oder lass unter „Orte“ nur Orte im Gebiet zählen.`
          : `Bei diesen Ortstypen liegt der nächste Ort teils weiter als ${MAX_BUFFER_KM - MARGIN_KM} km entfernt, ein näherer könnte fehlen: ${uncertain.join(', ')}.`,
    });
  }
  if (merged > 0) {
    result.notes.push({
      kind: 'info',
      text: `${merged === 1 ? 'Ein Ort war' : `${merged} Orte waren`} in OSM mehrfach eingetragen (gleicher Name, höchstens ${SAME_PLACE_RADIUS_M} m entfernt) und ${merged === 1 ? 'wurde' : 'wurden'} zusammengefasst.`,
    });
  }
  return result;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function toVectors(points: LonLat[]): Float64Array {
  const vectors = new Float64Array(points.length * 3);
  points.forEach((p, i) => vectors.set(toVec(p), i * 3));
  return vectors;
}

/** Größter Abstand, den ein Punkt aus `from` zum nächsten Punkt aus `to` hat, in Metern */
export function farthestNearest(from: Float64Array, to: Float64Array): number {
  let worst = 1;
  // Punkte aus `from` folgen meist dicht aufeinander. Was dem letzten nah war, ist es auch dem
  // nächsten. Für ganz Deutschland spart das fast alle Vergleiche.
  let close = 0;
  for (let i = 0; i < from.length; i += 3) {
    const x = from[i];
    const y = from[i + 1];
    const z = from[i + 2];
    let nearest = x * to[close] + y * to[close + 1] + z * to[close + 2];
    // Näher als der bisher ungünstigste Punkt: Dieser hier ändert nichts mehr.
    for (let k = 0; k < to.length && nearest < worst; k += 3) {
      const cos = x * to[k] + y * to[k + 1] + z * to[k + 2];
      if (cos > nearest) {
        nearest = cos;
        close = k;
      }
    }
    if (nearest < worst) worst = nearest;
  }
  return EARTH_RADIUS_M * Math.acos(Math.max(-1, Math.min(1, worst)));
}

function bboxSize(bbox: Bbox): number {
  const cos = Math.cos((bbox[1] * Math.PI) / 180);
  return Math.hypot((bbox[2] - bbox[0]) * cos, bbox[3] - bbox[1]);
}

function buildPlaces(
  type: string,
  found: RawPlace[],
  area: AreaIndex,
): { places: Place[]; duplicates: number } {
  const sorted = [...found].sort((a, b) => byOsmId(a.id, b.id));
  const sets = groupByName(sorted, SAME_PLACE_RADIUS_M, (p) => {
    const [lon, lat] = bboxCenter(p.bbox);
    return [lon, lat, lon, lat];
  });
  const places = [...sets.values()].map((same): Place => {
    // Der größte Teil steht für den ganzen Ort, bei gleicher Größe die niedrigste Kennung.
    const main = same.reduce((a, b) => (bboxSize(b.bbox) > bboxSize(a.bbox) ? b : a));
    const position = roundLonLat(bboxCenter(main.bbox));
    return {
      id: main.id,
      type,
      name: main.tags.name?.trim() || null,
      lon: position[0],
      lat: position[1],
      inside: area.contains(position),
    };
  });
  places.sort((a, b) => compareNames(a.name ?? '\uffff', b.name ?? '\uffff') || byOsmId(a.id, b.id));
  return { places, duplicates: found.length - places.length };
}

/**
 * Gruppiert gleichnamige Objekte, deren Rechtecke höchstens `radiusM` auseinanderliegen.
 * Namenlose bleiben einzeln, außer `joinNameless` ist gesetzt.
 */
function groupByName<T extends { tags: Record<string, string> }>(
  items: T[],
  radiusM: number,
  boxOf: (item: T) => Bbox,
  joinNameless = false,
): Map<number, T[]> {
  const sets = new UnionFind(items.length);
  const byName = new Map<string, number[]>();
  items.forEach((item, i) => {
    const name = comparableName(item.tags.name) ?? '';
    if (!name && !joinNameless) return;
    const same = byName.get(name);
    if (same) same.push(i);
    else byName.set(name, [i]);
  });
  for (const same of byName.values()) {
    const boxes = same.map((i) => expandBbox(boxOf(items[i]), radiusM));
    for (let a = 0; a < same.length; a++) {
      for (let b = a + 1; b < same.length; b++) {
        if (bboxesOverlap(boxes[a], boxOf(items[same[b]]))) sets.union(same[a], same[b]);
      }
    }
  }
  const groups = new Map<number, T[]>();
  items.forEach((item, i) => {
    const root = sets.find(i);
    const group = groups.get(root);
    if (group) group.push(item);
    else groups.set(root, [item]);
  });
  return groups;
}

/** Behält nur die Teile, die höchstens `limitM` vom Gebiet entfernt sind. */
function cropWays(ways: RawPlace['ways'], area: AreaIndex, limitM: number): RawPlace['ways'] {
  const result: RawPlace['ways'] = [];
  for (const { id, line } of ways) {
    const near = line.map((p) => area.distanceTo(p) <= limitM);
    let start = -1;
    for (let i = 0; i <= line.length; i++) {
      if (i < line.length && near[i]) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        // Einen Punkt weiter, damit die Linie am Rand nicht zu früh endet.
        const part = line.slice(Math.max(0, start - 1), Math.min(line.length, i + 1));
        if (part.length >= 2) result.push({ id, line: part });
        start = -1;
      }
    }
  }
  return result;
}

const samePoint = (a: LonLat, b: LonLat) => a[0] === b[0] && a[1] === b[1];

/** Teilt eine Linie am Rand des Gebiets. Stücke innen und außen wechseln sich ab. */
function splitAtBorder(line: LonLat[], area: AreaIndex): { inside: boolean; line: LonLat[] }[] {
  const edgeM = Math.max(EDGE_M, 5 * area.toleranceM);
  const isInside = (p: LonLat) => area.contains(p) || area.distanceToBorder(p) <= edgeM;
  const points = densify(line, 250);
  let part = { inside: isInside(points[0]), line: [points[0]] };
  const parts = [part];
  for (let i = 1; i < points.length; i++) {
    const inside = isInside(points[i]);
    if (inside !== part.inside) {
      let [before, after] = [points[i - 1], points[i]];
      for (let k = 0; k < 8; k++) {
        const middle: LonLat = [(before[0] + after[0]) / 2, (before[1] + after[1]) / 2];
        if (isInside(middle) === inside) after = middle;
        else before = middle;
      }
      part.line.push(after);
      part = { inside, line: [after] };
      parts.push(part);
    }
    part.line.push(points[i]);
  }
  return parts;
}

function buildCourses(type: string, found: RawPlace[], area: AreaIndex): Course[] {
  const sorted = [...found].sort((a, b) => byOsmId(a.id, b.id));
  // Derselbe Weg gehört oft zu mehreren Objekten, zum Beispiel zur Grenze beider Länder.
  const seen = new Set<string>();
  const items = sorted
    .map((place) => {
      const linesInside: LonLat[][] = [];
      const linesOutside: LonLat[][] = [];
      const bbox = emptyBbox();
      for (const { id, line } of place.ways) {
        const key = `${id}/${line[0]}/${line.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const parts = splitAtBorder(line, area);
        for (const part of parts) {
          // Ein kleiner Teich wird hier zu einem Punkt, also zu zwei gleichen Enden. Er
          // bleibt. Nur leere Schnipsel, die beim Teilen entstehen, fallen weg.
          const simple = simplifyLine(part.line, area.toleranceM * 2).map(roundLonLat);
          const isEmpty = simple.length === 2 && samePoint(simple[0], simple[1]);
          if (simple.length < 2 || (isEmpty && parts.length > 1)) continue;
          (part.inside ? linesInside : linesOutside).push(simple);
          for (const p of simple) extendBbox(bbox, p);
        }
      }
      return { id: place.id, tags: place.tags, linesInside, linesOutside, bbox };
    })
    .filter((item) => item.linesInside.length + item.linesOutside.length > 0);
  const groups = groupByName(items, SAME_PLACE_RADIUS_M, (item) => item.bbox, true);
  return [...groups.values()]
    .map(
      (same): Course => ({
        id: same[0].id,
        type,
        name: same[0].tags.name?.trim() || null,
        linesInside: same.flatMap((item) => item.linesInside),
        linesOutside: same.flatMap((item) => item.linesOutside),
      }),
    )
    .sort(
      (a, b) => compareNames(a.name ?? '\uffff', b.name ?? '\uffff') || byOsmId(a.id, b.id),
    );
}
