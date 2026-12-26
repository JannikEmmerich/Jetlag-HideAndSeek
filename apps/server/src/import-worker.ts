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
  | { type: 'step'; step: string; share: number | null; note: string | null }
  | { type: 'done'; json: string }
  /** `detail` steht nur im Protokoll. Ohne `message` war der Fehler nicht vorgesehen. */
  | { type: 'failed'; message: string | null; detail: string | null };

const { job, spec } = workerData as WorkerInput;
const post = (message: WorkerMessage) => parentPort!.postMessage(message);

try {
  const region = await importRegion(job, spec, {
    onStep: (step, share, note) =>
      post({ type: 'step', step, share: share ?? null, note: note ?? null }),
  });
  post({ type: 'done', json: JSON.stringify(region) });
} catch (error) {
  const expected = error instanceof ImportError;
  const cause: unknown = expected ? error.cause : error;
  post({
    type: 'failed',
    message: expected ? error.message : null,
    detail: cause === undefined ? null : cause instanceof Error ? (cause.stack ?? cause.message) : String(cause),
  });
}
