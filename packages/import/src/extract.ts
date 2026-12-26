import { basename } from 'node:path';
import {
  bboxesOverlap,
  distance,
  emptyBbox,
  expandBbox,
  extendBbox,
  inBbox,
  type Bbox,
  type ImportJob,
  type LonLat,
  type TagFilter,
} from '@app/spiel';
import type { AreaIndex } from './area.ts';
import { ImportError } from './errors.ts';
import { readPbfHeader, scanPbf, type PbfHeader } from './pbf.ts';
import {
  isStopCandidate,
  memberId,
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
  type RawRoute,
  type RawStop,
  type RawTransit,
} from './source.ts';
import { matchesFilter, requiredKeys, type Tags } from './tagfilter.ts';

/**
 * OSM-Auszug als Quelle. Die Datei wird einmal komplett ausgewertet, danach
 * beantwortet die Klasse alle Abfragen aus dem Speicher.
 */

interface StoredRelation {
  id: number;
  tags: Tags;
  members: OsmMember[];
}

interface StoredWay {
  tags: Tags;
  refs: number[];
}

/** Kantenlänge der Felder, mit denen die Ausdehnung des Auszugs bestimmt wird, in Grad */
const CELL = 0.05;
const COLUMNS = Math.round(360 / CELL);
/**
 * Ab so vielen Knoten gilt ein Feld als enthalten. In Baden-Württemberg haben Felder im
 * Auszug mindestens 2.700. Außerhalb liegen nur Reste von Wegen, die über den Rand ragen.
 */
const MIN_NODES_PER_CELL = 1000;

export interface ExtractOptions {
  signal?: AbortSignal;
  /** Anteil von 0 bis 1 über alle drei Durchgänge */
  onProgress?: (share: number) => void;
}

export class ExtractSource implements OsmSource {
  readonly kind = 'extract';
  readonly name: string;
  readonly dataTime: string | null;

  private readonly routes: RawRoute[] = [];
  private readonly masters: RawGroup[] = [];
  private readonly stopAreas: RawGroup[] = [];
  private readonly stops = new Map<OsmId, RawStop>();
  private readonly names: NamedPoint[] = [];
  private readonly places: (RawPlace & { tags: Tags })[] = [];
  private readonly boundaries: (RawBoundary & { bbox: Bbox })[] = [];
  /** Anzahl der Knoten je Feld */
  private readonly cells = new Map<number, number>();
  private readonly bbox: Bbox | null;

  private constructor(path: string, header: PbfHeader) {
    this.name = basename(path);
    this.dataTime = header.dataTime;
    this.bbox = header.bbox;
  }

  static async open(
    path: string,
    job: ImportJob,
    { signal, onProgress }: ExtractOptions = {},
  ): Promise<ExtractSource> {
    const header = await readPbfHeader(path);
    const area = emptyBbox();
    for (const polygon of job.area) for (const p of polygon[0]) extendBbox(area, p);
    if (header.bbox && !bboxesOverlap(header.bbox, area)) {
      throw new ImportError('Das Spielgebiet liegt nicht in diesem OSM-Auszug.');
    }
    const source = new ExtractSource(path, header);
    await source.read(path, job, signal, onProgress);
    if (!source.coversAny(area)) {
      throw new ImportError('Das Spielgebiet liegt nicht in diesem OSM-Auszug.');
    }
    return source;
  }

