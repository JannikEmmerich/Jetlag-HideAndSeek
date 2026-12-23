import { deflateSync } from 'node:zlib';
import { PbfWriter } from 'pbf';

/**
 * Schreibt kleine OSM-Auszüge im PBF-Format. Damit lassen sich Fälle prüfen, die in
 * echten Dateien selten sind: andere Kodierungen, fehlende Teile, kaputte Blöcke.
 */

export interface OsmNode {
  id: number;
  lon: number;
  lat: number;
  tags?: Record<string, string>;
}

export interface OsmWay {
  id: number;
  refs: number[];
  tags?: Record<string, string>;
}

export interface OsmRelation {
  id: number;
  members: { type: 'n' | 'w' | 'r'; ref: number; role?: string }[];
  tags?: Record<string, string>;
}

export interface PbfContent {
  nodes?: OsmNode[];
  ways?: OsmWay[];
  relations?: OsmRelation[];
  bbox?: [west: number, south: number, east: number, north: number];
  dataTime?: string;
  features?: string[];
}

export interface PbfOptions {
  /** Knoten einzeln statt als „DenseNodes“ */
  plainNodes?: boolean;
  /** Blöcke ungepackt */
  raw?: boolean;
  /** Raster der Koordinaten in Milliardstel Grad, üblich sind 100 */
  granularity?: number;
  /** Verschiebung aller Koordinaten in Milliardstel Grad */
  offset?: number;
}

export function writePbf(content: PbfContent, options: PbfOptions = {}): Buffer {
  const header = new PbfWriter();
  if (content.bbox) {
    header.writeMessage(1, (box: number[], w: PbfWriter) => {
      box.forEach((value, i) => w.writeSVarintField(i + 1, value));
    }, [content.bbox[0], content.bbox[2], content.bbox[3], content.bbox[1]].map((v) => Math.round(v * 1e9)));
  }
  for (const feature of content.features ?? ['OsmSchema-V0.6', 'DenseNodes']) {
    header.writeStringField(4, feature);
  }
  if (content.dataTime) header.writeVarintField(32, Date.parse(content.dataTime) / 1000);

  const parts = [blob('OSMHeader', header.finish(), options.raw)];
  const { nodes = [], ways = [], relations = [] } = content;
  if (nodes.length > 0) parts.push(blob('OSMData', nodeBlock(nodes, options), options.raw));
  if (ways.length > 0) parts.push(blob('OSMData', wayBlock(ways), options.raw));
  if (relations.length > 0) parts.push(blob('OSMData', relationBlock(relations), options.raw));
  return Buffer.concat(parts);
}

/** Ein Block mit Kopf. `field` ist die Nummer des Feldes mit den Daten, 3 heißt zlib. */
export function blob(type: string, data: Uint8Array, raw = false, field = raw ? 1 : 3): Buffer {
  const body = new PbfWriter();
  if (!raw) body.writeVarintField(2, data.length);
  body.writeBytesField(field, raw ? data : deflateSync(data));
  const bytes = body.finish();
  const header = new PbfWriter();
  header.writeStringField(1, type);
  header.writeVarintField(3, bytes.length);
  const head = header.finish();
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  return Buffer.concat([size, head, bytes]);
}

class StringTable {
  readonly texts = [''];
  private readonly index = new Map<string, number>();

  add(text: string): number {
    let i = this.index.get(text);
    if (i === undefined) {
      i = this.texts.push(text) - 1;
      this.index.set(text, i);
    }
    return i;
  }
}

function block(
  strings: StringTable,
  group: (w: PbfWriter) => void,
  finish: (w: PbfWriter) => void = () => {},
): Uint8Array {
  const body = new PbfWriter();
  group(body);
  const bytes = body.finish();
  const w = new PbfWriter();
  w.writeMessage(1, (texts: string[], table: PbfWriter) => {
    for (const text of texts) table.writeStringField(1, text);
  }, strings.texts);
  w.writeBytesField(2, bytes);
  finish(w);
  return w.finish();
}

const deltas = (values: number[]) => values.map((v, i) => v - (i > 0 ? values[i - 1] : 0));

function nodeBlock(nodes: OsmNode[], options: PbfOptions): Uint8Array {
  const { granularity = 100, offset = 0 } = options;
  const strings = new StringTable();
  const units = (degrees: number) => Math.round((degrees * 1e9 - offset) / granularity);
  return block(
    strings,
    (w) => {
      if (options.plainNodes) {
        for (const node of nodes) {
          w.writeMessage(1, (n: OsmNode, m: PbfWriter) => {
            m.writeSVarintField(1, n.id);
            writeTags(m, n.tags, strings);
            m.writeSVarintField(8, units(n.lat));
            m.writeSVarintField(9, units(n.lon));
          }, node);
        }
        return;
      }
      const tagged = nodes.some((n) => n.tags);
      const keysValues = nodes.flatMap((n) => [
        ...Object.entries(n.tags ?? {}).flatMap(([k, v]) => [strings.add(k), strings.add(v)]),
        0,
      ]);
      w.writeMessage(2, (all: OsmNode[], m: PbfWriter) => {
        m.writePackedSVarint(1, deltas(all.map((n) => n.id)));
        m.writePackedSVarint(8, deltas(all.map((n) => units(n.lat))));
        m.writePackedSVarint(9, deltas(all.map((n) => units(n.lon))));
        // Ganz ohne Tags fehlt dieses Feld, so schreibt es die Formatbeschreibung vor.
        if (tagged) m.writePackedVarint(10, keysValues);
      }, nodes);
    },
    (w) => {
      if (granularity !== 100) w.writeVarintField(17, granularity);
      if (offset !== 0) {
        w.writeVarintField(19, offset);
        w.writeVarintField(20, offset);
      }
    },
  );
}

function wayBlock(ways: OsmWay[]): Uint8Array {
  const strings = new StringTable();
  return block(strings, (w) => {
    for (const way of ways) {
      w.writeMessage(3, (x: OsmWay, m: PbfWriter) => {
        m.writeVarintField(1, x.id);
        writeTags(m, x.tags, strings);
        m.writePackedSVarint(8, deltas(x.refs));
      }, way);
    }
  });
}

function relationBlock(relations: OsmRelation[]): Uint8Array {
  const strings = new StringTable();
  return block(strings, (w) => {
    for (const relation of relations) {
      w.writeMessage(4, (r: OsmRelation, m: PbfWriter) => {
        m.writeVarintField(1, r.id);
        writeTags(m, r.tags, strings);
        m.writePackedVarint(8, r.members.map((x) => strings.add(x.role ?? '')));
        m.writePackedSVarint(9, deltas(r.members.map((x) => x.ref)));
        m.writePackedVarint(10, r.members.map((x) => ['n', 'w', 'r'].indexOf(x.type)));
      }, relation);
    }
  });
}

function writeTags(w: PbfWriter, tags: Record<string, string> = {}, strings: StringTable): void {
  const entries = Object.entries(tags);
  if (entries.length === 0) return;
  w.writePackedVarint(2, entries.map(([key]) => strings.add(key)));
  w.writePackedVarint(3, entries.map(([, value]) => strings.add(value)));
}
