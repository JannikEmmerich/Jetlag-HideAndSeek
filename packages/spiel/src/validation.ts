import { z } from 'zod';
import de from 'zod/v4/locales/de.js';

z.config(de());

/** Fasst die Fehler einer Prüfung zu wenigen lesbaren Zeilen zusammen. */
export function describeIssues(error: z.ZodError, limit = 5): string[] {
  const lines = error.issues.slice(0, limit).map((issue) => {
    const path = issue.path.map(String).join(' › ');
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  const more = error.issues.length - lines.length;
  return more > 0 ? [...lines, `und ${more} weitere Fehler`] : lines;
}

/** Ganze Zahl in Grenzen */
export const whole = ({ min, max }: { min: number; max: number }) =>
  z.number().int().min(min).max(max);
