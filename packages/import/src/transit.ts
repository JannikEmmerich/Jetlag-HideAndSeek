import {
  closePairs,
  compareNames,
  distance,
  meanOf,
  SAME_STATION_M,
  splitAtGaps,
  UNNAMED_STATION,
  type ImportJob,
  type Line,
  type LonLat,
  type Note,
  type Station,
} from '@app/spiel';
import type { AreaIndex } from './area.ts';
import type {
  NamedPoint,
  OsmId,
  RawGroup,
  RawRoute,
  RawStop,
  RawTransit,
  RouteStop,
} from './source.ts';
import { matchesFilter, type Tags } from './tagfilter.ts';
import { UnionFind } from './union-find.ts';

/**
 * Macht aus Bahnsteigen und Richtungshalten Haltestellen und aus Relationen Linien.
 */

export interface TransitResult {
  lines: Line[];
  stations: Station[];
  notes: Note[];
}

interface UsedRoute extends RawRoute {
  modes: string[];
  ref: string;
}

/**
 * Weiter liegen benachbarte Bahnsteige einer Haltestelle nicht auseinander. Von 5.500
 * stop_areas in Baden-Württemberg hat keine eine größere Lücke, außer es ist ein Fehler.
 */
const MAX_GAP_M = 500;
/** So kurz hintereinander hält keine Fahrt zweimal. Dann sind es zwei Namen für einen Halt. */
const SAME_TRIP_RADIUS_M = 15;
/** Halte ohne Namen kommen zur nächsten Haltestelle derselben Linie in diesem Umkreis … */
const UNNAMED_SAME_LINE_M = 100;
/** … oder zu irgendeiner, die noch näher liegt. */
const UNNAMED_ANY_LINE_M = 50;
/**
 * Fehlt der Name dann noch, zählt der nächste Bahnhof in diesem Umkreis, falls dort Züge
 * halten. Bei 12.000 Haltestellen in Deutschland passt er bis 150 m in 98 von 100 Fällen,
 * ab 250 m fast nie.
 */
export const STATION_NAME_M = 200;
/** Sonst zählt alles, was daneben einen Namen hat. Bei Bussen passt er weiter weg selten. */
const NEARBY_NAME_M = 25;

/** Eine Haltestelle, an deren Halten kein Name steht */
export interface UnnamedStation {
  stops: RawStop[];
  /** Hier halten Züge, nicht nur Trams oder Busse. */
  trains: boolean;
}

export function unnamedStations(
  raw: RawTransit,
  job: ImportJob,
  area: AreaIndex,
): UnnamedStation[] {
  const routes = usedRoutes(raw.routes, job);
  const trains = stopsOfTrains(routes);
  return groupStops(stopsInUse(routes, raw.stops), raw.stopAreas, routes, job.sameNameRadiusM)
    .filter(({ name, stops }) => name === null && area.contains(centreOf(stops)))
    .map(({ stops }) => ({ stops, trains: stops.some((s) => trains.has(s.id)) }));
}

/** Gibt namenlosen Haltestellen den Namen, der in OSM und auf der Karte daneben steht. */
export function withNearbyNames(
  raw: RawTransit,
  unnamed: UnnamedStation[],
  points: NamedPoint[],
): RawTransit {
  const usable = points
    .filter((p) => comparableName(p.name) !== null)
    .sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
  const stations = usable.filter((p) => p.station);
  const stops = new Map(raw.stops);
  for (const { stops: own, trains } of unnamed) {
    const nearest =
      (trains ? nearestPoint(stations, own, STATION_NAME_M) : null) ??
      nearestPoint(usable, own, NEARBY_NAME_M);
    if (!nearest) continue;
    for (const stop of own) {
      stops.set(stop.id, { ...stop, tags: { ...stop.tags, name: nearest.name } });
    }
  }
  return { ...raw, stops };
}

