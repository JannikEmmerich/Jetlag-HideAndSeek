/**
 * Zeichnet die Overpass-Antworten für die Tests neu auf:
 *
 *   node tests/daten/overpass-aufnehmen.ts https://overpass-api.de/api/interpreter "dein-user-agent/1.0"
 *
 * Nötig ist das nur, wenn sich die Abfragen in packages/import/src/overpass.ts ändern.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { OverpassSource, runImport } from '@app/import';
import { centreJob } from '../helpers/job.ts';
import { RECORDING_DIR, type Recording } from '../helpers/overpass-recording.ts';

const [endpoint, userAgent] = process.argv.slice(2);
if (!endpoint || !userAgent) throw new Error('Aufruf: overpass-aufnehmen.ts ADRESSE USER-AGENT');

interface Member {
  type: string;
  role: string;
}

/** Die Gleise und Straßen einer Linie liest der Import nicht. Sie machen das meiste aus. */
function withoutTracks(response: any): unknown {
  for (const element of response.elements) {
    if (element.tags?.type !== 'route') continue;
    element.members = element.members.filter(
      (m: Member) => m.type !== 'way' || m.role.startsWith('platform'),
    );
  }
  return response;
}

const recordings: Recording[] = [];
const source = new OverpassSource({
  endpoint,
  userAgent,
  onWait: (seconds) => console.log(`Server ist überlastet, neuer Versuch in ${seconds} s`),
  fetch: async (url, init) => {
    const response = await fetch(url, init);
    if (!response.ok) return response;
    const data = await response.json();
    const query = new URLSearchParams(String(init?.body)).get('data')!;
    recordings.push({ query, response: withoutTracks(data) });
    console.log(`Abfrage ${recordings.length} beantwortet`);
    return Response.json(data);
  },
});
const region = await runImport(centreJob(), source, { onStep: (step) => console.log(step) });

mkdirSync(RECORDING_DIR, { recursive: true });
for (const file of readdirSync(RECORDING_DIR)) rmSync(RECORDING_DIR + file);
recordings.forEach((recording, i) => {
  const packed = gzipSync(JSON.stringify(recording), { level: 9 });
  writeFileSync(`${RECORDING_DIR}${i + 1}.json.gz`, packed);
  console.log(`${i + 1}.json.gz: ${Math.round(packed.length / 1000)} kB`);
});
console.log(`${region.stations.length} Haltestellen, ${region.lines.length} Linien`);
