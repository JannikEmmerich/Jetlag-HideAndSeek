import {
  distance,
  type ImportJob,
  type Line,
  type LonLat,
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

/** Halte ohne Namen kommen zur nächsten Haltestelle derselben Linie in diesem Umkreis. */
const UNNAMED_RADIUS_M = 100;
/** Größer ist eine Haltestelle selten. Darüber gibt es einen Hinweis zum Prüfen. */
const SUSPICIOUS_SPAN_M = 900;
/** Näher beieinander sind es oft Schreibvarianten derselben Haltestelle. */
const SUSPICIOUS_GAP_M = 80;

export function buildTransit(raw: RawTransit, job: ImportJob, area: AreaIndex): TransitResult {
  const notes: Note[] = [];
  const routes = usedRoutes(raw.routes, job);
  const stops = stopsInUse(routes, raw.stops);
  const groups = groupStops(stops, raw.stopAreas, routes, job.sameNameRadiusM);

  const stationOf = new Map<OsmId, OsmId>();
  const drafts: { id: OsmId; name: string; members: RawStop[] }[] = [];
  let unnamed = 0;
  for (const group of groups) {
    if (!area.contains(mean(group.stops.map((s) => s.position)))) continue;
    const id = group.areas[0] ?? group.stops.map((s) => s.id).sort(byOsmId)[0];
    const name = stationName(group.areaNames, group.stops);
    if (name === null) unnamed++;
    drafts.push({ id, name: name ?? 'Haltestelle ohne Namen', members: group.stops });
    for (const stop of group.stops) stationOf.set(stop.id, id);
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
  if (unnamed > 0) {
    notes.push({
      kind: 'warning',
      text: `${unnamed === 1 ? 'Eine Haltestelle hat' : `${unnamed} Haltestellen haben`} in OSM keinen Namen. Du findest sie in der Liste unter „Haltestelle ohne Namen“.`,
    });
  }
  const wide = stations
    .map((s) => ({ name: s.name, span: spanOf(s.stops.map((p): LonLat => [p.lon, p.lat])) }))
    .filter((s) => s.span > SUSPICIOUS_SPAN_M);
  if (wide.length > 0) {
    notes.push({
      kind: 'warning',
      text: `Sehr ausgedehnte Haltestellen, bitte prüfen: ${wide
        .slice(0, 10)
        .map((s) => `${s.name} (${Math.round(s.span / 100) * 100} m)`)
        .join(', ')}${wide.length > 10 ? ' …' : ''}`,
    });
  }
  const twins = closePairs(stations);
  if (twins.length > 0) {
    notes.push({
      kind: 'info',
      text: `Weniger als ${SUSPICIOUS_GAP_M} m auseinander, vielleicht jeweils dieselbe Haltestelle: ${twins
        .slice(0, 10)
        .map(([a, b]) => `${a} / ${b}`)
        .join(', ')}${twins.length > 10 ? ' …' : ''}. Entferne bei Bedarf eine davon.`,
    });
  }
  return { lines: lines.map((l) => l.line), stations, notes };
}

function closePairs(stations: Station[]): [string, string][] {
  const centers = stations
    .map((s) => ({ name: s.name, position: mean(s.stops.map((p): LonLat => [p.lon, p.lat])) }))
    .sort((a, b) => a.position[1] - b.position[1]);
  const pairs: [string, string][] = [];
  const maxLat = SUSPICIOUS_GAP_M / 111_000;
  centers.forEach((a, i) => {
    for (let k = i + 1; k < centers.length; k++) {
      const b = centers[k];
      if (b.position[1] - a.position[1] > maxLat) break;
      if (distance(a.position, b.position) < SUSPICIOUS_GAP_M) {
        pairs.push(compareNames(a.name, b.name) <= 0 ? [a.name, b.name] : [b.name, a.name]);
      }
    }
  });
  return pairs.sort((a, b) => compareNames(a[0], b[0]));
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
  stops: RawStop[];
  /** Kennungen und Namen der enthaltenen stop_areas */
  areas: OsmId[];
  areaNames: string[];
}

function groupStops(
  stops: RawStop[],
  stopAreas: RawGroup[],
  routes: UsedRoute[],
  sameNameRadiusM: number,
): StopGroup[] {
  const index = new Map(stops.map((s, i) => [s.id, i]));
  const sets = new UnionFind(stops.length);

  // 1. Alles aus derselben stop_area gehört zusammen.
  const areasAt: { id: OsmId; name: string | undefined }[][] = stops.map(() => []);
  for (const area of [...stopAreas].sort((a, b) => a.id - b.id)) {
    const members = area.members.map((id) => index.get(id)).filter((i) => i !== undefined);
    for (const i of members) {
      sets.union(members[0], i);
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
        if (distance(stops[same[a]].position, stops[same[b]].position) <= sameNameRadiusM) {
          sets.union(same[a], same[b]);
        }
      }
    }
  }

  // 3. Namenlose Halte zur nächsten benannten Haltestelle derselben Linie.
  const named = new Set<number>();
  stops.forEach((stop, i) => {
    if (stop.tags.name || areasAt[i].some((a) => a.name)) named.add(sets.find(i));
  });
  const routesAt = new Map<OsmId, Set<number>>();
  for (const route of routes) {
    for (const { id } of route.stops) {
      const at = routesAt.get(id) ?? new Set();
      routesAt.set(id, at.add(route.id));
    }
  }
  const nameless = stops.map((_, i) => i).filter((i) => !named.has(sets.find(i)));
  for (const i of nameless) {
    const own = routesAt.get(stops[i].id)!;
    let best = -1;
    let bestDistance = UNNAMED_RADIUS_M;
    stops.forEach((other, k) => {
      if (Math.abs(other.position[1] - stops[i].position[1]) > 0.002) return;
      if (!named.has(sets.find(k)) || !shareAny(own, routesAt.get(other.id)!)) return;
      const d = distance(stops[i].position, other.position);
      if (d < bestDistance) {
        bestDistance = d;
        best = k;
      }
    });
    if (best >= 0) {
      sets.union(best, i);
      named.add(sets.find(best));
    }
  }

  const groups = new Map<number, StopGroup>();
  stops.forEach((stop, i) => {
    const root = sets.find(i);
    let group = groups.get(root);
    if (!group) groups.set(root, (group = { stops: [], areas: [], areaNames: [] }));
    group.stops.push(stop);
    for (const area of areasAt[i]) {
      if (!group.areas.includes(area.id)) group.areas.push(area.id);
      if (area.name) group.areaNames.push(area.name);
    }
  });
  for (const group of groups.values()) group.areas.sort(byOsmId);
  return [...groups.values()];
}

/** „Gleis 24“, „Steig B“ oder „3“ sind Namen von Bahnsteigen, nicht von Haltestellen. */
const PLATFORM_NAME = /^(gleise?|bahnsteig|bussteig|steig|platform|quai|bstg\.?)?\s*[\d/+\- ]*[a-z]?$/i;
/** Hinter dem Namen der Haltestelle, wie in „Untertürkheim, Bahnsteig 6“ oder „ZOB (Steig B)“ */
const PLATFORM_SUFFIX =
  /[\s,([]+(gleise?|bahnsteig|bussteig|steig|platform|quai|bstg\.?)\s*(\d+[a-z]?|[a-z])[)\]]?$/i;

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
 * Häufigster Name. Unterscheiden sich mehrere nur im Zusatz in Klammern, reicht der
 * gemeinsame Teil: aus „Europaplatz (U)“ und „Europaplatz (Karlstraße)“ wird „Europaplatz“.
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
  const [base, variants] = [...byBase].sort(
    (a, b) => b[1].length - a[1].length || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1),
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

export function mean(points: LonLat[]): LonLat {
  const sum = points.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

function spanOf(points: LonLat[]): number {
  let span = 0;
  for (let a = 0; a < points.length; a++) {
    for (let b = a + 1; b < points.length; b++) {
      span = Math.max(span, distance(points[a], points[b]));
    }
  }
  return span;
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

/** Relationen vor Wegen vor Knoten, dann nach Nummer */
export function byOsmId(a: OsmId, b: OsmId): number {
  return a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] < b[0] ? 1 : -1;
}
