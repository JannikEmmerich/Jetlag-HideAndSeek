import type { MapVersion, Region, RegionEdits } from '@app/spiel';
import { api } from '../lib/api.ts';

/** Gebietsdaten fürs Spiel. Einmal geladen, bleiben sie auch im Funkloch verfügbar. */

const CACHE = 'gebiet';

export async function loadRegion(
  { region, edits }: MapVersion,
  key: string,
): Promise<{ region: Region; edits: RegionEdits }> {
  const paths = [`region/${region}`, `edits/${edits}`];
  const [data, own] = await Promise.all(paths.map((path) => fromCacheOrServer(path, key)));
  void dropOthers(paths);
  return { region: data as Region, edits: own as RegionEdits };
}

async function fromCacheOrServer(path: string, key: string): Promise<unknown> {
  // Den Zwischenspeicher gibt es nur über HTTPS. Sonst bleibt der normale des Browsers.
  const cache = await openCache();
  const stored = await cache?.match(`/${path}`);
  if (stored) return stored.json();
  const response = await api.playData(path, key);
  await cache?.put(`/${path}`, response.clone()).catch(() => {});
  return response.json();
}

async function openCache(): Promise<Cache | undefined> {
  try {
    return await self.caches?.open(CACHE);
  } catch {
    return undefined;
  }
}

/** Gebiete aus früheren Spielen brauchen keinen Platz mehr. */
async function dropOthers(paths: string[]): Promise<void> {
  const cache = await openCache();
  for (const request of (await cache?.keys()) ?? []) {
    const path = new URL(request.url).pathname.slice(1);
    if (!paths.includes(path)) await cache?.delete(request);
  }
}