/** Der Punkt, der einem der Halte am nächsten ist. `points` geht von Süden nach Norden. */
function nearestPoint(points: NamedPoint[], stops: RawStop[], maxM: number): NamedPoint | null {
  let best: NamedPoint | null = null;
  let bestM = maxM;
  for (const { position } of stops) {
    const [south, north] = [-1, 1].map((side) => position[1] + (side * maxM) / 111_000);
    let from = 0;
    for (let to = points.length; from < to; ) {
      const middle = (from + to) >> 1;
      if (points[middle].position[1] < south) from = middle + 1;
      else to = middle;
    }
    for (let i = from; i < points.length && points[i].position[1] <= north; i++) {
      const metres = distance(position, points[i].position);
      if (metres > bestM || (metres === bestM && best)) continue;
      bestM = metres;
      best = points[i];
    }
  }
  return best;
}

export function buildTransit(raw: RawTransit, job: ImportJob, area: AreaIndex): TransitResult {
  const notes: Note[] = [];
  const routes = usedRoutes(raw.routes, job);
  const stops = stopsInUse(routes, raw.stops);
  const groups = groupStops(stops, raw.stopAreas, routes, job.sameNameRadiusM);

  const stationOf = new Map<OsmId, OsmId>();
  const drafts: { id: OsmId; name: string; members: RawStop[] }[] = [];
  for (const { id, name, stops: members } of groups) {
    if (!area.contains(centreOf(members))) continue;
    drafts.push({ id, name: name ?? UNNAMED_STATION, members });
    for (const stop of members) stationOf.set(stop.id, id);
  }

  const lines = buildLines(routes, raw.masters, stationOf);
  const linesAtStop = new Map<OsmId, Set<string>>();
  for (const { line, routes: own } of lines) {
    for (const route of own) {
      for (const { id } of route.stops) {
        if (!stationOf.has(id)) continue;
        const at = linesAtStop.get(id) ?? new Set();
        linesAtStop.set(id, at.add(line.id));
      }
    }
  }

  const stations = drafts
    .map(
      ({ id, name, members }): Station => ({
        id,
        name,
        stops: members
          .map((stop) => ({
            id: stop.id,
            ...otherName(stop, name),
            lon: stop.position[0],
            lat: stop.position[1],
            lines: [...(linesAtStop.get(stop.id) ?? [])],
          }))
          .sort((a, b) => byOsmId(a.id, b.id)),
      }),
    )
    .sort((a, b) => compareNames(a.name, b.name) || byOsmId(a.id, b.id));

  for (const id of job.selectedModes) {
    if (lines.some(({ line }) => line.modes.includes(id))) continue;
    const name = job.modes.find((m) => m.id === id)?.name ?? id;
    notes.push({ kind: 'warning', text: `${name}: Im Gebiet hält keine solche Linie.` });
  }
  return { lines: lines.map((l) => l.line), stations, notes };
}

/** Der eigene Name eines Bahnsteigs, wenn er zu einer anderen Haltestelle gehören könnte */
function otherName(stop: RawStop, station: string): { name?: string } {
  const own = comparableName(stop.tags.name);
  if (own === null || own === comparableName(station)) return {};
  return { name: stop.tags.name!.trim().slice(0, 300) };
}

function usedRoutes(routes: RawRoute[], job: ImportJob): UsedRoute[] {
  const result: UsedRoute[] = [];
  for (const route of routes) {
    // Geplante Linien fahren noch nicht.
    if (/^(proposed|planned|construction)$/.test(route.tags.state ?? '')) continue;
    const modes = job.modes.filter((m) => matchesFilter(m.filter, route.tags)).map((m) => m.id);
    if (modes.length === 0) continue;
    const ref = (route.tags.ref ?? route.tags.name ?? 'ohne Nummer').trim();
    result.push({ ...route, modes, ref });
  }
  return result;
}

function stopsInUse(routes: UsedRoute[], all: Map<OsmId, RawStop>): RawStop[] {
  const used = new Map<OsmId, RawStop>();
  for (const route of routes) {
    for (const { id } of route.stops) {
      const stop = all.get(id);
      if (stop) used.set(id, stop);
    }
  }
  return withoutPoleNumbers([...used.values()].sort((a, b) => byOsmId(a.id, b.id)));
}

