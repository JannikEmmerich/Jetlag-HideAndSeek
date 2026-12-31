import { createHash, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gunzipSync, gzip } from 'node:zlib';
import {
  activeLineIds,
  activePlaces,
  activeStations,
  defaultEdits,
  describeIssues,
  regionSchema,
  World,
  type MapVersion,
  type Region,
  type RegionEdits,
  type RegionSummary,
} from '@app/spiel';
import type { Db } from './db.ts';
import { HttpError } from './http-error.ts';
import { SharedData } from './shared-data.ts';

/** Gespeicherte Spielgebiete. Die Importdaten liegen gepackt in der Datenbank. */

/** So groß darf eine Gebietsdatei entpackt sein. */
const MAX_UNPACKED_BYTES = 150 * 1024 * 1024;
/** So viele Gebiete bleiben ausgepackt. Ganz Deutschland belegt bis zu 400 MB. */
const MAX_WORLDS = 2;

interface Row {
  id: string;
  name: string;
  created_at: number;
  info: string;
  edits: string;
}

type StoredInfo = Omit<RegionSummary, 'id' | 'name' | 'createdAt'>;

export class RegionStore {
  private readonly db: Db;
  private readonly random: (size: number) => Buffer;
  /** Das zuletzt benutzte steht hinten. */
  private readonly worlds = new Map<string, World>();
  private readonly packed = new SharedData();

  constructor(db: Db, random: (size: number) => Buffer = randomBytes) {
    this.db = db;
    this.random = random;
  }

  list(): RegionSummary[] {
    const rows = this.db
      .prepare('SELECT id, name, created_at, info, edits FROM regions ORDER BY created_at DESC, id')
      .all() as Row[];
    return rows.map(summaryOf);
  }

  get(id: string): { summary: RegionSummary; edits: RegionEdits } {
    const row = this.db
      .prepare('SELECT id, name, created_at, info, edits FROM regions WHERE id = ?')
      .get(id) as Row | undefined;
    if (!row) throw notFound();
    return { summary: summaryOf(row), edits: JSON.parse(row.edits) as RegionEdits };
  }

  /** Die Importdaten, mit gzip gepackt */
  packedData(id: string): Buffer {
    const select = this.db.prepare('SELECT data FROM regions WHERE id = ?').pluck();
    const data = this.packed.get(id, () => (select.get(id) as Buffer | undefined) ?? null);
    if (!data) throw notFound();
    return data;
  }

  /** Einstellungen des Hosts, wie sie gerade sind, mit einer Kennung für diesen Stand */
  snapshot(id: string): { version: MapVersion; edits: RegionEdits } {
    const { summary, edits } = this.get(id);
    const hash = createHash('sha256').update(JSON.stringify(edits)).digest('hex');
    return { version: { region: id, edits: hash.slice(0, 16), name: summary.name }, edits };
  }

  /** Das Gebiet mit diesen Einstellungen, für alle Spiele darin dasselbe */
  world(version: MapVersion, edits: RegionEdits): World {
    const key = `${version.region}/${version.edits}`;
    const world = this.worlds.get(key) ?? new World(this.unpack(version.region), edits);
    this.worlds.delete(key);
    this.worlds.set(key, world);
    if (this.worlds.size > MAX_WORLDS) this.worlds.delete([...this.worlds.keys()][0]);
    return world;
  }

  private unpack(id: string): Region {
    return JSON.parse(gunzipSync(this.packedData(id)).toString('utf8')) as Region;
  }

  async load(id: string): Promise<Region> {
    const json = await promisify(gunzip)(this.packedData(id));
    return JSON.parse(json.toString('utf8')) as Region;
  }

