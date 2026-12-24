import { fileURLToPath } from 'node:url';
import type { ImportJob, ImportRequest, MultiPolygonCoords } from '@app/spiel';
import { loadConfig } from '../../apps/server/src/config.ts';
import { createJob } from '../../apps/server/src/imports.ts';

/** Eigene Kopie. Wer config/ an die Spielkarten anpasst, soll keine Tests ändern müssen. */
export const CONFIG_DIR = fileURLToPath(new URL('../daten/config', import.meta.url));
export const config = loadConfig(CONFIG_DIR);

export const EXTRACT = fileURLToPath(new URL('../daten/karlsruhe.osm.pbf', import.meta.url));

export function rectangle(
  west: number,
  south: number,
  east: number,
  north: number,
): MultiPolygonCoords {
  return [[[[west, south], [east, south], [east, north], [west, north], [west, south]]]];
}

/** Karlsruhe vom Hauptbahnhof bis zum Schloss. Dafür gibt es Testdaten aus beiden Quellen. */
export const CENTRE = rectangle(8.385, 48.99, 8.425, 49.015);

/** Rund um den Pforzheimer Hauptbahnhof, nur im OSM-Auszug */
export const PFORZHEIM = rectangle(8.697, 48.889, 8.709, 48.897);

/** Genau dieser Auftrag steckt in den aufgezeichneten Overpass-Antworten. */
export const CENTRE_REQUEST: ImportRequest = {
  name: 'Karlsruhe Mitte',
  area: CENTRE,
  selectedModes: ['tram', 'bus'],
  placeTypes: ['park', 'bibliothek', 'museum', 'golfplatz', 'aquarium', 'gewaesser'],
  // Die Umrisse von Land und Regierungsbezirk hätten zusammen 40.000 Punkte.
  adminLevels: config.countries[0].levels.filter((l) => !['land', 'bezirk'].includes(l.id)),
};

export function centreJob(changes: Partial<ImportJob> = {}): ImportJob {
  return { ...createJob(CENTRE_REQUEST, config), ...changes };
}