/**
 * In Polen heißen die Steige einer Haltestelle „Wiatraczna 01“ bis „Wiatraczna 13“. Die
 * Null verrät, dass es keine Hausnummern sind.
 */
function withoutPoleNumbers(stops: RawStop[]): RawStop[] {
  const numbered = stops.map((s) => /^(.*\S)\s+(\d\d)$/.exec(s.tags.name?.trim() ?? ''));
  const names = new Set(numbered.flatMap((m) => (m?.[2].startsWith('0') ? m[1] : [])));
  return stops.map((stop, i) => {
    const name = numbered[i]?.[1];
    return name && names.has(name) ? { ...stop, tags: { ...stop.tags, name } } : stop;
  });
}

const TRAINS = new Set(['train', 'light_rail', 'subway']);

/** Halte, an denen eine Eisenbahn, S-Bahn oder U-Bahn hält */
function stopsOfTrains(routes: UsedRoute[]): Set<OsmId> {
  const trains = routes.filter((r) => TRAINS.has(r.tags.route));
  return new Set(trains.flatMap((r) => r.stops.map((s) => s.id)));
}

function centreOf(stops: RawStop[]): LonLat {
  return meanOf(stops.map((s) => s.position));
}

interface StopGroup {
  id: OsmId;
  /** null: In OSM steht kein Name. */
  name: string | null;
  stops: RawStop[];
}

