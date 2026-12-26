import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SourceSpec } from '@app/import';
import {
  FORMAT_VERSION,
  JOB_FORMAT,
  type AppConfig,
  type ExtractInfo,
  type ImportJob,
  type ImportRequest,
  type ImportState,
  type Region,
} from '@app/spiel';
import { HttpError } from './http-error.ts';
import type { WorkerInput, WorkerMessage } from './import-worker.ts';
import type { RegionStore } from './regions.ts';

/** Startet Importe im Hintergrund, immer nur einen gleichzeitig. */
export class ImportRunner {
  private readonly regions: RegionStore;
  private readonly logError: (message: string) => void;
  private worker: Worker | null = null;
  private current: ImportState = { status: 'idle' };

  constructor(regions: RegionStore, logError: (message: string) => void) {
    this.regions = regions;
    this.logError = logError;
  }

  get state(): ImportState {
    return this.current;
  }

  start(job: ImportJob, spec: SourceSpec): void {
    if (this.current.status === 'running') {
      throw new HttpError(409, `Es läuft schon ein Import („${this.current.name}“).`);
    }
    const { name } = job;
    const running: Extract<ImportState, { status: 'running' }> = {
      status: 'running',
      name,
      startedAt: new Date().toISOString(),
      steps: [],
      share: null,
      note: null,
    };
    this.current = running;

    // Aus den Quellen läuft der Server als .ts, nach dem Bauen als .mjs.
    const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'mjs';
    const worker = new Worker(new URL(`./import-worker.${extension}`, import.meta.url), {
      workerData: { job, spec } satisfies WorkerInput,
    });
    this.worker = worker;
    const isCurrent = () => this.worker === worker;
    const fail = (message: string) => {
      if (!isCurrent()) return;
      this.worker = null;
      this.current = { status: 'failed', name, message };
    };

    worker.on('message', (message: WorkerMessage) => {
      if (!isCurrent()) return;
      if (message.type === 'step') {
        if (running.steps.at(-1) !== message.step) running.steps.push(message.step);
        running.share = message.share;
        running.note = message.note;
      } else if (message.type === 'done') {
        this.regions
          .add(JSON.parse(message.json) as Region)
          .then((summary) => {
            if (!isCurrent()) return;
            this.worker = null;
            this.current = { status: 'done', name, regionId: summary.id };
          })
          .catch((error: unknown) => {
            this.logError(String(error));
            fail('Das Gebiet ließ sich nicht speichern. Ist noch Platz auf dem Server?');
          });
      } else {
        if (message.detail) this.logError(message.detail);
        fail(message.message ?? UNEXPECTED);
      }
    });
    worker.on('error', (error: unknown) => {
      this.logError(String(error));
      const memory = (error as { code?: string }).code === 'ERR_WORKER_OUT_OF_MEMORY';
      fail(memory ? OUT_OF_MEMORY : UNEXPECTED);
    });
    worker.on('exit', (code) => {
      if (code !== 0) fail(UNEXPECTED);
    });
  }

  /** Bricht einen laufenden Import ab oder räumt das letzte Ergebnis weg. */
  async clear(): Promise<void> {
    const { worker } = this;
    this.worker = null;
    this.current = { status: 'idle' };
    await worker?.terminate();
  }
}

const UNEXPECTED =
  'Beim Import ist ein unerwarteter Fehler aufgetreten. Einzelheiten stehen im Protokoll des Servers.';
const OUT_OF_MEMORY =
  'Der Speicher des Servers reicht für diesen Import nicht. Starte das Import-Skript auf deinem Rechner oder nimm einen kleineren OSM-Auszug.';

/** Ergänzt die Angaben des Hosts um die Regeln aus den Konfigurationsdateien. */
export function createJob(request: ImportRequest, config: AppConfig): ImportJob {
  const modes = config.modes.filter((m) => m.always || request.selectedModes.includes(m.id));
  const unknownMode = request.selectedModes.find((id) => !config.modes.some((m) => m.id === id));
  const unknownType = request.placeTypes.find((id) => !config.placeTypes.some((t) => t.id === id));
  if (unknownMode ?? unknownType) {
    throw new HttpError(
      400,
      `„${unknownMode ?? unknownType}“ steht nicht mehr in der Konfiguration. Lade die Seite neu.`,
    );
  }
  return {
    format: JOB_FORMAT,
    version: FORMAT_VERSION,
    name: request.name,
    area: request.area,
    modes: modes.map(({ id, name, filter }) => ({ id, name, filter })),
    selectedModes: request.selectedModes,
    sameNameRadiusM: config.sameNameRadiusM,
    placeTypes: config.placeTypes.filter((t) => request.placeTypes.includes(t.id)),
    adminLevels: request.adminLevels,
  };
}

/** OSM-Auszüge, die der Betreiber in den Ordner `auszuege` gelegt hat */
export async function listExtracts(directory: string): Promise<ExtractInfo[]> {
  const files = await readdir(directory).catch(() => [] as string[]);
  const extracts = await Promise.all(
    files
      .filter((file) => file.endsWith('.osm.pbf'))
      .map(async (file) => ({
        file,
        sizeMb: Math.round((await stat(join(directory, file))).size / 1e6),
      })),
  );
  return extracts.sort((a, b) => a.file.localeCompare(b.file, 'de'));
}
