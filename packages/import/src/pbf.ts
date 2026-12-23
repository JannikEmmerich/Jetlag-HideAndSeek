import { open } from 'node:fs/promises';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import { PbfReader } from 'pbf';
import type { Bbox } from '@app/spiel';
import { ImportError } from './errors.ts';
import type { OsmMember } from './source.ts';
import type { Tags } from './tagfilter.ts';

/**
 * Liest OSM-Auszüge im PBF-Format (https://wiki.openstreetmap.org/wiki/PBF_Format).
 *
 * Der Import geht dreimal durch die Datei: Relationen, dann deren Wege, dann deren
 * Knoten. Damit das auch bei ganz Baden-Württemberg schnell bleibt, wird nur
 * dekodiert, was der jeweilige Durchgang braucht.
 */

export interface Lookup {
  /** Objekte mit einem dieser Schlüssel … */
  keys: ReadonlySet<string>;
  /** … oder einer dieser Kennungen werden gemeldet. */
  ids: ReadonlySet<number>;
}

export interface PbfVisitor {
  relation?: (id: number, tags: Tags, members: () => OsmMember[]) => void;
  way?: Lookup & { visit: (id: number, tags: Tags, refs: () => number[]) => void };
  node?: Lookup & {
    visit: (id: number, lon: number, lat: number, tags: Tags) => void;
    /** Bekommt jeden Knoten, auch die uninteressanten. */
    every?: (lon: number, lat: number) => void;
  };
}

export interface PbfHeader {
  bbox: Bbox | null;
  dataTime: string | null;
}

const MAX_HEADER_BYTES = 64 * 1024;
const MAX_BLOB_BYTES = 64 * 1024 * 1024;
/** So viele Blöcke werden im Voraus entpackt, während der aktuelle verarbeitet wird. */
const READ_AHEAD = 6;

const inflateAsync = promisify(inflate);
const MEMBER_TYPES = ['n', 'w', 'r'] as const;

const notPbf = (cause?: unknown) =>
  new ImportError(
    'Das ist kein lesbarer OSM-Auszug. Erwartet wird eine Datei mit der Endung .osm.pbf, zum Beispiel von Geofabrik oder BBBike.',
    { cause },
  );

/** Alles, was beim Dekodieren schiefgeht, heißt: Die Datei ist beschädigt. */
function decode<T>(step: () => T): T {
  try {
    return step();
  } catch (error) {
    throw error instanceof ImportError ? error : notPbf(error);
  }
}

interface RawBlob {
  type: string;
  data: Promise<Uint8Array>;
  /** Position in der Datei hinter diesem Block */
  offset: number;
}

async function* readBlobs(path: string, signal?: AbortSignal): AsyncGenerator<RawBlob> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    let offset = 0;
    const read = async (bytes: number): Promise<Buffer> => {
      const buffer = Buffer.allocUnsafe(bytes);
      const { bytesRead } = await file.read(buffer, 0, bytes, offset);
      if (bytesRead !== bytes) throw notPbf();
      offset += bytes;
      return buffer;
    };
    const queue: RawBlob[] = [];
    while (offset < size || queue.length > 0) {
      signal?.throwIfAborted();
      while (offset < size && queue.length < READ_AHEAD) {
        const headerSize = (await read(4)).readUInt32BE(0);
        if (headerSize === 0 || headerSize > MAX_HEADER_BYTES) throw notPbf();
        const header = { type: '', size: -1 };
        const bytes = await read(headerSize);
        decode(() =>
          new PbfReader(bytes).readFields((tag, h, pbf) => {
            if (tag === 1) h.type = pbf.readString();
            else if (tag === 3) h.size = pbf.readVarint();
          }, header),
        );
        if (header.size < 0 || header.size > MAX_BLOB_BYTES) throw notPbf();
        const data = unpack(await read(header.size));
        // Ein Fehler wird erst beim Abholen gemeldet, nicht als unbehandelte Ausnahme.
        data.catch(() => {});
        queue.push({ type: header.type, data, offset });
      }
      const next = queue.shift();
      if (next) yield next;
    }
  } finally {
    await file.close();
  }
}