/** Fasst Halte schrittweise zusammen, vom sichersten Merkmal zum schwächsten. */
function groupStops(
  stops: RawStop[],
  stopAreas: RawGroup[],
  routes: UsedRoute[],
  sameNameRadiusM: number,
): StopGroup[] {
  const index = new Map(stops.map((s, i) => [s.id, i]));
  const trains = stopsOfTrains(routes);
  const sets = new UnionFind(stops.length);
  const metres = (a: number, b: number) => distance(stops[a].position, stops[b].position);
  /** Schneller Vorfilter: Schon in Nord-Süd-Richtung zu weit weg? */
  const isFar = (a: number, b: number, radius: number) =>
    Math.abs(stops[a].position[1] - stops[b].position[1]) > radius / 111_000;

  // 1. Alles aus derselben stop_area gehört zusammen. Was weit abseits liegt, ist dort
  //    falsch eingetragen und geht seinen eigenen Weg.
  const areasAt: { id: OsmId; name: string | undefined }[][] = stops.map(() => []);
  for (const area of [...stopAreas].sort((a, b) => a.id - b.id)) {
    const members = [...new Set(area.members)]
      .map((id) => index.get(id))
      .filter((i) => i !== undefined);
    const name = comparableName(area.tags.name);
    const parts = splitAtGaps(members.map((i) => stops[i].position), MAX_GAP_M).map((part) => {
      const own = part.map((k) => members[k]);
      const matching = own.filter((i) => comparableName(stops[i].tags.name) === name).length;
      return { own, matching: name === null ? 0 : matching };
    });
    parts.sort((a, b) => b.matching - a.matching || b.own.length - a.own.length);
    for (const i of parts[0]?.own ?? []) {
      sets.union(parts[0].own[0], i);
      areasAt[i].push({ id: `r${area.id}`, name: area.tags.name });
    }
  }

  // 2. Gleiche Namen in der Nähe. Es zählen der Name des Halts und der seiner stop_area.
  const byName = new Map<string, number[]>();
  stops.forEach((stop, i) => {
    const names = [stop.tags.name, ...areasAt[i].map((a) => a.name)];
    for (const name of new Set(names.map(comparableName))) {
      if (!name) continue;
      const same = byName.get(name);
      if (same) same.push(i);
      else byName.set(name, [i]);
    }
  });
  for (const same of byName.values()) {
    for (let a = 0; a < same.length; a++) {
      for (let b = a + 1; b < same.length; b++) {
        if (sets.find(same[a]) === sets.find(same[b])) continue;
        if (metres(same[a], same[b]) <= sameNameRadiusM) sets.union(same[a], same[b]);
      }
    }
  }

  // 3. Halt und Bahnsteig derselben Fahrt, nur verschieden geschrieben
  for (const route of routes) {
    const own = [...new Set(route.stops.map((s) => s.id))].flatMap((id) => index.get(id) ?? []);
    own.forEach((a, i) => {
      for (let k = i + 1; k < own.length; k++) {
        const b = own[k];
        if (isFar(a, b, SAME_TRIP_RADIUS_M) || sets.find(a) === sets.find(b)) continue;
        if (metres(a, b) <= SAME_TRIP_RADIUS_M) sets.union(a, b);
      }
    });
  }

  // 4. Dicht beieinander und fast derselbe Name, oder ein Bahnhof und der Halt davor
  const named = collect(stops, areasAt, sets, trains).flatMap((group) => {
    const words = comparableName(group.name ?? undefined)?.split(' ');
    if (!words) return [];
    const isStation = group.stops.some((s) => trains.has(s.id));
    return [{ ...group, words, isStation, centre: centreOf(group.stops) }];
  });
  for (const { a, b } of closePairs(named, SAME_STATION_M)) {
    if (
      isShortForm(a.words, b.words) ||
      differInOneLetter(a.words, b.words) ||
      differInNumber(a.words, b.words) ||
      (a.isStation && atStation(b.words)) ||
      (b.isStation && atStation(a.words))
    ) {
      sets.union(a.first, b.first);
    }
  }

  // 5. Namenlose Halte zur nächsten benannten Haltestelle, sonst zueinander
  const hasName = new Set<number>();
  stops.forEach((stop, i) => {
    const names = [stop.tags.name, ...areasAt[i].map((a) => a.name)];
    if (names.some((name) => comparableName(name) !== null)) hasName.add(sets.find(i));
  });
  const routesAt = new Map<OsmId, Set<number>>();
  for (const route of routes) {
    for (const { id } of route.stops) {
      const at = routesAt.get(id) ?? new Set();
      routesAt.set(id, at.add(route.id));
    }
  }
  const nameless = stops.map((_, i) => i).filter((i) => !hasName.has(sets.find(i)));
  for (const i of nameless) {
    if (hasName.has(sets.find(i))) continue;
    const own = routesAt.get(stops[i].id)!;
    let best = -1;
    let bestRank = Infinity;
    stops.forEach((other, k) => {
      if (isFar(i, k, UNNAMED_SAME_LINE_M) || !hasName.has(sets.find(k))) return;
      const sameLine = shareAny(own, routesAt.get(other.id)!);
      const d = metres(i, k);
      if (d > (sameLine ? UNNAMED_SAME_LINE_M : UNNAMED_ANY_LINE_M)) return;
      const rank = sameLine ? d : d + UNNAMED_SAME_LINE_M;
      if (rank < bestRank) {
        bestRank = rank;
        best = k;
      }
    });
    if (best >= 0) {
      sets.union(best, i);
      hasName.add(sets.find(best));
    }
  }
  const left = nameless.filter((i) => !hasName.has(sets.find(i)));
  left.forEach((a, i) => {
    for (const b of left.slice(i + 1)) {
      if (!isFar(a, b, UNNAMED_ANY_LINE_M) && metres(a, b) <= UNNAMED_ANY_LINE_M) sets.union(a, b);
    }
  });

  return collect(stops, areasAt, sets, trains);
}

/** „Werderstraße“ und „Sinsheim Werderstraße“: Der eine Name steckt ganz im anderen. */
function isShortForm(a: string[], b: string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((word) => long.includes(word));
}

/**
 * „Stadtwerke“ und „Stadwerke“: In einem Wort fehlt ein Buchstabe. Ein anderer Buchstabe
 * reicht nicht, denn „Bergstraße“ und „Burgstraße“ gibt es oft beide.
 */
