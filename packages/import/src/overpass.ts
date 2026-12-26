import {
  bboxCenter,
  distance,
  emptyBbox,
  extendBbox,
  type Bbox,
  type LonLat,
  type TagFilter,
} from '@app/spiel';
import {
  OverpassClient,
  type OverpassElement,
  type OverpassOptions,
  type Piece,
} from './overpass-client.ts';
import {
  isStopCandidate,
  namedPoint,
  STOP_TAGS,
  stopsOfRoute,
  type NamedPoint,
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
 * Overpass API als Quelle. Eine Großstadt braucht knapp 20 kleine Abfragen.
 *
 * Gesucht wird nach Fläche, je Stück mit wenigen Regeln. Linien und Grenzen kommen dabei
 * nur mit ihrer Kennung und werden danach in Päckchen geholt. So lädt der Import jede nur
 * einmal, auch wenn sie durch viele Kacheln läuft.
 */

/** Größte Kachel bei der Suche nach Linien und Halten */
const TRANSIT_TILE_KM = 100;
/** Größte Kachel bei der Suche nach Verläufen. Alle Flüsse Deutschlands zusammen haben 235 MB. */
const COURSES_TILE_KM = 300;
/** Kleiner teilt der Import nicht. Darunter wird eine Abfrage kaum noch schneller. */
const MIN_TILE_KM = 1.5;
/** So viele Regeln stehen höchstens in einer Suche nach Orten. */
const RULES_PER_QUERY = 4;
/** Eine Linie hat im Schnitt 600 Mitglieder, denn auch ihre Straßen und Gleise zählen. */
const ROUTES_PER_QUERY = 200;
const WAYS_PER_QUERY = 1000;
/** Kleiner werden die Päckchen nicht. */
const MIN_IDS_PER_QUERY = 25;
/** Um so viele Halte herum sucht eine Abfrage nach Namen. */
const STOPS_PER_QUERY = 100;

const PREFIX = { node: 'n', way: 'w', relation: 'r' } as const;

export class OverpassSource implements OsmSource {
  readonly kind = 'overpass';
  private readonly client: OverpassClient;

  constructor(options: OverpassOptions) {
    this.client = new OverpassClient(options);
  }

  get name(): string {
    return this.client.name;
  }

  get dataTime(): string | null {
    return this.client.dataTime;
  }

  async loadTransit(modes: TagFilter[], bbox: Bbox): Promise<RawTransit> {
    const rules = modes.flatMap((m) => m.any.map(ruleToOverpass));
    const routeIds = new Set<number>();
    const stops = new Map<OsmId, RawStop>();
    const stopAreas = new Map<number, RawGroup>();
    await this.client.load(
      tilesOf(bbox, TRANSIT_TILE_KM).map((tile) =>
        searchPiece(
          rules.map((rule) => ({ rule, tile })),
          stopsQuery,
        ),
      ),
      (elements) => {
        for (const element of elements) {
          const { tags, members } = element;
          const position = centerOf(element);
          if (element.type === 'relation' && !tags && !position && !members) {
            routeIds.add(element.id);
          } else if (tags?.public_transport === 'stop_area') {
            if (members) stopAreas.set(element.id, groupOf(element));
          } else if (position && !tags?.type?.startsWith('route')) {
            // Manche Linie ist versehentlich als Bahnsteig einer anderen eingetragen.
            const id = idOf(element);
            stops.set(id, { id, position, tags: tags ?? {} });
          }
        }
      },
      [0, 0.8],
    );

    const routes: { id: number; tags: Tags; members: OsmMember[] }[] = [];
    const masters = new Map<number, RawGroup>();
    await this.client.load(
      idPieces(routeIds, ROUTES_PER_QUERY, routesQuery),
      (elements) => {
        for (const element of elements) {
          const { id, tags = {} } = element;
          if (tags.type === 'route_master') masters.set(id, groupOf(element));
          else if (modes.some((m) => matchesFilter(m, tags))) {
            routes.push({ id, tags, members: membersOf(element).filter(isStopCandidate) });
          }
        }
      },
      [0.8, 1],
    );
    return {
      routes: routes
        .sort(byId)
        .map(({ id, tags, members }) => ({ id, tags, stops: stopsOfRoute(members, stops) })),
      masters: [...masters.values()],
      stopAreas: [...stopAreas.values()],
      stops,
    };
  }

  async loadNames(near: LonLat[], radiusM: number): Promise<NamedPoint[]> {
    const names = new Map<number, NamedPoint>();
    await this.client.load(
      packagePieces(near, STOPS_PER_QUERY, (part) => namesQuery(part, radiusM)),
      (elements) => {
        for (const element of elements) {
          const position = centerOf(element);
          const name = position && namedPoint(element.tags ?? {}, position);
          if (name) names.set(element.id, name);
        }
      },
    );
    return [...names.values()];
  }

  async loadPlaces(requests: PlaceRequest[]): Promise<RawPlace[]> {
    const searches = (withCourse: boolean) =>
      requests
        .filter((r) => r.withCourse === withCourse)
        .flatMap(({ filter, bbox }) =>
          filter.any.map((rule) => ({ rule: ruleToOverpass(rule), tile: bbox, box: bbox })),
        );
    const elements: OverpassElement[] = [];
    await this.client.load(
      [
        ...packagesOf(searches(false), RULES_PER_QUERY).map((p) => searchPiece(p, pointsQuery)),
        ...packagesOf(searches(true), RULES_PER_QUERY)
          .flatMap((p) => inTiles(p, COURSES_TILE_KM))
          .map((p) => searchPiece(p, coursesQuery)),
      ],
      (part) => {
        for (const element of part) elements.push(element);
      },
    );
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
    const found = new Map<number, OverpassElement>();
    await this.client.load(
      [
        enclosingPiece(rule, bboxCenter(bbox)),
        searchPiece([{ rule, tile: bbox }], boundariesQuery),
      ],
      (elements) => {
        for (const element of elements) found.set(element.id, element);
      },
      [0, 0.4],
    );
    const boundaries = [...found.values()].sort(byId).map((element) => ({
      id: element.id,
      tags: element.tags ?? {},
      ways: membersOf(element).filter((m) => m.type === 'w'),
    }));

    // Jede Grenzlinie gehört zu zwei Nachbarn. Über die Kennung kommt sie nur einmal.
    const wayIds = new Set(boundaries.flatMap((b) => b.ways.map((w) => w.ref)));
    const lines = new Map<number, LonLat[][]>();
    await this.client.load(
      idPieces(wayIds, WAYS_PER_QUERY, (ids) => `way(id:${ids});\nout ids geom qt;`),
      (elements) => {
        for (const [id, parts] of linesByWay(elements)) lines.set(id, parts);
      },
      [0.4, 1],
    );
    return boundaries.map((boundary) => ({
      ...boundary,
      ways: boundary.ways.flatMap(({ ref, role }) =>
        (lines.get(ref) ?? []).map((line) => ({ id: ref, inner: role === 'inner', line })),
      ),
    }));
  }

  coverageKm(_area: unknown, maxKm: number): number {
    return maxKm;
  }
}

/** Suche nach allem, worauf eine Regel in einer Kachel zutrifft */
interface Search {
  rule: string;
  tile: Bbox;
}

/** Ist das Stück zu groß, kommt erst jede Regel einzeln dran, danach die Kachel in vier Teilen. */
function searchPiece<T extends Search>(searches: T[], queryOf: (searches: T[]) => string): Piece {
  const [first] = searches;
  const parts = () =>
    searches.length > 1 ? searches : quartersOf(first.tile).map((tile) => ({ ...first, tile }));
  return {
    query: queryOf(searches),
    split: () => parts().map((part) => searchPiece([part], queryOf)),
    cheapToSplit: searches.length > 1,
  };
}

/** Dieselben Regeln Kachel für Kachel. Ihre Rechtecke dürfen verschieden groß sein. */
function inTiles<T extends Search>(searches: T[], maxKm: number): T[][] {
  const tiles = searches.map((search) => tilesOf(search.tile, maxKm));
  const count = Math.max(...tiles.map((t) => t.length));
  return Array.from({ length: count }, (_, i) =>
    searches.flatMap((search, k) => (tiles[k][i] ? { ...search, tile: tiles[k][i] } : [])),
  );
}

function idPieces(ids: Iterable<number>, size: number, queryOf: (ids: string) => string): Piece[] {
  const sorted = [...ids].sort((a, b) => a - b);
  return packagePieces(sorted, size, (part) => queryOf(part.join(',')));
}

function packagePieces<T>(items: T[], size: number, queryOf: (items: T[]) => string): Piece[] {
  return packagesOf(items, size).map((part) => ({
    query: queryOf(part),
    split: () => {
      const half = Math.ceil(part.length / 2);
      return half >= MIN_IDS_PER_QUERY ? packagePieces(part, half, queryOf) : [];
    },
    cheapToSplit: true,
  }));
}

const PLATFORM_ROLES = ['platform', 'platform_entry_only', 'platform_exit_only'];
const STOP_AREA = '["public_transport"="stop_area"]';

/** Linien, die durch die Kachel fahren, nur mit Kennung, und ihre Halte und Bahnsteige darin */
function stopsQuery(searches: Search[]): string {
  const box = boxOf(searches[0].tile);
  const platforms = (type: string) =>
    PLATFORM_ROLES.map((role) => `${type}(r.r:"${role}")${box};`).join('');
  return `(${searches.map(({ rule }) => `rel["type"="route"]${rule}${box};`).join('')})->.r;
.r out ids;
node(r.r)${box}->.n;
.n out body qt;
(${platforms('way')})->.w;
(${platforms('rel')})->.p;
(.w;.p;);
out tags bb qt;
(rel(bn.n)${STOP_AREA};rel(bw.w)${STOP_AREA};rel(br.p)${STOP_AREA};);
out body qt;`;
}

function routesQuery(ids: string): string {
  return `rel(id:${ids})->.r;
.r out body qt;
rel(br.r)["type"="route_master"];
out body qt;`;
}

const STOP_TAG = `[~"^(${Object.keys(STOP_TAGS).join('|')})$"~"^(${[
  ...new Set(Object.values(STOP_TAGS).flat()),
].join('|')})$"]`;

/** Der Umkreis ist etwas größer, weil Overpass Entfernungen ein wenig anders rechnet. */
function namesQuery(near: LonLat[], radiusM: number): string {
  const radius = Math.ceil(radiusM * 1.05);
  const around = near.map(([lon, lat]) => `${radius},${lat.toFixed(6)},${lon.toFixed(6)}`);
  return `(${around.map((place) => `node(around:${place})["name"]${STOP_TAG};`).join('\n')});
out body qt;`;
}

function pointsQuery(searches: Search[]): string {
  return `(${searches.map(({ rule, tile }) => `nwr${rule}${boxOf(tile)};`).join('')})->.a;
node.a;
out body qt;
(way.a;rel.a;);
out tags bb qt;`;
}

/** Der Verlauf endet am Rand von `box`, nicht an der Kachel. So passen die Teile zusammen. */
function coursesQuery(searches: (Search & { box: Bbox })[]): string {
  return searches
    .map(({ rule, tile, box }) => {
      const [search, clip] = [boxOf(tile), boxOf(box)];
      return `way${rule}${search};
out tags geom${clip} qt;
rel${rule}${search}->.c;
.c out body qt;
way(r.c)${search};
out ids geom${clip} qt;`;
    })
    .join('\n');
}

function boundariesQuery([{ rule, tile }]: Search[]): string {
  return `rel${rule}${boxOf(tile)};\nout body qt;`;
}

/**
 * Die Suche im Rechteck findet nur Flächen, deren Grenze hindurchläuft. Das hier findet die
 * übrigen, die es ganz umschließen. Kann der Server es nicht, fehlt nicht viel: Liegt das
 * ganze Gebiet in einer Fläche, entfällt die Frage danach sowieso.
 */
function enclosingPiece(rule: string, [lon, lat]: LonLat): Piece {
  return {
    query: `is_in(${lat.toFixed(5)},${lon.toFixed(5)})->.a;\nrel(pivot.a)${rule};\nout body qt;`,
    split: () => [],
    needsAreas: true,
  };
}

function packagesOf<T>(items: T[], size: number): T[][] {
  const count = Math.ceil(items.length / size);
  return Array.from({ length: count }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** Gleich große Kacheln mit höchstens `maxKm` Seitenlänge */
function tilesOf(bbox: Bbox, maxKm: number): Bbox[] {
  const [width, height] = sizeKm(bbox);
  return gridOf(bbox, Math.ceil(width / maxKm), Math.ceil(height / maxKm));
}

function quartersOf(bbox: Bbox): Bbox[] {
  return Math.max(...sizeKm(bbox)) / 2 >= MIN_TILE_KM ? gridOf(bbox, 2, 2) : [];
}

function sizeKm([west, south, east, north]: Bbox): [width: number, height: number] {
  const lat = (south + north) / 2;
  return [distance([west, lat], [east, lat]) / 1000, distance([west, south], [west, north]) / 1000];
}

function gridOf([west, south, east, north]: Bbox, columns: number, rows: number): Bbox[] {
  const lon = (i: number) => between(west, east, i / columns);
  const lat = (i: number) => between(south, north, i / rows);
  return Array.from({ length: columns * rows }, (_, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    return [lon(column), lat(row), lon(column + 1), lat(row + 1)];
  });
}

/** Am Ende genau `to`, ohne Rundungsfehler. Sonst bliebe zwischen zwei Kacheln eine Lücke. */
function between(from: number, to: number, share: number): number {
  return share === 1 ? to : from + (to - from) * share;
}

/** Overpass schreibt Rechtecke als (Süd, West, Nord, Ost). */
function boxOf([west, south, east, north]: Bbox): string {
  return `(${[south, west, north, east].map((v) => v.toFixed(5)).join(',')})`;
}

function byId(a: { id: number }, b: { id: number }): number {
  return a.id - b.id;
}

function idOf(element: OverpassElement): OsmId {
  return `${PREFIX[element.type]}${element.id}`;
}

function membersOf(element: OverpassElement): OsmMember[] {
  return (element.members ?? []).map((m) => ({
    type: PREFIX[m.type],
    ref: m.ref,
    role: m.role,
  }));
}

function groupOf(element: OverpassElement): RawGroup {
  return {
    id: element.id,
    tags: element.tags ?? {},
    members: membersOf(element).map((m) => `${m.type}${m.ref}`),
  };
}

function boundsOf(element: OverpassElement): Bbox | null {
  if (element.lon !== undefined && element.lat !== undefined) {
    return [element.lon, element.lat, element.lon, element.lat];
  }
  const b = element.bounds;
  return b ? [b.minlon, b.minlat, b.maxlon, b.maxlat] : null;
}

function centerOf(element: OverpassElement): LonLat | null {
  const b = boundsOf(element);
  return b && [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

function bboxOfLines(lines: LonLat[][]): Bbox | null {
  const bbox = emptyBbox();
  for (const line of lines) for (const p of line) extendBbox(bbox, p);
  return bbox[0] === Infinity ? null : bbox;
}

/**
 * Linienzüge je Weg. Punkte außerhalb des Rechtecks fehlen, dort wird der Weg geteilt.
 * Kommt ein Weg mehrfach, zählt der mit den meisten Punkten.
 */
function linesByWay(elements: OverpassElement[]): Map<number, LonLat[][]> {
  const longest = new Map<number, number>();
  const result = new Map<number, LonLat[][]>();
  for (const element of elements) {
    if (element.type !== 'way' || !element.geometry) continue;
    const points = element.geometry.filter((p) => p !== null).length;
    if (points <= (longest.get(element.id) ?? -1)) continue;
    longest.set(element.id, points);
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
