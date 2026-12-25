// Baut Server, Import-Skript und Oberfläche.
//   node scripts/build.mjs           alles
//   node scripts/build.mjs server    nur Server und Import-Skript
import { createHash } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const only = process.argv[2];
const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  logLevel: 'warning',
};

async function buildServer() {
  await rm('apps/server/dist', { recursive: true, force: true });
  // Eigener Code wird gebündelt, Pakete kommen zur Laufzeit aus node_modules.
  await build({
    ...common,
    entryPoints: ['main', 'import-worker', 'backup-cli'].map((name) => `apps/server/src/${name}.ts`),
    outdir: 'apps/server/dist',
    outExtension: { '.js': '.mjs' },
    plugins: [
      {
        name: 'pakete-extern',
        setup(b) {
          b.onResolve({ filter: /^[^./]/ }, ({ path, kind }) =>
            kind === 'entry-point' || path.startsWith('@app/') ? undefined : { external: true },
          );
        },
      },
    ],
    sourcemap: true,
  });
  // Das Import-Skript enthält alles, damit es als einzelne Datei läuft.
  await build({
    ...common,
    entryPoints: ['packages/import/src/cli.ts'],
    outfile: 'apps/server/dist/gebiet-import.mjs',
    target: 'node18',
    minifySyntax: true,
    legalComments: 'eof',
  });
}

async function buildWeb() {
  const vite = await import('vite');
  await vite.build({ root: 'apps/web', logLevel: 'warn' });

  // Der Service Worker muss wissen, welche Dateien er für das Funkloch aufhebt.
  const dist = 'apps/web/dist';
  const files = ['icon.svg', ...(await readdir(`${dist}/assets`)).map((name) => `assets/${name}`)];
  const version = createHash('sha256');
  for (const file of ['index.html', ...files]) version.update(await readFile(`${dist}/${file}`));
  await build({
    entryPoints: ['apps/web/worker/sw.ts'],
    outfile: `${dist}/sw.js`,
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    logLevel: 'warning',
    define: {
      APP_FILES: JSON.stringify(files.map((file) => `/${file}`)),
      APP_VERSION: JSON.stringify(version.digest('hex').slice(0, 12)),
    },
  });
}

await Promise.all([
  only === 'web' ? null : buildServer(),
  only === 'server' ? null : buildWeb(),
]);