function differInOneLetter(a: string[], b: string[]): boolean {
  const [onlyA, ...restA] = a.filter((word) => !b.includes(word));
  const [onlyB, ...restB] = b.filter((word) => !a.includes(word));
  if (!onlyA || !onlyB || restA.length > 0 || restB.length > 0) return false;
  const [short, long] = onlyA.length < onlyB.length ? [onlyA, onlyB] : [onlyB, onlyA];
  if (long.length !== short.length + 1 || short.length < 6 || /\d/.test(long)) return false;
  let same = 0;
  while (same < short.length && short[same] === long[same]) same++;
  return short.slice(same) === long.slice(same + 1);
}

/** „Casale 25“ und „Casale 33“ sind Hausnummern, „Messe P1“ und „Messe P2“ Steige. */
function differInNumber(a: string[], b: string[]): boolean {
  const onlyA = a.filter((word) => !b.includes(word));
  const onlyB = b.filter((word) => !a.includes(word));
  if (onlyA.length !== 1 || onlyB.length !== 1 || a.length === 1) return false;
  return [...onlyA, ...onlyB].every((word) => /^\p{L}?\d+$/u.test(word));
}

/** Heißt „Bahnhof“, „Rohr Bahnhof“ oder „Westbahnhof“, aber nicht „Bahnhofstraße“ */
function atStation(words: string[]): boolean {
  return words.some((word) => word.endsWith('bahnhof'));
}

/**
 * Die Gruppen, wie sie gerade sind. `first` ist die Platznummer eines ihrer Halte. Wo Züge
 * halten, gilt der Name des Bahnhofs, denn der steht auch auf der Karte.
 */
function collect(
  stops: RawStop[],
  areasAt: { id: OsmId; name: string | undefined }[][],
  sets: UnionFind,
  trains: Set<OsmId>,
): (StopGroup & { first: number })[] {
  const groups = new Map<number, number[]>();
  stops.forEach((_, i) => {
    const root = sets.find(i);
    const same = groups.get(root);
    if (same) same.push(i);
    else groups.set(root, [i]);
  });
  return [...groups.values()].map((members) => {
    const own = members.map((i) => stops[i]);
    const areas = members.flatMap((i) => areasAt[i]);
    const ids = areas.length > 0 ? areas.map((a) => a.id) : own.map((s) => s.id);
    // Der Name jeder stop_area zählt einmal je Halt, damit die größere gewinnt.
    const nameOf = (from: number[]) =>
      stationName(
        from.flatMap((i) => areasAt[i].flatMap((a) => a.name ?? [])),
        from.map((i) => stops[i]),
        own,
      );
    return {
      first: members[0],
      id: ids.sort(byOsmId)[0],
      name: nameOf(members.filter((i) => trains.has(stops[i].id))) ?? nameOf(members),
      stops: own,
    };
  });
}

const PLATFORM_WORDS = [
  'gleise?|bahnsteige?|bussteige?|steig|bstg\\.?|pos\\.?|position',
  'platform|quai|(?:bus )?stop|stand|stance|laituri|peron|d[aá]rsena|(?<!gran )v[ií]a',
].join('|');
/** „Gleis 24“, „Steig B“ oder „3“ sind Namen von Bahnsteigen, nicht von Haltestellen. */
const PLATFORM_NAME = new RegExp(
  `^(?:(?:${PLATFORM_WORDS})(?!\\p{L}))?(?:[\\s\\d/+-]|und(?!\\p{L}))*[a-z]?$`,
  'iu',
);
/**
 * Hinter dem Namen der Haltestelle, wie in „Untertürkheim, Bahnsteig 6“ oder „ZOB (Steig B)“.
 * Nach dem Wort darf kein Buchstabe folgen: „Alte Steige“ ist kein „Alte, Steig E“.
 */
const PLATFORM = `(?:${PLATFORM_WORDS}|haltepunkt)(?!\\p{L})\\s*(?:\\d+[a-z]?|[a-z])`;
const PLATFORM_SUFFIX = new RegExp(
  // In „Plaza (Insel 2, Steig 5)“ bleibt die Klammer mit der Insel stehen.
  `[\\s,–-]*[([]${PLATFORM}[)\\]]?$|[\\s,–-]+${PLATFORM}(?=[)\\]]?$)`,
  'iu',
);

