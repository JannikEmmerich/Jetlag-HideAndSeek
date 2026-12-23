// Startet Server und Oberfläche für die Entwicklung. Beide laden bei Änderungen neu.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';

// Die Oberfläche braucht den PORT aus der .env, um Anfragen an den Server weiterzugeben.
if (existsSync('.env')) process.loadEnvFile('.env');

const server = spawn(
  process.execPath,
  ['--disable-warning=ExperimentalWarning', '--watch', 'apps/server/src/main.ts'],
  { stdio: 'inherit' },
);
const web = await createServer({ root: 'apps/web' });
await web.listen();
web.printUrls();

server.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => {
  server.kill();
  void web.close().then(() => process.exit(0));
});
