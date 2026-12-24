import {
  closePairs,
  compareNames,
  distance,
  meanOf,
  splitAtGaps,
  UNNAMED_STATION,
  type ImportJob,
  type Line,
  type Note,
  type Station,
} from '@app/spiel';
import type { AreaIndex } from './area.ts';
import type { OsmId, RawGroup, RawRoute, RawStop, RawTransit, RouteStop } from './source.ts';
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

export function buildTransit(raw: RawTransit, job: ImportJob, area: AreaIndex): TransitResult {
  const notes: Note[] = [];
  const routes = usedRoutes(raw.routes, job);
  const stops = stopsInUse(routes, raw.stops);
  const groups = groupStops(stops, raw.stopAreas, routes, job.sameNameRadiusM);

  const stationOf = new Map<OsmId, OsmId>();
  const drafts: { id: OsmId; name: string; members: RawStop[] }[] = [];
  for (const { id, name, stops: members } of groups) {
    if (!area.contains(meanOf(members.map((s) => s.position)))) continue;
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
  return [...used.values()].sort((a, b) => byOsmId(a.id, b.id));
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

  // 4. Derselbe Name, einmal mit und einmal ohne Ort: „Werderstraße“ und „Sinsheim Werderstraße“
  const named = collect(stops, areasAt, sets).flatMap((group) => {
    const words = comparableName(group.name ?? undefined)?.split(' ');
    return words ? [{ ...group, words, centre: meanOf(group.stops.map((s) => s.position)) }] : [];
  });
  for (const { a, b } of closePairs(named)) {
    const [short, long] = a.words.length <= b.words.length ? [a, b] : [b, a];
    if (short.words.every((word) => long.words.includes(word))) sets.union(a.first, b.first);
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

  return collect(stops, areasAt, sets);
}

/** Die Gruppen, wie sie gerade sind. `first` ist die Platznummer eines ihrer Halte. */
function collect(
  stops: RawStop[],
  areasAt: { id: OsmId; name: string | undefined }[][],
  sets: UnionFind,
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
    // Der Name jeder stop_area zählt einmal je Halt, damit die größere gewinnt.
    const areaNames = areas.flatMap((a) => a.name ?? []);
    const ids = areas.length > 0 ? areas.map((a) => a.id) : own.map((s) => s.id);
    return {
      first: members[0],
      id: ids.sort(byOsmId)[0],
      name: stationName(areaNames, own),
      stops: own,
    };
  });
}

const PLATFORM_WORDS = 'gleise?|bahnsteige?|bussteige?|steig|platform|quai|bstg\\.?|pos\\.?|position';
/** „Gleis 24“, „Steig B“ oder „3“ sind Namen von Bahnsteigen, nicht von Haltestellen. */
const PLATFORM_NAME = new RegExp(
  `^(?:(?:${PLATFORM_WORDS})(?!\\p{L}))?(?:[\\s\\d/+-]|und(?!\\p{L}))*[a-z]?$`,
  'iu',
);
/**
 * Hinter dem Namen der Haltestelle, wie in „Untertürkheim, Bahnsteig 6“ oder „ZOB (Steig B)“.
 * Nach dem Wort darf kein Buchstabe folgen: „Alte Steige“ ist kein „Alte, Steig E“.
 */
const PLATFORM_SUFFIX = new RegExp(
  `[\\s,([]+(?:${PLATFORM_WORDS}|haltepunkt)(?!\\p{L})\\s*(?:\\d+[a-z]?|[a-z])[)\\]]?$`,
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
 * Der Name kommt von der stop_area. Heißt sie nur „Bahnhof“ und ihre Halte
 * „Blankenloch Bahnhof“, gewinnt der genauere Name.
 */
export function stationName(areaNames: string[], stops: RawStop[]): string | null {
  const own = stops.map((s) => withoutPlatform(s.tags.name)).filter((n) => n !== null);
  const base =
    commonName(areaNames.map(withoutPlatform).filter((n) => n !== null)) ?? commonName(own);
  if (base === null) return null;
  const longer = own.filter(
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
  const masterOf = new Map<number, number>();
  for (const master of [...masters].sort((a, b) => a.id - b.id)) {
    for (const member of master.members) {
      const id = Number(member.slice(1));
      if (member.startsWith('r') && !masterOf.has(id)) masterOf.set(id, master.id);
    }
  }

  const byKey = new Map<string, UsedRoute[]>();
  const add = (key: string, route: UsedRoute) => {
    const same = byKey.get(key);
    if (same) same.push(route);
    else byKey.set(key, [route]);
  };
  const ordered = [...routes].sort((a, b) => a.id - b.id);
  // Ein route_master kann mehrere Nummern enthalten, zum Beispiel S3 und S4.
  for (const route of ordered) {
    const master = masterOf.get(route.id);
    if (master !== undefined) add(`r${master}/${route.ref}`, route);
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
    drafts.push({
      routes: own,
      line: {
        id: key.slice(0, 200),
        ref: own[0].ref,
        label: networks.length > 0 ? `${own[0].ref} (${networks.join(', ')})` : own[0].ref,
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
