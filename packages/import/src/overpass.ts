import { bboxCenter, emptyBbox, extendBbox, type Bbox, type LonLat, type TagFilter } from '@app/spiel';
import { ImportError } from './errors.ts';
import {
  stopsOfRoute,
  type OsmId,
  type OsmMember,
  type OsmSource,
  type PlaceRequest,
  type RawBoundary,
  type RawGroup,
  type RawPlace,
  type RawStop,
  type RawTransit,
} from './source.ts';
import { matchesFilter, ruleToOverpass, type Tags } from './tagfilter.ts';

/**
 * Overpass API als Quelle. Der ganze Import braucht drei bis vier Abfragen, die
 * nacheinander laufen. Bei Überlast wartet er, wie es die Betreiber verlangen.
 */

export interface OverpassOptions {
  endpoint: string;
  userAgent: string;
  signal?: AbortSignal;
  /** Wird aufgerufen, bevor der Import wartet, zum Beispiel weil „der Server überlastet ist“. */
  onWait?: (seconds: number, problem: string) => void;
  /** Wird danach aufgerufen, wenn der nächste Versuch beginnt. Der zweite hat die Nummer 2. */
  onRetry?: (attempt: number) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

interface Coordinate {
  lat: number;
  lon: number;
}

interface Element {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Tags;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  /** null: Punkt außerhalb des abgefragten Rechtecks */
  geometry?: (Coordinate | null)[];
  members?: { type: 'node' | 'way' | 'relation'; ref: number; role: string }[];
}

interface Response {
  elements: Element[];
  remark?: string;
  osm3s?: { timestamp_osm_base?: string };
}

const QUERY_TIMEOUT_S = 180;
/** Wartezeiten nach einer Ablehnung wegen Überlast. Danach gibt der Import auf. */
const RETRY_AFTER_S = [30, 60, 120];
const PREFIX = { node: 'n', way: 'w', relation: 'r' } as const;

export class OverpassSource implements OsmSource {
  readonly kind = 'overpass';
  readonly name: string;
  dataTime: string | null = null;
  private readonly options: OverpassOptions;

  constructor(options: OverpassOptions) {
    this.options = options;
    this.name = new URL(options.endpoint).host;
  }

  async loadTransit(modes: TagFilter[], bbox: Bbox): Promise<RawTransit> {
    const box = boxOf(bbox);
    const routes = modes.flatMap((m) =>
      m.any.map((rule) => `rel["type"="route"]${ruleToOverpass(rule)}${box};`),
    );
    const elements = await this.query(`(${routes.join('')})->.r;
.r out body qt;
rel(br.r)["type"="route_master"];
out body qt;
node(r.r)${box}->.n;
.n out body qt;
(way(r.r:"platform")${box};way(r.r:"platform_entry_only")${box};way(r.r:"platform_exit_only")${box};)->.w;
(rel(r.r:"platform")${box};rel(r.r:"platform_entry_only")${box};rel(r.r:"platform_exit_only")${box};)->.p;
(.w;.p;);
out tags bb qt;
(rel(bn.n)["public_transport"="stop_area"];rel(bw.w)["public_transport"="stop_area"];rel(br.p)["public_transport"="stop_area"];);
out body qt;`);

    const stops = new Map<OsmId, RawStop>();
    const groups = { master: [] as RawGroup[], area: [] as RawGroup[] };
    const routeElements: Element[] = [];
    for (const element of elements) {
      const tags = element.tags ?? {};
      const id = idOf(element);
      const position = centerOf(element);
      if (element.type === 'relation' && tags.type === 'route') routeElements.push(element);
      else if (tags.type === 'route_master') groups.master.push(groupOf(element));
      else if (tags.public_transport === 'stop_area') groups.area.push(groupOf(element));
      else if (position) stops.set(id, { id, position, tags });
    }
    return {
      routes: routeElements
        .filter((r) => modes.some((m) => matchesFilter(m, r.tags ?? {})))
        .map((r) => ({
          id: r.id,
          tags: r.tags ?? {},
          stops: stopsOfRoute(membersOf(r), stops),
        })),
      masters: groups.master,
      stopAreas: groups.area,
      stops,
    };
  }

