import { existsSync, mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME } from '@app/spiel';
import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { DbError, openDb } from './db.ts';
import { EnvError, loadEnvFile, readEnv } from './env.ts';

async function main(): Promise<void> {
  loadEnvFile();
  const env = readEnv();
  const config = loadConfig(env.configDir);
  // Darin stehen Standorte. Andere Benutzer dieses Rechners gehen sie nichts an.
  mkdirSync(env.dataDir, { recursive: true, mode: 0o700 });
  const db = openDb(join(env.dataDir, 'spiel.db'));

  // Gebaut liegt diese Datei in apps/server/dist, in der Entwicklung in apps/server/src.
  const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
  const hasWeb = existsSync(join(webDir, 'index.html'));
  const app = await buildApp({
    env,
    config,
    db,
    logger: true,
    webDir: hasWeb ? webDir : undefined,
    scriptFile: fileURLToPath(new URL('../dist/gebiet-import.mjs', import.meta.url)),
  });
  // Leer heißt: IPv6 und IPv4 auf allen Adressen. Mit „::“ bräche der Start ohne IPv6 ab.
  await app.listen({ port: env.port, host: '' });
  const { port } = app.server.address() as AddressInfo;
  console.log(`${APP_NAME} läuft auf http://localhost:${port}`);
  if (!env.nominatimUrl) {
    console.log('Die Ortssuche ist aus. Wie du sie einschaltest, steht in .env.example.');
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app.close().then(() => {
        db.close();
        process.exit(0);
      });
    });
  }
}

main().catch((error: unknown) => {
  const known = [EnvError, ConfigError, DbError].some((kind) => error instanceof kind);
  const inUse = (error as { code?: string }).code === 'EADDRINUSE';
  if (inUse) console.error('Der Port ist schon belegt. Trage in .env einen anderen PORT ein.');
  else console.error(known ? (error as Error).message : error);
  process.exit(1);
});
