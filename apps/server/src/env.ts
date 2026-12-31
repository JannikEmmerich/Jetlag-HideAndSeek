import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { DEFAULT_USER_AGENT } from '@app/spiel';

/** Einstellungen aus Umgebungsvariablen oder der Datei `.env`, erklärt in `.env.example`. */
export interface Env {
  port: number;
  hostPassword: string;
  dataDir: string;
  configDir: string;
  overpassUrl: string;
  /** null: Ortssuche ist aus */
  nominatimUrl: string | null;
  userAgent: string;
  mapStyle: string;
  /** Adressen und Netze von Proxys, die sagen dürfen, wer da kommt, oder OWN_NETWORK */
  proxies: string[];
}

/** Steht für alle Netze, in denen dieser Rechner ist. In Docker sind das die des Containers. */
export const OWN_NETWORK = 'eigenes-netz';

const proxy = z.union(
  [z.literal(OWN_NETWORK), z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()],
  'braucht Adressen wie 192.168.1.10 oder 10.0.0.0/8, getrennt durch Kommas',
);

const httpUrl = z.url({ protocol: /^https?$/, error: 'muss mit http:// oder https:// beginnen' });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST_PASSWORT: z
    .string({ error: 'fehlt. Kopiere .env.example nach .env und trage ein Passwort ein.' })
    .min(8, 'braucht mindestens 8 Zeichen. Trage es in die Datei .env ein.'),
  DATEN_ORDNER: z.string().default('daten'),
  CONFIG_ORDNER: z.string().default('config'),
  OVERPASS_URL: httpUrl.default('https://overpass-api.de/api/interpreter'),
  NOMINATIM_URL: httpUrl.optional(),
  USER_AGENT: z
    .string()
    .regex(/^[\x20-\x7e]+$/, 'darf keine Umlaute oder Sonderzeichen enthalten')
    .default(DEFAULT_USER_AGENT),
  KARTENSTIL_URL: httpUrl.default('https://tiles.openfreemap.org/styles/liberty'),
  PROXY_ADRESSE: z
    .string()
    .transform((list) => list.split(',').map((entry) => entry.trim()))
    .pipe(z.array(proxy))
    .default([]),
});

export class EnvError extends Error {
  override name = 'EnvError';
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Leere Einträge wie „NOMINATIM_URL=“ zählen als nicht gesetzt.
  const filled = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(filled);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${String(i.path[0])} ${i.message}`).join('\n'),
    );
  }
  const e = result.data;
  return {
    port: e.PORT,
    hostPassword: e.HOST_PASSWORT,
    dataDir: resolve(e.DATEN_ORDNER),
    configDir: resolve(e.CONFIG_ORDNER),
    overpassUrl: e.OVERPASS_URL,
    nominatimUrl: e.NOMINATIM_URL ?? null,
    userAgent: e.USER_AGENT,
    mapStyle: e.KARTENSTIL_URL,
    proxies: e.PROXY_ADRESSE,
  };
}

/** Lädt `.env` aus dem aktuellen Ordner, ohne schon gesetzte Variablen zu überschreiben. */
export function loadEnvFile(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}
