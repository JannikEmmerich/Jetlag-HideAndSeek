import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { APP_NAME } from '@app/spiel';
import { parseInput } from './http-error.ts';

/** Alles, damit die App auf dem Home-Bildschirm eines Handys landet und dort startet. */

const keySchema = z.object({ key: z.string().regex(/^[\w-]{20,100}$/) });

const MANIFEST_PATH = '/api/manifest';

export function addInstallRoutes(app: FastifyInstance, webDir: string | undefined): void {
  const manifest = (startUrl: string) => ({
    id: '/',
    name: APP_NAME,
    short_name: APP_NAME,
    lang: 'de',
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#f2f6f5',
    theme_color: '#f2f6f5',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icon-512.png', type: 'image/png', sizes: '512x512' },
      { src: '/icon-maskable.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
    ],
  });

  app.get(MANIFEST_PATH, (_request, reply) =>
    reply.type('application/manifest+json').send(manifest('/')),
  );

  // Auf dem iPhone teilt die App auf dem Home-Bildschirm ihren Speicher nicht mit Safari.
  // Deshalb steckt der persönliche Schlüssel in der Adresse, mit der sie startet.
  app.get(`${MANIFEST_PATH}/:key`, (request, reply) => {
    const { key } = parseInput(keySchema, request.params);
    return reply.type('application/manifest+json').send(manifest(`/start/${key}`));
  });

  if (!webDir) return;
  app.get('/start/:key', async (request, reply) => {
    const page = await readFile(join(webDir, 'index.html'), 'utf8');
    const parsed = keySchema.safeParse(request.params);
    const own = parsed.success ? `${MANIFEST_PATH}/${parsed.data.key}` : MANIFEST_PATH;
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(page.replace(`href="${MANIFEST_PATH}"`, `href="${own}"`));
  });
}

/** Übliche Adressen in Heimnetzen. 172.x nutzt auch Docker, deshalb zuletzt. */
const HOME_NETWORKS = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];

/** Die Adresse dieses Rechners im WLAN, falls er eine hat */
export function lanAddress(interfaces = networkInterfaces()): string | null {
  const addresses = Object.values(interfaces)
    .flatMap((list) => list ?? [])
    .filter((entry) => !entry.internal && entry.family === 'IPv4')
    .map((entry) => entry.address);
  for (const network of HOME_NETWORKS) {
    const address = addresses.find((a) => network.test(a));
    if (address) return address;
  }
  return null;
}
