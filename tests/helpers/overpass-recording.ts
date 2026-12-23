import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

/**
 * Aufgezeichnete Antworten eines Overpass-Servers. Jede Datei enthält auch die Abfrage:
 * Ändert sich der Import, passt sie nicht mehr, und die Aufnahme muss erneuert werden.
 */

export interface Recording {
  query: string;
  response: unknown;
}

export const RECORDING_DIR = fileURLToPath(new URL('../daten/overpass/', import.meta.url));

export function loadRecordings(): Recording[] {
  return readdirSync(RECORDING_DIR)
    .filter((file) => file.endsWith('.json.gz'))
    .sort()
    .map((file) => JSON.parse(gunzipSync(readFileSync(RECORDING_DIR + file)).toString('utf8')));
}

/** Ersetzt den Overpass-Server durch die Aufnahme. */
export function answerFromRecording(body: string): Response {
  const query = new URLSearchParams(body).get('data');
  const match = loadRecordings().find((r) => r.query === query);
  if (match) return Response.json(match.response);
  return new Response(
    'Zu dieser Abfrage gibt es keine Aufnahme. Erneuern mit tests/daten/overpass-aufnehmen.ts',
    { status: 400 },
  );
}
