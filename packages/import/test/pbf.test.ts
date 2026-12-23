import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { EXTRACT } from '../../../tests/helpers/job.ts';
import { blob, writePbf, type PbfContent, type PbfOptions } from '../../../tests/helpers/pbf-writer.ts';
import { ImportError, readPbfHeader, scanPbf, type OsmMember, type Tags } from '../src/index.ts';

const directory = mkdtempSync(join(tmpdir(), 'pbf-'));
afterAll(() => rmSync(directory, { recursive: true }));

let files = 0;
function save(bytes: Uint8Array): string {
  const path = join(directory, `${files++}.osm.pbf`);
  writeFileSync(path, bytes);
  return path;
}

interface Everything {
  nodes: { id: number; lon: number; lat: number; tags: Tags }[];
  ways: { id: number; refs: number[]; tags: Tags }[];
  relations: { id: number; members: OsmMember[]; tags: Tags }[];
  counted: number;
}

/** Liest alles, was `keys` oder `ids` trifft. */
async function readAll(path: string, keys: string[] = [], ids: number[] = []): Promise<Everything> {
  const all: Everything = { nodes: [], ways: [], relations: [], counted: 0 };
  const lookup = { keys: new Set(keys), ids: new Set(ids) };
  await scanPbf(path, {
    node: {
      ...lookup,
      visit: (id, lon, lat, tags) => all.nodes.push({ id, lon, lat, tags }),
      every: () => all.counted++,
    },
    way: { ...lookup, visit: (id, tags, refs) => all.ways.push({ id, tags, refs: refs() }) },
    relation: (id, tags, members) => all.relations.push({ id, tags, members: members() }),
  });
  return all;
}

const content: PbfContent = {
  nodes: [
    { id: 5, lon: 8.4, lat: 49.0, tags: { name: 'Größe', highway: 'bus_stop' } },
    { id: 7, lon: 8.4000001, lat: 48.9999999 },
    { id: 9_007_199_254, lon: -0.1277, lat: -33.5, tags: { railway: 'halt' } },
  ],
  ways: [
    { id: 11, refs: [5, 7, 9_007_199_254, 5], tags: { leisure: 'park' } },
    { id: 12, refs: [7, 5] },
  ],
  relations: [
    {
      id: 21,
      tags: { type: 'route', ref: 'S1' },
      members: [
        { type: 'n', ref: 9_007_199_254, role: 'stop' },
        { type: 'w', ref: 11, role: 'platform' },
        { type: 'r', ref: 3 },
      ],
    },
  ],
  bbox: [8.03, 48.73, 8.81, 49.27],
  dataTime: '2026-12-19T00:00:00.000Z',
};

