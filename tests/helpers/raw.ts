import type { RawGroup, RawRoute, RawStop, RawTransit, Tags } from '@app/import';
import type { LonLat } from '@app/spiel';

/** Kleine Bausteine, um Rohdaten für den Import von Hand zusammenzustellen. */

const METERS_PER_DEGREE = 111_195;
const ORIGIN: LonLat = [8.4, 49.0];

/** Punkt so viele Meter östlich und nördlich vom Ursprung der Testwelt */
export function at(east: number, north = 0): LonLat {
  const lat = ORIGIN[1] + north / METERS_PER_DEGREE;
  return [ORIGIN[0] + east / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)), lat];
}

export function stop(id: string, position: LonLat, name?: string, tags: Tags = {}): RawStop {
  return { id, position, tags: name === undefined ? tags : { name, ...tags } };
}

/** Halte als „n1“, Bahnsteige mit Sternchen als „w5*“ */
export function route(id: number, stops: string[], tags: Tags = {}): RawRoute {
  return {
    id,
    tags: { type: 'route', route: 'tram', ref: '1', network: 'Verkehrsverbund Test', ...tags },
    stops: stops.map((s) => ({ id: s.replace('*', ''), platform: s.endsWith('*') })),
  };
}

export function group(id: number, members: string[], tags: Tags = {}): RawGroup {
  return { id, members, tags };
}

export function transit(parts: {
  stops: RawStop[];
  routes: RawRoute[];
  masters?: RawGroup[];
  stopAreas?: RawGroup[];
}): RawTransit {
  return {
    routes: parts.routes,
    masters: parts.masters ?? [],
    stopAreas: parts.stopAreas ?? [],
    stops: new Map(parts.stops.map((s) => [s.id, s])),
  };
}