async function unpack(bytes: Uint8Array): Promise<Uint8Array> {
  const blob: { raw?: Uint8Array; zlib?: Uint8Array } = {};
  decode(() =>
    new PbfReader(bytes).readFields((tag, b, pbf) => {
      if (tag === 1) b.raw = pbf.readBytes();
      else if (tag === 3) b.zlib = pbf.readBytes();
    }, blob),
  );
  if (blob.raw) return blob.raw;
  if (!blob.zlib) {
    throw new ImportError(
      'Der OSM-Auszug ist mit einem ungewöhnlichen Verfahren gepackt. Lesen lassen sich nur Dateien mit zlib, wie sie Geofabrik und BBBike anbieten.',
    );
  }
  try {
    return await inflateAsync(blob.zlib, { maxOutputLength: MAX_BLOB_BYTES });
  } catch (error) {
    throw notPbf(error);
  }
}

export async function readPbfHeader(path: string): Promise<PbfHeader> {
  for await (const blob of readBlobs(path)) {
    if (blob.type !== 'OSMHeader') throw notPbf();
    const header: PbfHeader = { bbox: null, dataTime: null };
    const bytes = await blob.data;
    decode(() => new PbfReader(bytes).readFields(readHeaderField, header));
    return header;
  }
  throw notPbf();
}

const SUPPORTED_FEATURES = new Set(['OsmSchema-V0.6', 'DenseNodes']);

function readHeaderField(tag: number, header: PbfHeader, pbf: PbfReader): void {
  if (tag === 1) {
    const box = { left: 0, right: 0, top: 0, bottom: 0 };
    pbf.readMessage((t, b, p) => {
      if (t === 1) b.left = p.readSVarint();
      else if (t === 2) b.right = p.readSVarint();
      else if (t === 3) b.top = p.readSVarint();
      else if (t === 4) b.bottom = p.readSVarint();
    }, box);
    header.bbox = [box.left / 1e9, box.bottom / 1e9, box.right / 1e9, box.top / 1e9];
  } else if (tag === 4) {
    const feature = pbf.readString();
    if (!SUPPORTED_FEATURES.has(feature)) {
      throw new ImportError(`Der OSM-Auszug braucht die Funktion „${feature}“, die hier fehlt.`);
    }
  } else if (tag === 32) {
    header.dataTime = new Date(pbf.readVarint(true) * 1000).toISOString();
  }
}