function withoutPlatform(name: string | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed || PLATFORM_NAME.test(trimmed)) return null;
  return trimmed.replace(PLATFORM_SUFFIX, '');
}

/**
 * Schreibweise zum Vergleichen, null bei Bahnsteignamen. Die Reihenfolge der Wörter
 * zählt nicht: „Bahnhof Hagsfeld“ und „Hagsfeld Bahnhof“ sind dieselbe Haltestelle.
 */
export function comparableName(name: string | undefined): string | null {
  const own = withoutPlatform(name);
  if (own === null) return null;
  const words = withoutSuffix(own)
    .toLowerCase()
    .replace(/straße|strasse|str\./g, 'str')
    .replace(/\s+str(?!\p{L})/gu, 'str')
    .replace(/(?<!\p{L})(h?)bh?f(?!\p{L})/gu, (_, main) => (main ? 'hauptbahnhof' : 'bahnhof'))
    .replace(/ß/g, 'ss')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.length > 0 ? words.sort().join(' ') : null;
}

/**
 * „Europaplatz (U)“ und „Europaplatz (Karlstraße)“ sind Teile derselben Haltestelle.
 * Verglichen wird ohne den Zusatz in Klammern.
 */
function withoutSuffix(name: string): string {
  const short = name.replace(/\s*\([^()]*\)\s*$/, '').trim();
  return short || name;
}

/**
 * Der Name kommt von der stop_area. Heißt sie nur „Bahnhof“ und einer der Halte in `all`
 * „Blankenloch Bahnhof“, gewinnt der genauere Name.
 */
export function stationName(
  areaNames: string[],
  stops: RawStop[],
  all: RawStop[] = stops,
): string | null {
  const known = (names: (string | undefined)[]) =>
    names.map(withoutPlatform).filter((name) => name !== null);
  const base = commonName(known(areaNames)) ?? commonName(known(stops.map((s) => s.tags.name)));
  if (base === null) return null;
  const longer = known(all.map((s) => s.tags.name)).filter(
    (name) => name.length > base.length && name.toLowerCase().endsWith(` ${base.toLowerCase()}`),
  );
  return commonName(longer) ?? base;
}

/**
 * Häufigster Name, bei Gleichstand lieber keine Abkürzung. Unterscheiden sich mehrere nur
 * im Zusatz in Klammern, reicht der gemeinsame Teil: aus „Europaplatz (U)“ und
 * „Europaplatz (Karlstraße)“ wird „Europaplatz“.
 */
function commonName(names: string[]): string | null {
  if (names.length === 0) return null;
  const byBase = new Map<string, string[]>();
  for (const name of names) {
    const base = withoutSuffix(name);
    const same = byBase.get(base);
    if (same) same.push(name);
    else byBase.set(base, [name]);
  }
  const short = (name: string) => Number(name.includes('.'));
  const [base, variants] = [...byBase].sort(
    (a, b) =>
      b[1].length - a[1].length ||
      short(a[0]) - short(b[0]) ||
      a[0].length - b[0].length ||
      (a[0] < b[0] ? -1 : 1),
  )[0];
  const different = new Set(variants);
  return different.size === 1 ? variants[0] : base;
}

interface LineDraft {
  line: Line;
  routes: UsedRoute[];
}

/**
 * Fasst Fahrtrichtungen und Laufwege zu Linien zusammen. Nummer und Verbund reichen
 * dafür nicht: Zwei verschiedene S6 fahren im Karlsruher Verkehrsverbund. Eindeutig
 * ist die Relation route_master, nur ohne sie zählen Nummer und Verbund.
 */