  private async read(
    path: string,
    job: ImportJob,
    signal: AbortSignal | undefined,
    onProgress: ExtractOptions['onProgress'],
  ): Promise<void> {
    const placeFilters = job.placeTypes.map((t) => t.filter);
    const courseFilters = job.placeTypes
      .filter((t) => t.reference === 'course')
      .map((t) => t.filter);
    const keys = requiredKeys(placeFilters);
    const levels = new Set(job.adminLevels.flatMap((a) => a.levels.map(String)));
    const isPlace = (tags: Tags) => placeFilters.some((f) => matchesFilter(f, tags));

    // 1. Durchgang: Relationen. Danach ist klar, welche Wege gebraucht werden.
    const boundaryRelations: StoredRelation[] = [];
    const placeRelations: StoredRelation[] = [];
    const routeMembers = new Map<number, OsmMember[]>();
    const wayIds = new Set<number>();
    const stopNodeIds = new Set<number>();
    const stopWayIds = new Set<number>();
    const stopRelationIds = new Set<number>();
    const platforms = new Map<number, { tags: Tags; wayIds: number[] }>();
    await scanPbf(
      path,
      {
        relation: (id, tags, members) => {
          if (tags.type === 'route') {
            if (!job.modes.some((m) => matchesFilter(m.filter, tags))) return;
            const stops = members().filter(isStopCandidate);
            routeMembers.set(id, stops);
            this.routes.push({ id, tags, stops: [] });
            for (const m of stops) {
              if (m.type === 'n') stopNodeIds.add(m.ref);
              else if (m.type === 'w') stopWayIds.add(m.ref);
              else stopRelationIds.add(m.ref);
            }
          } else if (tags.type === 'route_master') {
            this.masters.push({ id, tags, members: members().map(memberId) });
          } else if (tags.public_transport === 'stop_area') {
            this.stopAreas.push({ id, tags, members: members().map(memberId) });
          } else if (tags.public_transport === 'platform') {
            platforms.set(id, { tags, wayIds: waysOf(members()) });
          }
          if (tags.boundary === 'administrative' && levels.has(tags.admin_level)) {
            boundaryRelations.push({ id, tags, members: members() });
          }
          if (isPlace(tags)) placeRelations.push({ id, tags, members: members() });
        },
      },
      { signal, onProgress: (share) => onProgress?.(share * 0.1) },
    );
    for (const id of stopWayIds) wayIds.add(id);
    for (const { members } of [...boundaryRelations, ...placeRelations]) {
      for (const id of waysOf(members)) wayIds.add(id);
    }
    for (const id of stopRelationIds) {
      for (const wayId of platforms.get(id)?.wayIds ?? []) wayIds.add(wayId);
    }

    // 2. Durchgang: Wege. Danach ist klar, welche Knoten gebraucht werden.
    const ways = new Map<number, StoredWay>();
    const nodeIds = new Set<number>(stopNodeIds);
    await scanPbf(
      path,
      {
        way: {
          keys,
          ids: wayIds,
          visit: (id, tags, refs) => {
            if (!wayIds.has(id) && !isPlace(tags)) return;
            const way = { tags, refs: refs() };
            ways.set(id, way);
            for (const ref of way.refs) nodeIds.add(ref);
          },
        },
      },
      { signal, onProgress: (share) => onProgress?.(0.1 + share * 0.3) },
    );

    // 3. Durchgang: Knoten
    const nodes = new Map<number, LonLat>();
    let cell = -1;
    let inCell = 0;
    await scanPbf(
      path,
      {
        node: {
          keys: new Set([...keys, ...Object.keys(STOP_TAGS)]),
          ids: nodeIds,
          visit: (id, lon, lat, tags) => {
            const position: LonLat = [lon, lat];
            if (nodeIds.has(id)) nodes.set(id, position);
            if (stopNodeIds.has(id)) this.stops.set(`n${id}`, { id: `n${id}`, position, tags });
            const name = namedPoint(tags, position);
            if (name) this.names.push(name);
            if (isPlace(tags)) {
              this.places.push({ id: `n${id}`, tags, bbox: [lon, lat, lon, lat], ways: [] });
            }
          },
          every: (lon, lat) => {
            const next = cellOf(lon, lat);
            if (next !== cell) {
              this.countNodes(cell, inCell);
              cell = next;
              inCell = 0;
            }
            inCell++;
          },
        },
      },
      { signal, onProgress: (share) => onProgress?.(0.4 + share * 0.6) },
    );
    this.countNodes(cell, inCell);

    const lineOf = (wayId: number): LonLat[] =>
      (ways.get(wayId)?.refs ?? []).flatMap((ref) => {
        const p = nodes.get(ref);
        return p ? [p] : [];
      });
    const addStopShape = (id: OsmId, tags: Tags, wayIdsOfShape: number[]) => {
      const bbox = emptyBbox();
      for (const wayId of wayIdsOfShape) for (const p of lineOf(wayId)) extendBbox(bbox, p);
      if (bbox[0] === Infinity) return;
      this.stops.set(id, {
        id,
        position: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
        tags,
      });
    };
    for (const id of stopWayIds) addStopShape(`w${id}`, ways.get(id)?.tags ?? {}, [id]);
    for (const id of stopRelationIds) {
      const platform = platforms.get(id);
      if (platform) addStopShape(`r${id}`, platform.tags, platform.wayIds);
    }
    for (const route of this.routes) {
      route.stops = stopsOfRoute(routeMembers.get(route.id)!, this.stops);
    }

    const withCourse = (tags: Tags) => courseFilters.some((f) => matchesFilter(f, tags));
    const addPlace = (id: OsmId, tags: Tags, wayIdsOfPlace: number[]) => {
      const bbox = emptyBbox();
      const lines = wayIdsOfPlace.map((wayId) => ({ id: wayId, line: lineOf(wayId) }));
      for (const { line } of lines) for (const p of line) extendBbox(bbox, p);
      if (bbox[0] === Infinity) return;
      this.places.push({
        id,
        tags,
        bbox,
        ways: withCourse(tags) ? lines.filter((l) => l.line.length >= 2) : [],
      });
    };
    for (const [id, way] of ways) if (isPlace(way.tags)) addPlace(`w${id}`, way.tags, [id]);
    for (const { id, tags, members } of placeRelations) {
      addPlace(`r${id}`, tags, waysOf(members));
    }
    for (const { id, tags, members } of boundaryRelations) {
      const parts = members
        .filter((m) => m.type === 'w')
        .map((m) => ({ id: m.ref, inner: m.role === 'inner', line: lineOf(m.ref) }));
      const bbox = emptyBbox();
      for (const { line } of parts) for (const p of line) extendBbox(bbox, p);
      if (bbox[0] !== Infinity) this.boundaries.push({ id, tags, ways: parts, bbox });
    }
  }

