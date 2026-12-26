import type { Bbox, LonLat, TagFilter } from '@app/spiel';
import type { AreaIndex } from './area.ts';
import type { Tags } from './tagfilter.ts';

/**
 * Gemeinsame Rohdaten der beiden Quellen. Overpass und OSM-Auszug liefern dasselbe,
 * alles Weitere passiert in einem gemeinsamen Code.
 */

/** Kennung eines OSM-Objekts, zum Beispiel „n123“ für einen Knoten */
export type OsmId = string;

export interface RawStop {
  id: OsmId;
  position: LonLat;
  tags: Tags;
}

export interface RouteStop {
  id: OsmId;
  platform: boolean;
}

export interface RawRoute {
  id: number;
  tags: Tags;
  /** Halte und Bahnsteige wie in der Relation. Nicht alle davon müssen geladen sein. */
  stops: RouteStop[];
}

/** route_master oder stop_area */
export interface RawGroup {
  id: number;
  tags: Tags;
  members: OsmId[];
}

export interface RawTransit {
  routes: RawRoute[];
  masters: RawGroup[];
  stopAreas: RawGroup[];
  stops: Map<OsmId, RawStop>;
}

/** Punkt, an dem der Name einer Haltestelle steht. Er muss zu keiner Linie gehören. */
export interface NamedPoint {
  name: string;
  position: LonLat;
  /** Bahnhof oder Haltepunkt */
  station: boolean;
}

export interface RawPlace {
  id: OsmId;
  tags: Tags;
  bbox: Bbox;
  /** Nur bei Ortstypen, die mit ihrem Verlauf zählen. Je Weg die Kennung und die Punkte. */
  ways: { id: number; line: LonLat[] }[];
}

export interface RawBoundary {
  id: number;
  tags: Tags;
  ways: { id: number; inner: boolean; line: LonLat[] }[];
}

export interface PlaceRequest {
  filter: TagFilter;
  bbox: Bbox;
  withCourse: boolean;
}

export interface OsmSource {
  kind: 'overpass' | 'extract';
  name: string;
  /** Stand der Daten, bekannt nach dem ersten Laden */
  dataTime: string | null;
  loadTransit(modes: TagFilter[], bbox: Bbox): Promise<RawTransit>;
  /** Benannte Haltestellen bis `radiusM` um diese Orte. Es dürfen auch mehr sein. */
  loadNames(near: LonLat[], radiusM: number): Promise<NamedPoint[]>;
  loadPlaces(requests: PlaceRequest[]): Promise<RawPlace[]>;
  loadBoundaries(levels: number[], bbox: Bbox): Promise<RawBoundary[]>;
  /**
   * Bis zu welchem Abstand vom Gebiet die Quelle vollständig ist, höchstens `maxKm`.
   * Ein Auszug endet irgendwo, Overpass kennt die ganze Welt.
   */
  coverageKm(area: AreaIndex, maxKm: number): number;
}

export const STOP_TAGS: Record<string, string[]> = {
  public_transport: ['stop_position', 'platform', 'station'],
  highway: ['bus_stop', 'platform'],
  railway: ['tram_stop', 'halt', 'station', 'stop', 'platform'],
};

function looksLikeStop(tags: Tags): boolean {
  return Object.entries(STOP_TAGS).some(([key, values]) => values.includes(tags[key]));
}

/** Der Name an einem Knoten, falls er der einer Haltestelle ist */
export function namedPoint(tags: Tags, position: LonLat): NamedPoint | null {
  if (!tags.name || !looksLikeStop(tags)) return null;
  const station = tags.railway === 'station' || tags.railway === 'halt';
  return { name: tags.name, position, station };
}

const STOP_ROLE = /^(stop|platform)/;

export interface OsmMember {
  type: 'n' | 'w' | 'r';
  ref: number;
  role: string;
}

export function memberId(member: OsmMember): OsmId {
  return `${member.type}${member.ref}`;
}

/** Mitglieder einer Linie, die Halte sein können. Die Wege ohne Rolle sind die Strecke. */
export function isStopCandidate(member: OsmMember): boolean {
  return member.type === 'n' || member.role.startsWith('platform');
}

/** Halte und Bahnsteige einer Linie. Ohne passende Rolle entscheiden die Tags. */
export function stopsOfRoute(members: OsmMember[], loaded: Map<OsmId, RawStop>): RouteStop[] {
  return members
    .filter((member) => {
      if (!isStopCandidate(member)) return false;
      if (STOP_ROLE.test(member.role)) return true;
      const stop = loaded.get(memberId(member));
      return stop !== undefined && looksLikeStop(stop.tags);
    })
    .map((member) => ({ id: memberId(member), platform: member.role.startsWith('platform') }));
}