function buildLines(
  routes: UsedRoute[],
  masters: RawGroup[],
  stationOf: Map<OsmId, OsmId>,
): LineDraft[] {
  const ordered = [...routes].sort((a, b) => a.id - b.id);
  const masterOf = new Map<number, number>();
  const nameOf = new Map<number, string>();
  const byId = new Map(ordered.map((r) => [r.id, r]));
  for (const master of [...masters].sort((a, b) => a.id - b.id)) {
    const own = master.members.flatMap((member) => {
      const id = Number(member.slice(1));
      return (member.startsWith('r') && !masterOf.has(id) && byId.get(id)) || [];
    });
    for (const { id } of own) masterOf.set(id, master.id);
    for (const [id, name] of namesFromMaster(master.tags, own)) nameOf.set(id, name);
  }

  const byKey = new Map<string, UsedRoute[]>();
  const add = (key: string, route: UsedRoute) => {
    const same = byKey.get(key);
    if (same) same.push(route);
    else byKey.set(key, [route]);
  };
  // Ein route_master kann mehrere Nummern enthalten, zum Beispiel S3 und S4.
  for (const route of ordered) {
    const master = masterOf.get(route.id);
    const ref = nameOf.get(route.id) ?? route.ref;
    if (master !== undefined) add(`r${master}/${ref}`, { ...route, ref });
  }
  for (const route of ordered) {
    if (masterOf.has(route.id)) continue;
    const networks = networksOf(route.tags);
    const candidates = [...byKey].filter(
      ([, own]) =>
        own[0].ref === route.ref &&
        own.some((r) => networksOf(r.tags).some((n) => networks.includes(n))),
    );
    if (candidates.length === 1) candidates[0][1].push(route);
    else add(`${route.ref}/${networks.join(';') || route.tags.operator || '-'}`, route);
  }

  const shortNames = learnShortNames(routes);
  const drafts: LineDraft[] = [];
  for (const [key, own] of byKey) {
    const variants = own
      .map((route) => ({
        id: `r${route.id}`,
        from: route.tags.from?.trim() || null,
        to: route.tags.to?.trim() || null,
        stations: stationSequence(route.stops, stationOf),
      }))
      .filter((v) => v.stations.length > 0);
    if (variants.length === 0) continue;
    const networks = byFrequency(own.flatMap((r) => networksOf(r.tags))).map(
      (n) => shortNames.get(n) ?? n,
    );
    const ref = shownRef(own);
    drafts.push({
      routes: own,
      line: {
        id: key.slice(0, 200),
        ref,
        label: networks.length > 0 ? `${ref} (${networks.join(', ')})` : ref,
        networks,
        modes: [...new Set(own.flatMap((r) => r.modes))],
        colour: byFrequency(own.flatMap((r) => hexColour(r.tags.colour) ?? []))[0] ?? null,
        variants,
      },
    });
  }
  makeLabelsUnique(drafts);
  return drafts.sort((a, b) => compareNames(a.line.label, b.line.label));
}

/**
 * Wie die Fahrten heißen, deren Nummer nicht für die ganze Linie steht: Im Ausland haben
 * viele Züge gar keine, und in Lissabon hat jede Richtung ihre eigene, „U CIS-CSO“ und
 * „U CSO-CIS“. Dann gilt der Name des route_master, sonst wäre jede Richtung eine Linie.
 */
function namesFromMaster(master: Tags, routes: UsedRoute[]): Map<number, string> {
  const numbered = routes.filter((r) => r.tags.ref);
  const unnumbered = routes.filter((r) => !r.tags.ref);
  const name = (master.ref ?? master.name)?.trim();
  const renamed = name && isOneWayEach(numbered) ? routes : unnumbered;
  return new Map(renamed.map((r) => [r.id, name ?? unnumbered[0].ref]));
}

/** Mehrere Züge, und keine Nummer fährt hin und zurück? */
function isOneWayEach(routes: UsedRoute[]): boolean {
  const isBack = (a: UsedRoute, b: UsedRoute) =>
    a.ref === b.ref && a.tags.from === b.tags.to && a.tags.to === b.tags.from;
  return (
    new Set(routes.map((r) => r.ref)).size > 1 &&
    routes.every(({ tags }) => tags.route === 'train' && tags.from && tags.to) &&
    !routes.some((a) => routes.some((b) => isBack(a, b)))
  );
}

