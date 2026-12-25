import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { restore, save, type Counts } from './backup.ts';
import { DbError, openDb } from './db.ts';
import { EnvError, loadEnvFile, readEnv } from './env.ts';

/**
 * Die Sicherung geht über Ein- und Ausgabe, damit sie auch aus einem Container heraus
 * gleich auf einem anderen Rechner landen kann:
 *   npm run -s sichern > sicherung.db
 *   npm run -s wiederherstellen < sicherung.db
 */
async function main(command: string): Promise<void> {
  loadEnvFile();
  const path = join(readEnv().dataDir, 'spiel.db');
  if (command === 'sichern') {
    if (process.stdout.isTTY) throw new DbError('Hänge an den Befehl an: > sicherung.db');
    const { file, counts } = save(path);
    process.stdout.write(file);
    console.error(`Gesichert: ${describe(counts)}`);
  } else {
    if (process.stdin.isTTY) throw new DbError('Hänge an den Befehl an: < sicherung.db');
    const db = openDb(path);
    const counts = restore(db, await buffer(process.stdin));
    db.close();
    console.error(`Ergänzt: ${describe(counts)}. Was schon da war, ist unverändert.`);
  }
}

function describe({ regions, finished_games: results }: Counts): string {
  return `${regions} ${regions === 1 ? 'Gebiet' : 'Gebiete'}, ${results} ${results === 1 ? 'Ergebnis' : 'Ergebnisse'}`;
}

main(process.argv[2]).catch((error: unknown) => {
  const known = error instanceof EnvError || error instanceof DbError;
  console.error(known ? error.message : error);
  process.exitCode = 1;
});
