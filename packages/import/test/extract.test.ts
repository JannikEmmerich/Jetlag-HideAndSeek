import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { centreJob } from '../../../tests/helpers/job.ts';
import { writePbf, type PbfContent } from '../../../tests/helpers/pbf-writer.ts';
import { ExtractSource, runImport } from '../src/index.ts';

const directory = mkdtempSync(join(tmpdir(), 'auszug-'));
afterAll(() => rmSync(directory, { recursive: true }));

const job = centreJob({ placeTypes: [], adminLevels: [] });

function open(name: string, { nodes = [], ...content }: PbfContent) {
  // Erst ab tausend Knoten im Feld gilt der Auszug dort als vollständig.
  const filler = Array.from({ length: 1000 }, (_, i) => ({ id: 100 + i, lon: 8.39 + i / 1e5, lat: 49.001 }));
  const path = join(directory, `${name}.osm.pbf`);
  writeFileSync(path, writePbf({ nodes: [...nodes, ...filler], ...content }));
  return ExtractSource.open(path, job);
}

test('ein Bahnsteig behält seinen Namen, egal ob Punkt, Weg oder Relation', async () => {
  const platform = (name: string) => ({ public_transport: 'platform', name });
  const source = await open('bahnsteige', {
    nodes: [
      { id: 1, lon: 8.4, lat: 49, tags: platform('Punkt') },
      { id: 2, lon: 8.401, lat: 49 },
      { id: 3, lon: 8.402, lat: 49 },
    ],
    ways: [
      { id: 1, refs: [2, 3], tags: platform('Weg') },
      { id: 2, refs: [2, 3] },
    ],
    relations: [
      {
        id: 1,
        members: [{ type: 'w', ref: 2, role: 'outer' }],
        tags: { type: 'multipolygon', ...platform('Relation') },
      },
      {
        id: 2,
        members: (['n', 'w', 'r'] as const).map((type) => ({ type, ref: 1, role: 'platform' })),
        tags: { type: 'route', route: 'tram' },
      },
    ],
  });
  const { stops } = await source.loadTransit(job.modes.map((m) => m.filter), [8.3, 48.9, 8.5, 49.1]);
  expect([...stops].map(([id, stop]) => [id, stop.tags.name])).toEqual([
    ['n1', 'Punkt'],
    ['w1', 'Weg'],
    ['r1', 'Relation'],
  ]);
});

test('hat nur der Bahnhof einen Namen, bekommt ihn auch der Bahnsteig an der Linie', async () => {
  const source = await open('bahnhof', {
    nodes: [
      { id: 1, lon: 8.4, lat: 49 },
      { id: 2, lon: 8.401, lat: 49 },
      { id: 3, lon: 8.4005, lat: 49.001, tags: { railway: 'halt', name: 'Kelterstraße' } },
    ],
    ways: [{ id: 1, refs: [1, 2], tags: { railway: 'platform' } }],
    relations: [
      {
        id: 1,
        members: [{ type: 'w', ref: 1, role: 'platform' }],
        tags: { type: 'route', route: 'light_rail', ref: 'S1' },
      },
    ],
  });
  const steps = new Set<string>();
  const { stations } = await runImport(job, source, { onStep: (step) => steps.add(step) });
  expect(stations.map((s) => [s.name, s.stops.map((p) => p.id)])).toEqual([['Kelterstraße', ['w1']]]);
  expect(steps).toContain('Fehlende Namen von Haltestellen suchen');
});