  async loadPlaces(requests: PlaceRequest[]): Promise<RawPlace[]> {
    const points = requests.filter((r) => !r.withCourse);
    const courses = requests.filter((r) => r.withCourse);
    const parts: string[] = [];
    if (points.length > 0) {
      const statements = points.flatMap((r) =>
        r.filter.any.map((rule) => `nwr${ruleToOverpass(rule)}${boxOf(r.bbox)};`),
      );
      parts.push(
        `(${statements.join('')})->.a;`,
        'node.a;out body qt;',
        '(way.a;rel.a;);out tags bb qt;',
      );
    }
    for (const { filter, bbox } of courses) {
      const box = boxOf(bbox);
      const rules = filter.any.map(ruleToOverpass);
      parts.push(
        `(${rules.map((rule) => `way${rule}${box};`).join('')});out tags geom${box} qt;`,
        `(${rules.map((rule) => `rel${rule}${box};`).join('')})->.c;`,
        `.c out body qt;way(r.c)${box};out ids geom${box} qt;`,
      );
    }
    const elements = await this.query(parts.join('\n'));
    const lines = linesByWay(elements);
    const places = new Map<OsmId, RawPlace>();
    for (const element of elements) {
      const { tags } = element;
      if (!tags || !requests.some((r) => matchesFilter(r.filter, tags))) continue;
      const id = idOf(element);
      const wayIds =
        element.type === 'way'
          ? [element.id]
          : membersOf(element)
              .filter((m) => m.type === 'w')
              .map((m) => m.ref);
      const ways = wayIds.flatMap((wayId) =>
        (lines.get(wayId) ?? []).map((line) => ({ id: wayId, line })),
      );
      const bbox = boundsOf(element) ?? bboxOfLines(ways.map((w) => w.line));
      if (!bbox) continue;
      const known = places.get(id);
      if (!known || known.ways.length < ways.length) places.set(id, { id, tags, bbox, ways });
    }
    return [...places.values()];
  }

  async loadBoundaries(levels: number[], bbox: Bbox): Promise<RawBoundary[]> {
    const rule = ruleToOverpass({
      boundary: ['administrative'],
      admin_level: levels.map(String),
    });
    const [lon, lat] = bboxCenter(bbox);
    // Die Rechtecksuche findet nur Flächen, deren Grenze durchs Rechteck läuft. Flächen,
    // die es ganz umschließen, liefert is_in. Mit way(r.b) kommt jede Grenzlinie nur
    // einmal, obwohl sie zu zwei Nachbarn gehört.
    const elements = await this.query(`is_in(${lat.toFixed(5)},${lon.toFixed(5)})->.a;
(rel${rule}${boxOf(bbox)};rel(pivot.a)${rule};)->.b;
.b out body qt;
way(r.b);
out ids geom qt;`);
    const lines = linesByWay(elements);
    return elements
      .filter((e) => e.type === 'relation')
      .map((e) => ({
        id: e.id,
        tags: e.tags ?? {},
        ways: membersOf(e)
          .filter((m) => m.type === 'w')
          .flatMap((m) =>
            (lines.get(m.ref) ?? []).map((line) => ({
              id: m.ref,
              inner: m.role === 'inner',
              line,
            })),
          ),
      }));
  }

  coverageKm(_area: unknown, maxKm: number): number {
    return maxKm;
  }

