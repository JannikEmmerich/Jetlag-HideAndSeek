import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

/**
 * Aufgezeichnete Antworten eines Overpass-Servers, je Datei ein ganzer Import. Die Abfragen
 * stehen mit darin: Ändert sich der Import, passen sie nicht mehr, und die Aufnahmen müssen
 * erneuert werden.
 */

export interface Recording {
  query: string;
  response: unknown;
}

/** Der langsame Server schafft nur Abfragen, auf die eine kleine Antwort kommt. */
export type RecordingName = 'schnell' | 'langsam';

export function recordingFile(name: RecordingName): string {
  return fileURLToPath(new URL(`../daten/overpass/${name}.json.gz`, import.meta.url));
}

const loaded = new Map<RecordingName, Map<string, unknown>>();

function answerFrom(name: RecordingName, body: string): Response | null {
  let answers = loaded.get(name);
  if (!answers) {
    const json = gunzipSync(readFileSync(recordingFile(name))).toString('utf8');
    answers = new Map((JSON.parse(json) as Recording[]).map((r) => [r.query, r.response]));
    loaded.set(name, answers);
  }
  const answer = answers.get(new URLSearchParams(body).get('data') ?? '');
  return answer === undefined ? null : Response.json(answer);
}

/** Ersetzt den Overpass-Server durch die Aufnahme. */
export function answerFromRecording(body: string): Response {
  return (
    answerFrom('schnell', body) ??
    new Response(
      'Zu dieser Abfrage gibt es keine Aufnahme. Erneuern mit tests/daten/overpass-aufnehmen.ts',
      { status: 400 },
    )
  );
}

/** Dasselbe mit einem langsamen Server hinter Cloudflare. Was er nicht schafft, wird HTTP 524. */
export function answerFromSlowServer(body: string): Response {
  return answerFrom('langsam', body) ?? new Response('', { status: 524 });
}
