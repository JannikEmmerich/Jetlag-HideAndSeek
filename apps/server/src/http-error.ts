import type { z } from 'zod';
import { describeIssues } from '@app/spiel';

/** Fehler, dessen Meldung unverändert in der Oberfläche erscheint. */
export class HttpError extends Error {
  override name = 'HttpError';
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Prüft Angaben aus einer Anfrage und meldet Fehler verständlich zurück. */
export function parseInput<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  throw new HttpError(400, describeIssues(result.error, 3).join('; '));
}