/** Geht einmal durch die Datei. `onProgress` bekommt den gelesenen Anteil von 0 bis 1. */
export async function scanPbf(
  path: string,
  visitor: PbfVisitor,
  options: { signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<void> {
  const file = await open(path, 'r');
  const { size } = await file.stat().finally(() => file.close());
  let reported = 0;
  for await (const blob of readBlobs(path, options.signal)) {
    if (blob.type !== 'OSMData') continue;
    const bytes = await blob.data;
    decode(() => new BlockReader(bytes).run(visitor));
    const share = blob.offset / size;
    if (share - reported >= 0.01) {
      reported = share;
      options.onProgress?.(share);
    }
  }
}

class BlockReader {
  private readonly pbf: PbfReader;
  private readonly bytes: Uint8Array;
  /** Anfang und Ende jedes Eintrags der Texttabelle, dekodiert wird erst bei Bedarf. */
  private readonly offsets: number[] = [];
  private readonly texts: (string | undefined)[] = [];
  private readonly groups: number[] = [];
  private granularity = 100;
  private latOffset = 0;
  private lonOffset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.pbf = new PbfReader(bytes);
    this.pbf.readFields((tag, self, pbf) => {
      if (tag === 1) {
        const end = pbf.readVarint() + pbf.pos;
        while (pbf.pos < end) {
          pbf.readVarint(); // Feld 1, Bytes
          const length = pbf.readVarint();
          self.offsets.push(pbf.pos, pbf.pos + length);
          pbf.pos += length;
        }
      } else if (tag === 2) {
        const length = pbf.readVarint();
        self.groups.push(pbf.pos, pbf.pos + length);
        pbf.pos += length;
      } else if (tag === 17) self.granularity = pbf.readVarint();
      else if (tag === 19) self.latOffset = pbf.readVarint(true);
      else if (tag === 20) self.lonOffset = pbf.readVarint(true);
    }, this as BlockReader);
  }

  run(visitor: PbfVisitor): void {
    for (let g = 0; g < this.groups.length; g += 2) {
      const start = this.groups[g];
      const end = this.groups[g + 1];
      if (start === end) continue;
      // Eine Gruppe enthält immer nur eine Art von Objekten. Das erste Feld verrät, welche.
      this.pbf.pos = start;
      const kind = this.pbf.readVarint() >> 3;
      this.pbf.pos = start;
      if (kind === 1 && visitor.node) this.nodes(end, visitor.node);
      else if (kind === 2 && visitor.node) this.denseNodes(visitor.node);
      else if (kind === 3 && visitor.way) this.ways(end, visitor.way);
      else if (kind === 4 && visitor.relation) this.relations(end, visitor.relation);
    }
  }

  private text(index: number): string {
    let value = this.texts[index];
    if (value === undefined) {
      const start = this.offsets[2 * index];
      const end = this.offsets[2 * index + 1];
      if (start === undefined || end === undefined) throw notPbf();
      value = Buffer.from(this.bytes.buffer, this.bytes.byteOffset + start, end - start).toString(
        'utf8',
      );
      this.texts[index] = value;
    }
    return value;
  }

  /** Markiert die Einträge der Texttabelle, die einer der gesuchten Schlüssel sind. */
  private markKeys(keys: ReadonlySet<string>): Uint8Array {
    const count = this.offsets.length / 2;
    const marks = new Uint8Array(count);
    const lengths = new Set([...keys].map((key) => Buffer.byteLength(key)));
    for (let i = 0; i < count; i++) {
      if (lengths.has(this.offsets[2 * i + 1] - this.offsets[2 * i]) && keys.has(this.text(i))) {
        marks[i] = 1;
      }
    }
    return marks;
  }

  private packed(signed: boolean): number[] {
    const { pbf } = this;
    const end = pbf.readVarint() + pbf.pos;
    const values: number[] = [];
    while (pbf.pos < end) values.push(signed ? pbf.readSVarint() : pbf.readVarint());
    return values;
  }

  private tags(keys: number[], values: number[]): Tags {
    const tags: Tags = {};
    for (let i = 0; i < keys.length; i++) tags[this.text(keys[i])] = this.text(values[i]);
    return tags;
  }

  private relations(end: number, visit: NonNullable<PbfVisitor['relation']>): void {
    const { pbf } = this;
    while (pbf.pos < end) {
      pbf.readVarint();
      const stop = pbf.readVarint() + pbf.pos;
      let id = 0;
      let keys: number[] = [];
      let values: number[] = [];
      let roles: number[] = [];
      let refs: number[] = [];
      let types: number[] = [];
      while (pbf.pos < stop) {
        const field = pbf.readVarint();
        const tag = field >> 3;
        if (tag === 1) id = pbf.readVarint(true);
        else if (tag === 2) keys = this.packed(false);
        else if (tag === 3) values = this.packed(false);
        else if (tag === 8) roles = this.packed(false);
        else if (tag === 9) refs = this.packed(true);
        else if (tag === 10) types = this.packed(false);
        else pbf.skip(field);
      }
      visit(id, this.tags(keys, values), () => {
        let ref = 0;
        return refs.map((delta, i) => ({
          type: MEMBER_TYPES[types[i]],
          ref: (ref += delta),
          role: this.text(roles[i]),
        }));
      });
    }
  }

  private ways(end: number, lookup: NonNullable<PbfVisitor['way']>): void {
    const { pbf } = this;
    const marks = this.markKeys(lookup.keys);
    while (pbf.pos < end) {
      pbf.readVarint();
      const stop = pbf.readVarint() + pbf.pos;
      let id = 0;
      let keys: number[] = [];
      let values: number[] = [];
      let refsAt = -1;
      while (pbf.pos < stop) {
        const field = pbf.readVarint();
        const tag = field >> 3;
        if (tag === 1) id = pbf.readVarint(true);
        else if (tag === 2) keys = this.packed(false);
        else if (tag === 3) values = this.packed(false);
        else {
          if (tag === 8) refsAt = pbf.pos;
          pbf.skip(field);
        }
      }
      if (!lookup.ids.has(id) && !keys.some((key) => marks[key] === 1)) continue;
      lookup.visit(id, this.tags(keys, values), () => {
        if (refsAt < 0) return [];
        const resume = pbf.pos;
        pbf.pos = refsAt;
        let ref = 0;
        const refs = this.packed(true).map((delta) => (ref += delta));
        pbf.pos = resume;
        return refs;
      });
    }
  }

  private nodes(end: number, lookup: NonNullable<PbfVisitor['node']>): void {
    const { pbf } = this;
    const marks = this.markKeys(lookup.keys);
    while (pbf.pos < end) {
      pbf.readVarint();
      const stop = pbf.readVarint() + pbf.pos;
      let id = 0;
      let lat = 0;
      let lon = 0;
      let keys: number[] = [];
      let values: number[] = [];
      while (pbf.pos < stop) {
        const field = pbf.readVarint();
        const tag = field >> 3;
        if (tag === 1) id = pbf.readSVarint();
        else if (tag === 2) keys = this.packed(false);
        else if (tag === 3) values = this.packed(false);
        else if (tag === 8) lat = pbf.readSVarint();
        else if (tag === 9) lon = pbf.readSVarint();
        else pbf.skip(field);
      }
      const x = this.degrees(lon, this.lonOffset);
      const y = this.degrees(lat, this.latOffset);
      lookup.every?.(x, y);
      if (lookup.ids.has(id) || keys.some((key) => marks[key] === 1)) {
        lookup.visit(id, x, y, this.tags(keys, values));
      }
    }
  }

  private denseNodes(lookup: NonNullable<PbfVisitor['node']>): void {
    const { pbf } = this;
    pbf.readVarint();
    const stop = pbf.readVarint() + pbf.pos;
    let ids: number[] = [];
    let lats: number[] = [];
    let lons: number[] = [];
    let keysValues: number[] = [];
    while (pbf.pos < stop) {
      const field = pbf.readVarint();
      const tag = field >> 3;
      if (tag === 1) ids = this.packed(true);
      else if (tag === 8) lats = this.packed(true);
      else if (tag === 9) lons = this.packed(true);
      else if (tag === 10) keysValues = this.packed(false);
      else pbf.skip(field);
    }
    const marks = this.markKeys(lookup.keys);
    const { every } = lookup;
    let id = 0;
    let lat = 0;
    let lon = 0;
    let kv = 0;
    for (let i = 0; i < ids.length; i++) {
      id += ids[i];
      lat += lats[i];
      lon += lons[i];
      const first = kv;
      let wanted = false;
      if (keysValues.length > 0) {
        while (keysValues[kv] !== 0 && kv < keysValues.length) {
          if (marks[keysValues[kv]] === 1) wanted = true;
          kv += 2;
        }
      }
      if (every || wanted || lookup.ids.has(id)) {
        const x = this.degrees(lon, this.lonOffset);
        const y = this.degrees(lat, this.latOffset);
        every?.(x, y);
        if (wanted || lookup.ids.has(id)) {
          const tags: Tags = {};
          for (let k = first; k < kv; k += 2) {
            tags[this.text(keysValues[k])] = this.text(keysValues[k + 1]);
          }
          lookup.visit(id, x, y, tags);
        }
      }
      kv++; // die 0, die die Tags eines Knotens abschließt
    }
  }

  private degrees(value: number, offset: number): number {
    // Auf die 7 Nachkommastellen von OSM gerundet, damit beide Quellen gleich rechnen.
    return Math.round((offset + this.granularity * value) / 100) / 1e7;
  }
}
