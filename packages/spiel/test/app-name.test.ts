import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { APP_NAME, DEFAULT_USER_AGENT } from '../src/index.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));

function filesIn(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    if (['node_modules', 'dist'].includes(name)) return [];
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

test('der Name der App steht nur an einer Stelle im Code', () => {
  const files = ['apps', 'config', 'packages', 'scripts', 'tests'].flatMap((d) => filesIn(join(root, d)));
  const hits = files
    .filter((file) => /\.(ts|tsx|mjs|css|html|json|yaml|svg|sh)$/.test(file))
    .filter((file) => readFileSync(file, 'utf8').includes(APP_NAME))
    .map((file) => relative(root, file));
  expect(hits).toEqual([join('packages', 'spiel', 'src', 'app-name.ts')]);
});

test('die Kennung für fremde Server besteht aus einfachen Zeichen', () => {
  expect(DEFAULT_USER_AGENT).toMatch(/^[\x20-\x7e]+$/);
});
