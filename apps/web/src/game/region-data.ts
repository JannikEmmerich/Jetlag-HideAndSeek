import { useCallback } from 'react';
import type { MapVersion, Region, RegionEdits } from '@app/spiel';
import { api } from '../lib/api.ts';
import { useLoad, type Loadable } from '../lib/use-async.ts';

/** Gebietsdaten fürs Spiel. Einmal geladen, bleiben sie auch im Funkloch verfügbar. */
export interface PlayedRegion {
  region: Region;
  edits: RegionEdits;
}

const CACHE = 'gebiet';
const loaded = new Map<string, Promise<unknown>>();

export function usePlayedRegion(
  { region, edits }: MapVersion,
  key: string,
): [Loadable<PlayedRegion>, () => void] {
  return useLoad(useCallback(() => load(region, edits, key), [region, edits, key]));
}

/** Holt die Daten schon in der Lobby aufs Handy, solange das Netz noch gut ist. */
export function preloadRegion(region: string, edits: string, key: string): void {
  load(region, edits, key).catch(() => {});
}

async function load(region: string, edits: string, key: string): Promise<PlayedRegion> {
  const paths = [`region/${region}`, `edits/${edits}`];
  const [data, own] = await Promise.all(paths.map((path) => once(path, key)));
  void dropOthers(paths);
  return { region: data as Region, edits: own as RegionEdits };
}

function once(path: string, key: string): Promise<unknown> {
  let data = loaded.get(path);
  if (!data) {
    data = fromCacheOrServer(path, key);
    loaded.set(path, data);
    // Ein Fehlversuch darf den nächsten nicht verhindern.
    data.catch(() => loaded.delete(path));
  }
  return data;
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
    return await window.caches?.open(CACHE);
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