  async loadTransit(modes: TagFilter[], bbox: Bbox): Promise<RawTransit> {
    const stops = new Map([...this.stops].filter(([, s]) => inBbox(s.position, bbox)));
    return {
      routes: this.routes.filter(
        (r) =>
          modes.some((m) => matchesFilter(m, r.tags)) && r.stops.some((s) => stops.has(s.id)),
      ),
      masters: this.masters,
      stopAreas: this.stopAreas.filter((a) => a.members.some((id) => stops.has(id))),
      stops,
    };
  }

  async loadNames(): Promise<NamedPoint[]> {
    return this.names;
  }

  async loadPlaces(requests: PlaceRequest[]): Promise<RawPlace[]> {
    return this.places.filter((place) =>
      requests.some((r) => bboxesOverlap(place.bbox, r.bbox) && matchesFilter(r.filter, place.tags)),
    );
  }

  async loadBoundaries(levels: number[], bbox: Bbox): Promise<RawBoundary[]> {
    return this.boundaries.filter(
      (b) => levels.includes(Number(b.tags.admin_level)) && bboxesOverlap(b.bbox, bbox),
    );
  }

  private countNodes(cell: number, count: number): void {
    if (count > 0) this.cells.set(cell, (this.cells.get(cell) ?? 0) + count);
  }

  private covers(lon: number, lat: number): boolean {
    return (this.cells.get(cellOf(lon, lat)) ?? 0) >= MIN_NODES_PER_CELL;
  }

  /**
   * Der Auszug endet am Rechteck aus dem Dateikopf oder dort, wo kaum noch Knoten
   * liegen: Länder-Auszüge folgen der Landesgrenze. Auf etwa 5 km genau.
   */
  coverageKm(area: AreaIndex, maxKm: number): number {
    let nearest = maxKm;
    if (this.bbox) {
      const [west, south, east, north] = this.bbox;
      for (const polygon of area.simplified) {
        for (const [lon, lat] of polygon[0]) {
          const outside = lon < west || lon > east || lat < south || lat > north;
          const edges: LonLat[] = [[west, lat], [east, lat], [lon, south], [lon, north]];
          for (const edge of edges) {
            nearest = Math.min(nearest, outside ? 0 : distance([lon, lat], edge) / 1000);
          }
        }
      }
    }
    const [west, south, east, north] = expandBbox(area.bbox, nearest * 1000);
    for (let lat = south; lat <= north + CELL; lat += CELL) {
      for (let lon = west; lon <= east + CELL; lon += CELL) {
        if (this.covers(lon, lat)) continue;
        nearest = Math.min(nearest, area.distanceTo(cellCenter(lon, lat)) / 1000);
      }
    }
    return nearest;
  }

  private coversAny(bbox: Bbox): boolean {
    for (let lat = bbox[1]; lat <= bbox[3] + CELL; lat += CELL) {
      for (let lon = bbox[0]; lon <= bbox[2] + CELL; lon += CELL) {
        if (this.covers(lon, lat)) return true;
      }
    }
    return false;
  }
}

function waysOf(members: OsmMember[]): number[] {
  return members.filter((m) => m.type === 'w').map((m) => m.ref);
}

function cellOf(lon: number, lat: number): number {
  return Math.floor((lat + 90) / CELL) * COLUMNS + Math.floor((lon + 180) / CELL);
}

function cellCenter(lon: number, lat: number): LonLat {
  return [
    (Math.floor((lon + 180) / CELL) + 0.5) * CELL - 180,
    (Math.floor((lat + 90) / CELL) + 0.5) * CELL - 90,
  ];
}
