import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs, promisify } from 'node:util';
import { gzip } from 'node:zlib';
import {
  DEFAULT_USER_AGENT,
  defaultEdits,
  describeIssues,
  jobSchema,
  slug,
  stationProblems,
  type ImportJob,
} from '@app/spiel';
import { ImportError } from './errors.ts';
import { importRegion, type SourceSpec } from './run.ts';

/**
 * Das Import-Skript für den eigenen Rechner. Es wird zu einer einzigen Datei gebaut
 * und braucht nur Node. Alles andere steht in der Auftragsdatei aus der App.
 */

const SCRIPT = 'gebiet-import.mjs';
const DEFAULT_ENDPOINT = 'https://overpass-api.de/api/interpreter';

const HELP = `Lädt ein Spielgebiet aus OpenStreetMap und schreibt es in eine Datei.

Aufruf:
  node ${SCRIPT} auftrag.json
  node ${SCRIPT} auftrag.json --auszug region.osm.pbf

Die Auftragsdatei lädst du in der App herunter, das Ergebnis dort wieder hoch.

Optionen:
  --auszug DATEI      OSM-Auszug statt Overpass, zum Beispiel von
                      https://download.geofabrik.de oder https://download.bbbike.org
  --ausgabe DATEI     Name der Ergebnisdatei (sonst gebiet-NAME.json.gz)
  --overpass ADRESSE  anderer Overpass-Server (sonst ${DEFAULT_ENDPOINT})
  --user-agent TEXT   Kennung gegenüber dem Overpass-Server
  --hilfe             diese Hilfe
`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      auszug: { type: 'string' },
      ausgabe: { type: 'string' },
      overpass: { type: 'string', default: DEFAULT_ENDPOINT },
      'user-agent': { type: 'string', default: DEFAULT_USER_AGENT },
      hilfe: { type: 'boolean', default: false },
    },
  });
  if (values.hilfe || positionals.length !== 1) {
    console.log(HELP);
    if (!values.hilfe) process.exitCode = 2;
    return;
  }

  const job = await readJob(positionals[0]);
  const spec: SourceSpec = values.auszug
    ? { kind: 'extract', path: values.auszug }
    : { kind: 'overpass', endpoint: values.overpass, userAgent: values['user-agent'] };
  const abort = new AbortController();
  process.once('SIGINT', () => abort.abort(new ImportError('Abgebrochen.')));

  console.log(`Gebiet: ${job.name}`);
  const region = await importRegion(job, spec, { onStep: printStep, signal: abort.signal });
  finishStep();

  const output = values.ausgabe ?? `gebiet-${slug(job.name)}.json.gz`;
  const json = JSON.stringify(region);
  await writeFile(output, output.endsWith('.gz') ? await promisify(gzip)(json) : json);
  console.log(
    `\nFertig: ${region.stations.length} Haltestellen, ${region.lines.length} Linien, ${region.places.length} Orte.`,
  );
  for (const note of region.notes) console.log(`- ${note.text}`);
  const odd = new Set(stationProblems(region, defaultEdits(region)).map((p) => p.station)).size;
  if (odd > 0) {
    console.log(
      `- ${odd === 1 ? 'Eine Haltestelle' : `${odd} Haltestellen`} solltest du in der App prüfen. Dort kannst du sie umbenennen, zusammenlegen oder aufteilen.`,
    );
  }
  console.log(`\nLade diese Datei in der App hoch: ${output}`);
}

async function readJob(path: string): Promise<ImportJob> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new ImportError(
      error instanceof SyntaxError
        ? `${path} ist keine Auftragsdatei.`
        : `${path} lässt sich nicht lesen. Liegt die Auftragsdatei im selben Ordner?`,
    );
  }
  const result = jobSchema.safeParse(data);
  if (!result.success) {
    throw new ImportError(
      `${path} ist keine gültige Auftragsdatei:\n${describeIssues(result.error).join('\n')}`,
    );
  }
  return result.data;
}

let lastStep = '';

function printStep(step: string, share?: number, note?: string): void {
  if (note) {
    finishStep();
    console.log(`  ${note}`);
    return;
  }
  if (step !== lastStep) {
    finishStep();
    lastStep = step;
    process.stdout.write(step);
  }
  if (share !== undefined && process.stdout.isTTY) {
    process.stdout.write(`\r${step} ${Math.round(share * 100)} %`);
  }
}

function finishStep(): void {
  if (lastStep) process.stdout.write('\n');
  lastStep = '';
}

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error(`Dieses Skript braucht Node 22 oder neuer, hier läuft ${process.versions.node}.`);
  process.exitCode = 1;
} else {
  main().catch((error: unknown) => {
    finishStep();
    process.exitCode = 1;
    if (error instanceof ImportError) console.error(`Fehler: ${error.message}`);
    else if ((error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      console.error(`Der Aufruf stimmt nicht.\n\n${HELP}`);
    } else console.error(error);
  });
}