  private async query(statements: string): Promise<Element[]> {
    const { endpoint, userAgent, signal, onWait, onRetry, sleep = defaultSleep } = this.options;
    const send = this.options.fetch ?? fetch;
    const data = `[out:json][timeout:${QUERY_TIMEOUT_S}];\n${statements}`;
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const timeout = AbortSignal.timeout((QUERY_TIMEOUT_S + 60) * 1000);
      let problem: string;
      try {
        const response = await send(endpoint, {
          method: 'POST',
          headers: { 'User-Agent': userAgent, Accept: 'application/json' },
          body: new URLSearchParams({ data }),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (response.ok) return this.elementsOf(await response.text());
        await response.body?.cancel();
        if (![429, 502, 503, 504].includes(response.status)) {
          throw new ImportError(
            `${this.name} hat die Abfrage abgelehnt (HTTP ${response.status}). ${ALTERNATIVES}`,
          );
        }
        problem = `${this.name} ist überlastet`;
      } catch (error) {
        if (error instanceof ImportError) throw error;
        signal?.throwIfAborted();
        problem = `${this.name} antwortet nicht`;
      }
      const wait = RETRY_AFTER_S[attempt];
      if (wait === undefined) {
        throw new ImportError(`${problem}. ${ALTERNATIVES}`);
      }
      onWait?.(wait, problem);
      await sleep(wait * 1000, signal);
      onRetry?.(attempt + 2);
    }
  }

  private elementsOf(text: string): Element[] {
    let response: Response;
    try {
      response = JSON.parse(text) as Response;
    } catch {
      throw new ImportError(
        `${this.name} hat keine lesbaren Daten geschickt. Stimmt die Adresse? ${ALTERNATIVES}`,
      );
    }
    // Bricht eine Abfrage ab, kommt trotzdem HTTP 200, nur mit unvollständigen Daten.
    if (response.remark && /error|timed out|out of memory/i.test(response.remark)) {
      throw new ImportError(
        `Das Gebiet ist zu groß für ${this.name}. Nimm einen OSM-Auszug oder weniger Verkehrsmittel und Ortstypen.`,
      );
    }
    if (!Array.isArray(response.elements)) {
      throw new ImportError(`${this.name} hat keine lesbaren Daten geschickt. ${ALTERNATIVES}`);
    }
    this.dataTime ??= response.osm3s?.timestamp_osm_base ?? null;
    return response.elements;
  }
}

const ALTERNATIVES =
  'Versuch es später noch einmal, starte das Import-Skript auf deinem Rechner oder nimm einen OSM-Auszug.';

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Overpass schreibt Rechtecke als (Süd, West, Nord, Ost). */
function boxOf([west, south, east, north]: Bbox): string {
  return `(${[south, west, north, east].map((v) => v.toFixed(5)).join(',')})`;
}

function idOf(element: Element): OsmId {
  return `${PREFIX[element.type]}${element.id}`;
}

function membersOf(element: Element): OsmMember[] {
  return (element.members ?? []).map((m) => ({
    type: PREFIX[m.type],
    ref: m.ref,
    role: m.role,
  }));
}

function groupOf(element: Element): RawGroup {
  return {
    id: element.id,
    tags: element.tags ?? {},
    members: membersOf(element).map((m) => `${m.type}${m.ref}`),
  };
}

function boundsOf(element: Element): Bbox | null {
  if (element.lon !== undefined && element.lat !== undefined) {
    return [element.lon, element.lat, element.lon, element.lat];
  }
  const b = element.bounds;
  return b ? [b.minlon, b.minlat, b.maxlon, b.maxlat] : null;
}

function centerOf(element: Element): LonLat | null {
  const b = boundsOf(element);
  return b && [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

function bboxOfLines(lines: LonLat[][]): Bbox | null {
  const bbox = emptyBbox();
  for (const line of lines) for (const p of line) extendBbox(bbox, p);
  return bbox[0] === Infinity ? null : bbox;
}

/** Linienzüge je Weg. Punkte außerhalb des Rechtecks fehlen, dort wird der Weg geteilt. */
function linesByWay(elements: Element[]): Map<number, LonLat[][]> {
  const result = new Map<number, LonLat[][]>();
  for (const element of elements) {
    if (element.type !== 'way' || !element.geometry || result.has(element.id)) continue;
    const parts: LonLat[][] = [[]];
    for (const p of element.geometry) {
      if (p) parts[parts.length - 1].push([p.lon, p.lat]);
      else if (parts[parts.length - 1].length > 0) parts.push([]);
    }
    result.set(
      element.id,
      parts.filter((line) => line.length >= 2),
    );
  }
  return result;
}
