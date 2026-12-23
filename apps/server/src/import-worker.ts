import { parentPort, workerData } from 'node:worker_threads';
import { ImportError, importRegion, type SourceSpec } from '@app/import';
import type { ImportJob } from '@app/spiel';

/**
 * Führt den Import in einem eigenen Thread aus. Das Einlesen eines Auszugs rechnet
 * viele Sekunden lang und würde sonst laufende Spiele anhalten.
 */

export interface WorkerInput {
  job: ImportJob;
  spec: SourceSpec;
}

export type WorkerMessage =
  | { type: 'step'; step: string; share: number | null }
  | { type: 'done'; json: string }
  | { type: 'failed'; message: string; expected: boolean };

const { job, spec } = workerData as WorkerInput;
const post = (message: WorkerMessage) => parentPort!.postMessage(message);

try {
  const region = await importRegion(job, spec, {
    onStep: (step, share) => post({ type: 'step', step, share: share ?? null }),
  });
  post({ type: 'done', json: JSON.stringify(region) });
} catch (error) {
  const expected = error instanceof ImportError;
  post({
    type: 'failed',
    message: expected ? error.message : String((error as Error).stack ?? error),
    expected,
  });
}