describe('lesbare Dateien', () => {
  const variants: [string, PbfOptions][] = [
    ['wie üblich', {}],
    ['ungepackt', { raw: true }],
    ['Knoten einzeln', { plainNodes: true }],
    ['grobes Raster mit Verschiebung', { granularity: 50, offset: -1_000_000_000 }],
  ];
  test.each(variants)('%s', async (_name, options) => {
    const path = save(writePbf(content, options));
    expect(await readPbfHeader(path)).toEqual({ bbox: content.bbox, dataTime: content.dataTime });
    const all = await readAll(path, ['highway', 'leisure'], [7, 9_007_199_254, 12]);
    expect(all.counted).toBe(3);
    expect(all.nodes).toEqual(content.nodes!.map((n) => ({ tags: {}, ...n })));
    expect(all.ways).toEqual(content.ways!.map((w) => ({ tags: {}, ...w })));
    expect(all.relations).toEqual([
      {
        id: 21,
        tags: { type: 'route', ref: 'S1' },
        members: [
          { type: 'n', ref: 9_007_199_254, role: 'stop' },
          { type: 'w', ref: 11, role: 'platform' },
          { type: 'r', ref: 3, role: '' },
        ],
      },
    ]);
  });

  test('meldet nur, was gesucht wird', async () => {
    const path = save(writePbf(content));
    const all = await readAll(path, ['railway']);
    expect(all.nodes.map((n) => n.id)).toEqual([9_007_199_254]);
    expect(all.ways).toEqual([]);
  });

  test('ein Knoten nach einem ohne Tags behält seine eigenen Tags', async () => {
    const path = save(
      writePbf({
        nodes: [
          { id: 1, lon: 8, lat: 49 },
          { id: 2, lon: 8, lat: 49 },
          { id: 3, lon: 8, lat: 49, tags: { name: 'drei', ref: '3' } },
          { id: 4, lon: 8, lat: 49 },
          { id: 5, lon: 8, lat: 49, tags: { name: 'fünf' } },
        ],
      }),
    );
    const { nodes } = await readAll(path, ['name']);
    expect(nodes.map((n) => [n.id, n.tags])).toEqual([
      [3, { name: 'drei', ref: '3' }],
      [5, { name: 'fünf' }],
    ]);
  });

  test('der echte Ausschnitt hat so viele Objekte, wie osmium zählt', async () => {
    const counts = JSON.parse(
      readFileSync(new URL('../../../tests/daten/anzahl.json', import.meta.url), 'utf8'),
    ) as { nodes: number; ways: number; relations: number };
    let nodes = 0;
    let ways = 0;
    let relations = 0;
    const everyId = { has: () => true } as unknown as ReadonlySet<number>;
    await scanPbf(EXTRACT, {
      node: { keys: new Set(), ids: everyId, visit: () => nodes++ },
      way: { keys: new Set(), ids: everyId, visit: () => ways++ },
      relation: () => relations++,
    });
    expect({ nodes, ways, relations }).toEqual(counts);
  });
});

describe('kaputte Dateien', () => {
  const good = writePbf(content);
  const cases: [string, Uint8Array, RegExp][] = [
    ['leer', new Uint8Array(), /kein lesbarer OSM-Auszug/],
    ['Text', Buffer.from('<osm version="0.6"></osm>'), /kein lesbarer OSM-Auszug/],
    ['ohne Kopf', blob('OSMData', new Uint8Array([0])), /kein lesbarer OSM-Auszug/],
    ['anderes Packverfahren', blob('OSMHeader', new Uint8Array([1, 2, 3]), false, 6), /ungewöhnlichen Verfahren gepackt/],
    [
      'Datei mit Verlauf',
      writePbf({ ...content, features: ['OsmSchema-V0.6', 'HistoricalInformation'] }),
      /„HistoricalInformation“/,
    ],
  ];
  test.each(cases)('%s', async (_name, bytes, message) => {
    await expect(readPbfHeader(save(bytes))).rejects.toThrow(message);
  });

  test('abgeschnitten: an jeder Stelle eine verständliche Meldung', async () => {
    for (let end = 1; end < good.length; end += 7) {
      const path = save(good.subarray(0, end));
      const result = await readPbfHeader(path)
        .then(() => readAll(path, ['name'], [5]))
        .catch((error: unknown) => error);
      // Endet die Datei genau zwischen zwei Blöcken, fällt das beim Lesen nicht auf.
      if (result instanceof Error) expect(result).toBeInstanceOf(ImportError);
    }
  });

  test('verfälschte Bytes führen nie zu einem unerwarteten Fehler', async () => {
    const raw = writePbf(content, { raw: true });
    for (let i = 0; i < raw.length; i++) {
      for (const value of [0x00, 0x7f, 0xff]) {
        const damaged = Buffer.from(raw);
        damaged[i] = value;
        const path = join(directory, 'verfaelscht.osm.pbf');
        writeFileSync(path, damaged);
        const result = await readPbfHeader(path)
          .then(() => readAll(path, ['name'], [5]))
          .catch((error: unknown) => error);
        if (result instanceof Error && !(result instanceof ImportError)) {
          throw new Error(`Byte ${i} = ${value}: ${result.stack}`);
        }
      }
    }
  });

  test('Abbruch beim Lesen', async () => {
    const signal = AbortSignal.abort(new ImportError('Abgebrochen.'));
    await expect(scanPbf(save(good), {}, { signal })).rejects.toThrow('Abgebrochen.');
  });
});
