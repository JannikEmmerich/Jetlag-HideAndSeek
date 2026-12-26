import { z } from 'zod';
import { adminLevelSchema, idSchema, type AdminCountryConfig, type PlaceReference } from './config.ts';
import type { Result } from './game/results.ts';
import type { GameSize, SizeDefaults } from './game/settings.ts';
import type { Round, Team } from './game/state.ts';
import type { Bbox, LonLat, MultiPolygonCoords } from './geo.ts';
import { areaSchema, regionNameSchema, type Region } from './region.ts';

/** Was Server und Oberfläche sich über HTTP schicken. */

export interface AppInfo {
  name: string;
  /** Ist dieses Gerät als Host angemeldet? */
  host: boolean;
  mapStyle: string;
  /** Startwerte je Spielgröße */
  sizes: SizeDefaults;
  /** Öffentlicher Schlüssel, mit dem Browser Push-Nachrichten dieses Servers erkennen */
  pushKey: string;
  /**
   * Adresse des Servers im eigenen Netz, wenn die Seite über „localhost“ geöffnet ist.
   * Mit „localhost“ im Link kämen Handys nicht ins Spiel.
   */
  lanOrigin: string | null;
}

export interface ExtractInfo {
  file: string;
  sizeMb: number;
}

/** Alles, was das Formular für ein neues Gebiet braucht */
export interface SetupInfo {
  modes: { id: string; name: string; always: boolean }[];
  placeTypes: { id: string; name: string; plural: string; reference: PlaceReference }[];
  countries: AdminCountryConfig[];
  /** Ortssuche ist nur an, wenn der Betreiber einen Nominatim-Server eingetragen hat. */
  search: boolean;
  overpass: string;
  extracts: ExtractInfo[];
}

export interface SearchHit {
  /** Kennung für die Abfrage des Umrisses, zum Beispiel „R62518“ */
  osm: string;
  name: string;
  detail: string;
  position: LonLat;
  bbox: Bbox;
  /** false: Der Treffer ist nur ein Punkt oder eine Linie. */
  mayHaveOutline: boolean;
  /** Ländercode nach ISO 3166 in Kleinbuchstaben, zum Beispiel „de“ */
  country: string | null;
}

export interface Outline {
  name: string;
  /** null: In OSM ist für den Ort keine Fläche eingetragen. */
  area: MultiPolygonCoords | null;
}

export const importRequestSchema = z.object({
  name: regionNameSchema,
  area: areaSchema,
  selectedModes: z.array(idSchema).min(1, 'Wähle mindestens ein Verkehrsmittel').max(30),
  placeTypes: z.array(idSchema).max(60),
  adminLevels: z.array(adminLevelSchema).max(12),
});

export type ImportRequest = z.infer<typeof importRequestSchema>;

export const importStartSchema = z.object({
  request: importRequestSchema,
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('overpass') }),
    z.object({ kind: z.literal('extract'), file: z.string().min(1).max(200) }),
  ]),
});

export type ImportStart = z.infer<typeof importStartSchema>;

export type ImportState =
  | { status: 'idle' }
  | {
      status: 'running';
      name: string;
      startedAt: string;
      /** Erledigte Schritte, der letzte läuft gerade */
      steps: string[];
      share: number | null;
      /** Warum der laufende Schritt gerade hakt */
      note: string | null;
    }
  | { status: 'done'; name: string; regionId: string }
  | { status: 'failed'; name: string; message: string };

export interface RegionSummary {
  id: string;
  name: string;
  createdAt: string;
  source: Region['source'];
  areaKm2: number;
  stations: number;
  lines: number;
  places: number;
}

/** Alle Spiele auf dem Server, die neuesten zuerst. Ein Versteck steht hier nie. */
export interface GameList {
  games: GameSummary[];
  finished: FinishedGame[];
}

export interface GameSummary {
  id: string;
  code: string;
  region: string;
  size: GameSize;
  testMode: boolean;
  createdAt: string;
  players: number;
  /** null: gerade läuft keine Runde */
  phase: Round['phase'] | null;
  ended: boolean;
}

/** Was von einem Spiel übrig bleibt, wenn alles andere gelöscht ist */
export interface FinishedGame {
  id: string;
  region: string;
  endedAt: string;
  results: Omit<Result, 'station'>[];
}

/** Was jemand mit dem Spielcode vor dem Beitritt sieht */
export interface JoinInfo {
  code: string;
  region: string;
  testMode: boolean;
  teams: (Team & { members: string[] })[];
  /** Das Team, das sich gerade versteckt */
  hidingTeam: string | null;
  ended: boolean;
}

/** Der persönliche Schlüssel. Wer ihn hat, spielt als diese Person. */
export interface JoinResult {
  key: string;
}

/** Wem ein persönlicher Schlüssel gehört */
export interface AccessInfo {
  name: string;
  code: string;
  region: string;
}
