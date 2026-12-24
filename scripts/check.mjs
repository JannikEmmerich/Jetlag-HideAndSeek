// Prüft die Typen in allen Teilen des Projekts gleichzeitig.
import { spawn } from 'node:child_process';

const projects = ['packages/spiel', 'packages/import', 'apps/server', 'apps/web', 'apps/web/worker', 'tests'];
const tsc = 'node_modules/typescript/bin/tsc';

const codes = await Promise.all(
  projects.map(
    (project) =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [tsc, '-p', project], { stdio: 'inherit' });
        child.on('close', resolve);
      }),
  ),
);
process.exitCode = codes.some((code) => code !== 0) ? 1 : 0;
