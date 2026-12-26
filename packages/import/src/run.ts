import { access } from 'node:fs/promises';
import {
  expandBbox,
  FORMAT_VERSION,
  OSM_ATTRIBUTION,
  REGION_FORMAT,
  roundLonLat,
  type ImportJob,
  type Region,
} from '@app/spiel';
import { AreaIndex } from './area.ts';
import { buildAdminLevels } from './boundaries.ts';
import { ImportError } from './errors.ts';
import { ExtractSource } from './extract.ts';
import type { OverpassOptions } from './overpass-client.ts';
import { OverpassSource } from './overpass.ts';
import { importPlaces } from './places.ts';
import type { OsmSource } from './source.ts';
import {
  buildTransit,
  STATION_NAME_M,
  unnamedStations,
  withNearbyNames,
} from './transit.ts';

export interface ImportOptions {
  /**
   * `share` ist der Fortschritt innerhalb des Schritts, falls er bekannt ist. `note` sagt,
   * warum es gerade hakt, und gilt nur bis zum nächsten Aufruf.
   */
  onStep?: (step: string, share?: number, note?: string) => void;
  signal?: AbortSignal;
  now?: () => Date;
}

export type SourceSpec =
  | ({ kind: 'overpass' } & Pick<OverpassOptions, 'endpoint' | 'userAgent' | 'fetch' | 'sleep'>)
  | { kind: 'extract'; path: string };

/** Öffnet die Quelle und führt den Import aus. */
export async function importRegion(
  job: ImportJob,
  spec: SourceSpec,
  options: ImportOptions = {},
): Promise<Region> {
  const { onStep = () => {}, signal } = options;
  if (spec.kind === 'extract') {
    const step = 'OSM-Auszug lesen';
    onStep(step, 0);
    await access(spec.path).catch(() => {
      throw new ImportError(`Die Datei ${spec.path} gibt es nicht.`);
    });
    const source = await ExtractSource.open(spec.path, job, {
      signal,
      onProgress: (share) => onStep(step, share),
    });
    return runImport(job, source, options);
  }
  let current = '';
  const { kind: _kind, ...server } = spec;
  const source = new OverpassSource({
    ...server,
    signal,
    onProgress: (share, note) => onStep(current, share, note),
  });
  return runImport(job, source, { ...options, onStep: (step) => onStep((current = step)) });
}

/** Halte knapp außerhalb gehören noch zu Haltestellen am Rand. */
const TRANSIT_MARGIN_M = 500;

/** Der ganze Import, für Server und Skript gleich. */
export async function runImport(
  job: ImportJob,
  source: OsmSource,
  { onStep = () => {}, signal, now = () => new Date() }: ImportOptions = {},
): Promise<Region> {
  const area = new AreaIndex(job.area);

  onStep('Linien und Haltestellen laden');
  let rawTransit = await source.loadTransit(
    job.modes.map((m) => m.filter),
    expandBbox(area.bbox, TRANSIT_MARGIN_M),
  );
  signal?.throwIfAborted();
  const unnamed = unnamedStations(rawTransit, job, area);
  if (unnamed.length > 0) {
    onStep('Fehlende Namen von Haltestellen suchen');
    const near = unnamed.flatMap((station) => station.stops.map((stop) => stop.position));
    const names = await source.loadNames(near, STATION_NAME_M);
    rawTransit = withNearbyNames(rawTransit, unnamed, names);
  }
  const transit = buildTransit(rawTransit, job, area);
  if (transit.stations.length === 0) {
    throw new ImportError(
      `In diesem Gebiet gibt es keine Haltestellen für ${job.modes.map((m) => m.name).join(', ')}. Prüfe Gebiet und Verkehrsmittel.`,
    );
  }

  onStep('Orte laden');
  const places = await importPlaces(source, job.placeTypes, area, (types) =>
    onStep(`Puffer reicht nicht, weiter außen suchen: ${types.map((t) => t.plural).join(', ')}`),
  );
  signal?.throwIfAborted();

  const levels = [...new Set(job.adminLevels.flatMap((a) => a.levels))].sort((a, b) => a - b);
  let admin: ReturnType<typeof buildAdminLevels> = { adminLevels: [], notes: [] };
  if (levels.length > 0) {
    onStep('Verwaltungsgrenzen laden');
    const boundaries = await source.loadBoundaries(levels, area.bbox);
    signal?.throwIfAborted();
    onStep('Verwaltungsgrenzen zusammensetzen');
    admin = buildAdminLevels(boundaries, job.adminLevels, area);
  }

  return {
    format: REGION_FORMAT,
    version: FORMAT_VERSION,
    name: job.name,
    createdAt: now().toISOString(),
    source: { kind: source.kind, name: source.name, dataTime: source.dataTime },
    attribution: OSM_ATTRIBUTION,
    area: area.simplified.map((polygon) => polygon.map((ring) => ring.map(roundLonLat))),
    areaKm2: Math.round(area.areaKm2 * 100) / 100,
    modes: job.modes.map(({ id, name }) => ({ id, name })),
    selectedModes: job.selectedModes,
    lines: transit.lines,
    stations: transit.stations,
    placeTypes: places.placeTypes,
    places: places.places,
    courses: places.courses,
    adminLevels: admin.adminLevels,
    notes: [...transit.notes, ...places.notes, ...admin.notes],
  };
}
