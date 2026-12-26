/**
 * Zeichnet die Overpass-Antworten für die Tests neu auf:
 *
 *   node tests/daten/overpass-aufnehmen.ts https://overpass-api.de/api/interpreter "dein-user-agent/1.0"
 *
 * Nötig ist das nur, wenn sich die Abfragen in packages/import/src/overpass.ts ändern.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { OverpassSource, runImport, type OverpassElement } from '@app/import';
import { centreJob } from '../helpers/job.ts';
import {
  recordingFile,
  type Recording,
  type RecordingName,
} from '../helpers/overpass-recording.ts';

const [endpoint, userAgent] = process.argv.slice(2);
if (!endpoint || !userAgent) throw new Error('Aufruf: overpass-aufnehmen.ts ADRESSE USER-AGENT');

/** Die Gleise und Straßen einer Linie liest der Import nicht. Sie machen das meiste aus. */
function withoutTracks(response: { elements: OverpassElement[] }): unknown {
  for (const element of response.elements) {
    if (element.tags?.type !== 'route') continue;
    element.members = element.members?.filter(
      (m) => m.type !== 'way' || m.role.startsWith('platform'),
    );
  }
  return response;
}

/** Alles über `limitKb` gilt als zu viel für den Server. So muss der Import stückeln. */
async function record(name: RecordingName, limitKb: number): Promise<void> {
  console.log(`\nAufnahme „${name}“`);
  const recordings: Recording[] = [];
  let tooBig = 0;
  const source = new OverpassSource({
    endpoint,
    userAgent,
    onProgress: (_share, note) => note && console.log(`  ${note}`),
    fetch: async (url, init) => {
      const answer = await fetch(url, init);
      const text = await answer.text();
      if (!answer.ok || !text.startsWith('{')) return new Response(text, { status: answer.status });
      const response = withoutTracks(JSON.parse(text));
      if (JSON.stringify(response).length > limitKb * 1000) {
        tooBig++;
        return new Response('', { status: 524 });
      }
      const query = new URLSearchParams(String(init?.body)).get('data')!;
      recordings.push({ query, response });
      return Response.json(response);
    },
  });
  const region = await runImport(centreJob(), source, { onStep: (step) => console.log(step) });

  const packed = gzipSync(JSON.stringify(recordings), { level: 9 });
  mkdirSync(dirname(recordingFile(name)), { recursive: true });
  writeFileSync(recordingFile(name), packed);
  console.log(
    `${recordings.length} Abfragen, ${tooBig} zu groß, ${Math.round(packed.length / 1000)} kB, ` +
      `${region.stations.length} Haltestellen, ${region.lines.length} Linien`,
  );
}

await record('schnell', Infinity);
await record('langsam', 100);
