/** Kennungen in den Dateien, die App und Import-Skript austauschen */
export const REGION_FORMAT = 'spielgebiet';
export const JOB_FORMAT = 'import-auftrag';
export const FORMAT_VERSION = 1;

/** Muss überall stehen, wo Daten aus OpenStreetMap zu sehen sind. */
export const OSM_ATTRIBUTION = '© OpenStreetMap-Mitwirkende, ODbL 1.0';

/**
 * Größer darf ein Spielgebiet nicht sein. So weit sind Import und Spiel geprüft: Deutschland hat
 * in OpenStreetMap samt Küstenmeer 380.056 km².
 */
export const MAX_AREA_KM2 = 400_000;
