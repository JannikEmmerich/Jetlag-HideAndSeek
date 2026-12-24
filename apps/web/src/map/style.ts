import type { SourceSpecification, StyleSpecification } from 'maplibre-gl';
import { deviceStorage, readJson, writeJson } from '../lib/storage.ts';

const STORED = 'kartenstil';
/** Der Kartendienst tauscht seine Kacheln etwa wöchentlich aus. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const TIMEOUT_WITH_STORED_MS = 3_000;

interface StoredStyle {
  url: string;
  at: number;
  style: StyleSpecification;
}

/**
 * Lädt den Kartenstil. Im Funkloch gilt der vom letzten Mal, dann zeigt die Karte wenigstens
 * die Kacheln, die der Browser noch hat. null: Es gibt keinen.
 */
export async function loadStyle(url: string): Promise<StyleSpecification | null> {
  const stored = readJson<StoredStyle | null>(deviceStorage, STORED, null);
  const usable = stored !== null && stored.url === url && Date.now() - stored.at < MAX_AGE_MS;
  try {
    const signal = AbortSignal.timeout(usable ? TIMEOUT_WITH_STORED_MS : TIMEOUT_MS);
    const style = await fetchStyle(url, signal);
    writeJson(deviceStorage, STORED, { url, at: Date.now(), style } satisfies StoredStyle);
    return style;
  } catch {
    return usable ? stored.style : null;
  }
}

async function fetchStyle(url: string, signal: AbortSignal): Promise<StyleSpecification> {
  const style = await fetchJson<StyleSpecification>(url, signal);
  for (const layer of style.layers) {
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      layer.layout['text-field'] = germanNames(layer.layout['text-field']);
    }
  }
  const sources = Object.entries(style.sources).map(
    async ([id, source]) => [id, await withTiles(source, signal)] as const,
  );
  return { ...style, sources: Object.fromEntries(await Promise.all(sources)) };
}

/** Der Kartenstil bevorzugt englische Namen, wir deutsche. Sonst gilt der Name vor Ort. */
function germanNames<T>(expression: T): T {
  if (!Array.isArray(expression)) return expression;
  if (expression[0] === 'get' && expression[1] === 'name_en') return ['get', 'name:de'] as T;
  return expression.map(germanNames) as T;
}

const TILE_FIELDS = [
  'tiles',
  'minzoom',
  'maxzoom',
  'attribution',
  'bounds',
  'scheme',
  'tileSize',
  'encoding',
];

/**
 * Trägt die Adressen der Kacheln gleich in den Stil ein. MapLibre lädt sie sonst selbst
 * nach und versucht es nach einem Fehlschlag kein zweites Mal.
 */
async function withTiles(source: SourceSpecification, signal: AbortSignal): Promise<SourceSpecification> {
  const isTiled = source.type === 'vector' || source.type === 'raster' || source.type === 'raster-dem';
  if (!isTiled || !source.url) return source;
  const { url, ...own } = source;
  const tileJson = await fetchJson<Record<string, unknown>>(url, signal);
  const fields = Object.entries(tileJson).filter(([name]) => TILE_FIELDS.includes(name));
  return { ...Object.fromEntries(fields), ...own };
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}