  async add(region: Region): Promise<RegionSummary> {
    const { edits = defaultEdits(region), ...data } = region;
    const packed = await promisify(gzip)(JSON.stringify(data));
    const id = this.random(6).toString('hex');
    this.db
      .prepare(
        'INSERT INTO regions (id, name, created_at, data, info, edits) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        region.name,
        Date.parse(region.createdAt),
        packed,
        JSON.stringify(infoOf(region, edits)),
        JSON.stringify(edits),
      );
    return this.get(id).summary;
  }

  /** Prüft eine hochgeladene Datei und speichert sie. */
  async addFile(file: Buffer): Promise<RegionSummary> {
    return this.add(await parseRegionFile(file));
  }

  async setEdits(id: string, edits: RegionEdits): Promise<RegionSummary> {
    const region = await this.load(id);
    this.db
      .prepare('UPDATE regions SET edits = ?, info = ? WHERE id = ?')
      .run(JSON.stringify(edits), JSON.stringify(infoOf(region, edits)), id);
    return this.get(id).summary;
  }

  rename(id: string, name: string): RegionSummary {
    const { changes } = this.db.prepare('UPDATE regions SET name = ? WHERE id = ?').run(name, id);
    if (changes === 0) throw notFound();
    return this.get(id).summary;
  }

  remove(id: string): void {
    const game = this.db.prepare('SELECT code FROM games WHERE region_id = ?').get(id) as
      | { code: string }
      | undefined;
    if (game) {
      throw new HttpError(
        409,
        `Dieses Gebiet gehört zum Spiel ${game.code}. Lösche zuerst das Spiel.`,
      );
    }
    const { changes } = this.db.prepare('DELETE FROM regions WHERE id = ?').run(id);
    this.packed.forget(id);
    if (changes === 0) throw notFound();
  }

  /** Gebietsdatei zum Herunterladen, mit den Streichungen des Hosts */
  async exportFile(id: string): Promise<{ name: string; file: Buffer }> {
    const { summary, edits } = this.get(id);
    const region: Region = { ...(await this.load(id)), name: summary.name, edits };
    return { name: summary.name, file: await promisify(gzip)(JSON.stringify(region)) };
  }
}

export async function parseRegionFile(file: Buffer): Promise<Region> {
  let json = file;
  if (file[0] === 0x1f && file[1] === 0x8b) {
    try {
      json = await promisify(gunzip)(file, { maxOutputLength: MAX_UNPACKED_BYTES });
    } catch (error) {
      const tooBig = (error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE';
      throw new HttpError(
        400,
        tooBig
          ? 'Die Datei ist entpackt zu groß.'
          : 'Die Datei ist beschädigt und lässt sich nicht entpacken. Lade sie noch einmal hoch oder starte das Skript neu.',
      );
    }
  }
  let data: unknown;
  try {
    data = JSON.parse(json.toString('utf8'));
  } catch {
    throw new HttpError(
      400,
      'Das ist keine Gebietsdatei. Erwartet wird die Datei „gebiet-….json.gz“, die das Import-Skript geschrieben hat.',
    );
  }
  const format = (data as { format?: unknown } | null)?.format;
  if (format === 'import-auftrag') {
    throw new HttpError(
      400,
      'Das ist die Auftragsdatei. Starte damit zuerst das Import-Skript und lade dann dessen Ergebnis hoch.',
    );
  }
  const result = regionSchema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      400,
      `Die Gebietsdatei ist nicht in Ordnung: ${describeIssues(result.error, 3).join('; ')}`,
    );
  }
  return result.data;
}

function infoOf(region: Region, edits: RegionEdits): StoredInfo {
  return {
    source: region.source,
    areaKm2: region.areaKm2,
    stations: activeStations(region, edits).length,
    lines: activeLineIds(region, edits).size,
    places: activePlaces(region, edits).length,
  };
}

function summaryOf(row: Row): RegionSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: new Date(row.created_at).toISOString(),
    ...(JSON.parse(row.info) as StoredInfo),
  };
}

function notFound(): HttpError {
  return new HttpError(404, 'Dieses Spielgebiet gibt es nicht mehr.');
}
