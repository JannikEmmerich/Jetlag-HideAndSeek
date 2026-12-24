import { describe, expect, test } from 'vitest';
import { areaTester, multiPolygonAreaM2, type MultiPolygonCoords } from '@app/spiel';
import { rectangle } from '../../../tests/helpers/job.ts';
import { mergeParts } from '../src/lib/merge.ts';
import { nameOfParts, withDrawn, withPart, type AreaPart } from '../src/lib/parts.ts';

const part = (id: string, area: MultiPolygonCoords, name = id): AreaPart => ({ id, name, area });
const km2 = (area: MultiPolygonCoords | null) => multiPolygonAreaM2(area!) / 1e6;
const west = rectangle(8, 49, 8.1, 49.1);
const east = rectangle(8.1, 49, 8.2, 49.1);

describe('mehrere Teile zu einem Gebiet', () => {
  test('benachbarte verschmelzen, die gemeinsame Grenze verschwindet', () => {
    const merged = mergeParts([part('r1', west), part('r2', east)])!;
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(1);
    expect(km2(merged)).toBeCloseTo(km2(west) + km2(east), 6);
  });

  test('Überlappung zählt einmal und wird kein Loch', () => {
    const inner = rectangle(8.02, 49.02, 8.05, 49.05);
    const merged = mergeParts([part('r1', west), part('r2', inner)])!;
    expect(km2(merged)).toBeCloseTo(km2(west), 6);
    expect(areaTester(merged)([8.03, 49.03])).toBe(true);
  });

  test('getrennte bleiben getrennt, ein großes Loch bleibt, ein winziges nicht', () => {
    const hole = rectangle(8.04, 49.04, 8.06, 49.06)[0][0];
    const crack = rectangle(8.01, 49.01, 8.0101, 49.0101)[0][0];
    const frame: MultiPolygonCoords = [[west[0][0], hole, crack]];
    const merged = mergeParts([part('r1', frame), part('r2', rectangle(9, 49, 9.1, 49.1))])!;
    expect(merged).toHaveLength(2);
    expect(merged.flatMap(([, ...holes]) => holes)).toHaveLength(1);
    expect(areaTester(merged)([8.05, 49.05])).toBe(false);
    expect(areaTester(merged)([9.05, 49.05])).toBe(true);
  });

  test('ein einzelner Teil bleibt genau so, keiner ergibt nichts', () => {
    expect(mergeParts([part('r1', west)])).toBe(west);
    expect(mergeParts([])).toBeNull();
  });
});

describe('Teile und Namen', () => {
  test('derselbe Ort nur einmal, Zeichnungen werden gezählt', () => {
    const parts = withPart(withPart([], part('r1', west)), part('r1', east));
    expect(parts).toEqual([part('r1', east)]);
    const drawn = withDrawn(withDrawn(parts, west), east);
    expect(drawn.map((p) => [p.id, p.name])).toEqual([
      ['r1', 'r1'],
      ['gezeichnet-1', 'Gezeichnete Fläche'],
      ['gezeichnet-2', 'Gezeichnete Fläche 2'],
    ]);
    expect(withDrawn(drawn.slice(0, 1).concat(drawn.slice(2)), west).at(-1)!.id).toBe('gezeichnet-3');
  });

  test('der Vorschlag nennt die Orte, nicht die Zeichnungen, und bleibt kurz', () => {
    const named = (...names: string[]) => names.map((name, i) => part(`r${i}`, west, name));
    expect(nameOfParts([])).toBe('');
    expect(nameOfParts(withDrawn([], west))).toBe('');
    expect(nameOfParts(named('Karlsruhe'))).toBe('Karlsruhe');
    expect(nameOfParts([...named('Karlsruhe', 'Landkreis Karlsruhe'), ...withDrawn([], west)])).toBe(
      'Karlsruhe und Landkreis Karlsruhe',
    );
    const many = named('Karlsruhe', ...Array.from({ length: 5 }, (_, i) => `Landkreis Nummer ${i}`));
    expect(nameOfParts(many)).toBe('Karlsruhe und 5 weitere');
    expect(nameOfParts(named('x'.repeat(100)))).toHaveLength(80);
  });
});