/**
 * Züge ohne Nummer heißen in OSM „ScotRail: Glasgow => Edinburgh“. Start und Ziel zeigt die
 * App ohnehin daneben, sonst stünden sie in jeder Frage doppelt.
 */
function shownRef(routes: UsedRoute[]): string {
  const [{ ref }] = routes;
  const hasEnds = routes.every(({ tags }) => tags.from && tags.to);
  return (hasEnds && /^(.+?)\s*:\s/.exec(ref)?.[1]) || ref;
}

/** Gleiche Anzeige bei verschiedenen Linien: Start und Ziel dazuschreiben. */
function makeLabelsUnique(drafts: LineDraft[]): void {
  const byLabel = new Map<string, LineDraft[]>();
  for (const draft of drafts) {
    const same = byLabel.get(draft.line.label);
    if (same) same.push(draft);
    else byLabel.set(draft.line.label, [draft]);
  }
  for (const same of byLabel.values()) {
    if (same.length < 2) continue;
    for (const { line } of same) {
      const longest = [...line.variants].sort((a, b) => b.stations.length - a.stations.length)[0];
      const ends = [longest.from, longest.to].filter(Boolean).join(' – ');
      line.label = ends ? `${line.label} ${ends}` : `${line.label} [${longest.id}]`;
    }
  }
}

function networksOf(tags: Tags): string[] {
  return splitList(tags.network);
}

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Lernt Abkürzungen wie „KVV“ aus den Linien. Bei mehreren Verbünden ist die Reihenfolge
 * in OSM nicht verlässlich, dort zählt nur, was nach Abzug der bekannten Paare eindeutig ist.
 */
function learnShortNames(routes: UsedRoute[]): Map<string, string> {
  const known = new Map<string, string>();
  const pairs = routes
    .map((r) => ({
      long: networksOf(r.tags),
      short: splitList(r.tags['network:short'] ?? r.tags['network:abbreviation']),
    }))
    .filter((p) => p.long.length > 0 && p.long.length === p.short.length)
    .sort((a, b) => a.long.length - b.long.length);
  for (const { long, short } of pairs) {
    const openLong = long.filter((n) => !known.has(n));
    const openShort = short.filter((s) => !long.some((n) => known.get(n) === s));
    if (openLong.length === 1 && openShort.length === 1) known.set(openLong[0], openShort[0]);
  }
  return known;
}

function hexColour(value: string | undefined): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value?.trim() ?? '');
  if (!match) return null;
  const hex = match[1].toLowerCase();
  return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`;
}

function byFrequency(values: string[]): string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || compareNames(a[0], b[0])).map(([v]) => v);
}

/**
 * Haltestellen einer Fahrt der Reihe nach, jede einmal. In OSM stehen Halt und Bahnsteig
 * mal abwechselnd, mal kommen erst alle Halte und dann alle Bahnsteige, und einzelne
 * Bahnsteige stehen an der falschen Stelle. Deshalb geben die Halte die Reihenfolge vor.
 * Bahnsteige ergänzen nur, was sonst fehlen würde.
 */
function stationSequence(stops: RouteStop[], stationOf: Map<OsmId, OsmId>): OsmId[] {
  const sequence = [
    ...new Set(stops.filter((s) => !s.platform).flatMap((s) => stationOf.get(s.id) ?? [])),
  ];
  let previous: OsmId | undefined;
  for (const stop of stops) {
    const station = stationOf.get(stop.id);
    if (!station) continue;
    if (!sequence.includes(station)) {
      sequence.splice(previous === undefined ? 0 : sequence.indexOf(previous) + 1, 0, station);
    }
    previous = station;
  }
  return sequence;
}

function shareAny<T>(a: Set<T>, b: Set<T>): boolean {
  for (const value of a) if (b.has(value)) return true;
  return false;
}

/** Relationen vor Wegen vor Knoten, dann nach Nummer */
export function byOsmId(a: OsmId, b: OsmId): number {
  return a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] < b[0] ? 1 : -1;
}
