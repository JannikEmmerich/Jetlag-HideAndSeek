import { z } from 'zod';
import { areaSchema, type Outline, type SearchHit } from '@app/spiel';
import type { Db } from './db.ts';
import { HttpError } from './http-error.ts';

/**
 * Ortssuche über Nominatim. Die Nutzungsregeln verlangen für die ganze App höchstens
 * eine Anfrage pro Sekunde, einen eigenen User-Agent und zwischengespeicherte Ergebnisse:
 * https://operations.osmfoundation.org/policies/nominatim/
 */

const MIN_INTERVAL_MS = 1100;
const CACHE_DAYS = 30;
const CACHE_ENTRIES = 1000;
const TIMEOUT_MS = 15_000;

const number = z.coerce.number();

const hitSchema = z.object({
  osm_type: z.enum(['node', 'way', 'relation']).optional(),
  osm_id: z.number().int().optional(),
  lat: number,
  lon: number,
  name: z.string().default(''),
  display_name: z.string(),
  /** Süd, Nord, West, Ost */
  boundingbox: z.tuple([number, number, number, number]),
  address: z.object({ country_code: z.string().optional() }).optional(),
});

const lookupSchema = z.array(
  z.object({
    name: z.string().default(''),
    display_name: z.string(),
    geojson: z.object({ type: z.string(), coordinates: z.unknown() }).optional(),
  }),
);

export interface NominatimOptions {
  url: string;
  userAgent: string;
  db: Db;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class Nominatim {
  private readonly options: Required<NominatimOptions>;
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequest = 0;

  constructor(options: NominatimOptions) {
    this.options = {
      fetch: globalThis.fetch,
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      ...options,
    };
  }

  async search(query: string): Promise<SearchHit[]> {
    const text = query.trim().replace(/\s+/g, ' ');
    const params = {
      q: text,
      format: 'jsonv2',
      addressdetails: '1',
      limit: '8',
      'accept-language': 'de',
    };
    const data = await this.get(`suche:${text.toLowerCase()}`, 'search', params);
    const hits = z.array(hitSchema).safeParse(data);
    if (!hits.success) throw unreadable();
    return hits.data.flatMap((hit): SearchHit[] => {
      if (!hit.osm_type || !hit.osm_id) return [];
      const [south, north, west, east] = hit.boundingbox;
      const name = hit.name || hit.display_name.split(',')[0];
      return [
        {
          osm: `${hit.osm_type[0].toUpperCase()}${hit.osm_id}`,
          name,
          detail: hit.display_name.startsWith(`${name}, `)
            ? hit.display_name.slice(name.length + 2)
            : hit.display_name,
          position: [hit.lon, hit.lat],
          bbox: [west, south, east, north],
          mayHaveOutline: hit.osm_type !== 'node',
          country: hit.address?.country_code ?? null,
        },
      ];
    });
  }

  async outline(osm: string): Promise<Outline> {
    const params = {
      osm_ids: osm,
      format: 'jsonv2',
      polygon_geojson: '1',
      'accept-language': 'de',
    };
    const data = lookupSchema.safeParse(await this.get(`umriss:${osm}`, 'lookup', params));
    if (!data.success) throw unreadable();
    const [place] = data.data;
    if (!place) throw new HttpError(404, 'Diesen Ort kennt der Suchdienst nicht mehr.');
    const name = place.name || place.display_name.split(',')[0];
    const { geojson } = place;
    const coordinates =
      geojson?.type === 'Polygon'
        ? [geojson.coordinates]
        : geojson?.type === 'MultiPolygon'
          ? geojson.coordinates
          : null;
    if (coordinates === null) return { name, area: null };
    const area = areaSchema.safeParse(coordinates);
    if (area.success) return { name, area: area.data };
    const [reason] = area.error.issues;
    throw new HttpError(422, `„${name}“ geht nicht als Spielgebiet. ${reason.message}.`);
  }

  /** Fragt den Zwischenspeicher, sonst den Dienst. Anfragen laufen streng nacheinander. */
  private get(key: string, path: string, params: Record<string, string>): Promise<unknown> {
    const { db, now } = this.options;
    const cached = db
      .prepare('SELECT value FROM geocode_cache WHERE key = ? AND created_at > ?')
      .get(key, now() - CACHE_DAYS * 86_400_000) as { value: string } | undefined;
    if (cached) return Promise.resolve(JSON.parse(cached.value));

    const result = this.queue.then(async () => {
      const wait = this.lastRequest + MIN_INTERVAL_MS - now();
      if (wait > 0) await this.options.sleep(wait);
      this.lastRequest = now();
      const value = await this.request(path, params);
      db.prepare('INSERT OR REPLACE INTO geocode_cache (key, value, created_at) VALUES (?, ?, ?)').run(
        key,
        JSON.stringify(value),
        now(),
      );
      db.prepare(
        'DELETE FROM geocode_cache WHERE key NOT IN (SELECT key FROM geocode_cache ORDER BY created_at DESC LIMIT ?)',
      ).run(CACHE_ENTRIES);
      return value;
    });
    this.queue = result.catch(() => {});
    return result;
  }

  private async request(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(path, this.options.url.replace(/\/?$/, '/'));
    url.search = new URLSearchParams(params).toString();
    let response: Response;
    try {
      response = await this.options.fetch(url, {
        headers: { 'User-Agent': this.options.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new HttpError(502, `Die Ortssuche (${url.host}) antwortet nicht. Zeichne die Fläche selbst oder versuch es später.`);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new HttpError(502, `Die Ortssuche (${url.host}) hat die Anfrage abgelehnt (HTTP ${response.status}).`);
    }
    try {
      return await response.json();
    } catch {
      throw unreadable();
    }
  }
}

function unreadable(): HttpError {
  return new HttpError(502, 'Die Ortssuche hat keine lesbaren Daten geschickt.');
}
