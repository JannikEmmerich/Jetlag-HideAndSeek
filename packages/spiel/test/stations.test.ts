import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { tinyRegion } from '../../../tests/helpers/region.ts';
import {
  activeStations,
  defaultEdits,
  editedStationIds,
  editedTransit,
  editsSchema,
  markChecked,
  mergeStations,
  moveStops,
  regionSchema,
  renameStation,
  resetStation,
  stationProblems,
  suggestedSplit,
  UNNAMED_STATION,
  type Region,
  type RegionEdits,
  type Station,
  type StationProblem,
} from '../src/index.ts';

/** Eine Linie nach Osten, alle 1000 m eine Haltestelle mit zwei Bahnsteigen */
const METRES = 1 / (111_195 * Math.cos((49 * Math.PI) / 180));
const stop = (id: string, metres: number, lines = ['r1/1'], name?: string) => ({
  id,
  lon: 8 + metres * METRES,
  lat: 49,
  lines,
  ...(name && { name }),
});
const station = (id: string, name: string, ...stops: Station['stops']): Station => ({ id, name, stops });

function row(changes: Partial<Region> = {}): Region {
  const base = tinyRegion();
  return {
    ...base,
    lines: [
      { ...base.lines[0], variants: [{ id: 'r10', from: null, to: null, stations: ['n1', 'n2', 'n3'] }] },
      { ...base.lines[2], variants: [{ id: 'r30', from: null, to: null, stations: ['n3'] }] },
    ],
    stations: [
      station('n1', 'Anger', stop('n1', 0), stop('n11', 40)),
      station('n2', 'Brunnen', stop('n2', 1000), stop('n22', 1040)),
      station('n3', 'Chaussee', stop('n3', 2000, ['r1/1', 'r3/20']), stop('n33', 2040, ['r3/20'])),
    ],
    ...changes,
  };
}

const region = row();
const start = defaultEdits(region);
const shape = (r: Region, e: RegionEdits) =>
  editedTransit(r, e).stations.map((s) => [s.id, s.name, s.stops.map((p) => p.id)]);
const trip = (r: Region, e: RegionEdits, line = 0) => editedTransit(r, e).lines[line].variants[0].stations;

describe('Umbenennen', () => {
  test('gilt überall und lässt die Importdaten in Ruhe', () => {
    const edits = renameStation(region, start, 'n2', '  Marktbrunnen ');
    expect(activeStations(region, edits).map((s) => s.name)).toEqual(['Anger', 'Chaussee', 'Marktbrunnen']);
    expect(region.stations[1].name).toBe('Brunnen');
    expect([...editedStationIds(region, edits)]).toEqual(['n2']);
  });

  test('der alte Name oder gar keiner nimmt es zurück', () => {
    const edits = renameStation(region, start, 'n2', 'Marktbrunnen');
    expect(renameStation(region, edits, 'n2', 'Brunnen')).toEqual(start);
    expect(renameStation(region, edits, 'n2', ' ')).toEqual(start);
  });
});

describe('Zusammenlegen', () => {
  test('alle Bahnsteige wechseln, der Name des Ziels bleibt', () => {
    const edits = mergeStations(region, start, 'n1', 'n2');
    expect(shape(region, edits)).toEqual([
      ['n2', 'Brunnen', ['n1', 'n11', 'n2', 'n22']],
      ['n3', 'Chaussee', ['n3', 'n33']],
    ]);
    // Die Fahrt hält dort nur einmal.
    expect(trip(region, edits)).toEqual(['n2', 'n3']);
    expect(activeStations(region, edits)[0].position[0]).toBeCloseTo(8 + 520 * METRES, 9);
  });

  test('spielte eine der beiden mit, tut es auch die gemeinsame', () => {
    const off = (...stationsOff: string[]) => ({ ...start, stationsOff });
    expect(mergeStations(region, off('n2'), 'n1', 'n2').stationsOff).toEqual([]);
    expect(mergeStations(region, off('n1'), 'n1', 'n2').stationsOff).toEqual([]);
    expect(mergeStations(region, off('n1', 'n2', 'n3'), 'n1', 'n2').stationsOff).toEqual(['n2', 'n3']);
  });

  test('gestrichene, geprüfte und umbenannte Haltestellen hinterlassen keine Reste', () => {
    let edits: RegionEdits = { ...start, stationsOff: ['n1'] };
    edits = renameStation(region, edits, 'n1', 'Dorfanger');
    edits = markChecked(edits, 'n1', true);
    edits = mergeStations(region, edits, 'n1', 'n2');
    expect(edits).toEqual({ ...start, stopsMoved: { n1: 'n2', n11: 'n2' } });
  });
});

describe('Aufteilen', () => {
  test('eine neue Haltestelle bekommt eine eigene Kennung und einen Namen', () => {
    const { edits, station: id } = moveStops(region, start, ['n2'], null, 'Alter Brunnen');
    expect(id).toBe('x1');
    expect(shape(region, edits)).toContainEqual(['x1', 'Alter Brunnen', ['n2']]);
    expect(shape(region, edits)).toContainEqual(['n2', 'Brunnen', ['n22']]);
    // An beiden Teilen hält die Linie, der Reihe nach.
    expect(trip(region, edits)).toEqual(['n1', 'x1', 'n2', 'n3']);
    expect(moveStops(region, edits, ['n1'], null, 'Neu').station).toBe('x2');
  });

  test('ein weit entfernter Teil kommt auf der Fahrt dorthin, wo er liegt', () => {
    // „Brunnen“ enthält beim Import einen Bahnsteig, der zwischen „Anger“ und „Chaussee“ gar nicht liegt.
    const wrong = row({
      stations: [
        station('n1', 'Anger', stop('n1', 0)),
        station('n2', 'Brunnen', stop('n2', 1000), stop('n9', 23_000)),
        station('n3', 'Chaussee', stop('n3', 2000, ['r1/1', 'r3/20'])),
      ],
    });
    const { edits } = moveStops(wrong, defaultEdits(wrong), ['n9'], null, 'Ganz weit weg');
    expect(trip(wrong, edits)).toEqual(['n1', 'n2', 'n3', 'x1']);
  });

  test('hält die Linie nur an einem Teil, steht nur der in der Fahrt', () => {
    const { edits } = moveStops(region, start, ['n33'], null, 'Busbahnhof');
    expect(trip(region, edits, 0)).toEqual(['n1', 'n2', 'n3']);
    expect(trip(region, edits, 1)).toEqual(['n3', 'x1']);
    const swapped = moveStops(region, start, ['n3'], null, 'Gleis').edits;
    expect(trip(region, swapped, 0)).toEqual(['n1', 'n2', 'x1']);
  });

  test('einzelne Bahnsteige können auch zu einer vorhandenen Haltestelle', () => {
    const { edits, station: id } = moveStops(region, start, ['n22'], 'n3');
    expect(id).toBe('n3');
    expect(shape(region, edits)).toContainEqual(['n3', 'Chaussee', ['n22', 'n3', 'n33']]);
    // Zurück an ihren Platz: Danach ist alles wie vorher.
    expect(moveStops(region, edits, ['n22'], 'n2').edits).toEqual(start);
  });

  test('der Vorschlag trennt an der größten Lücke, der Name bleibt beim größeren Teil', () => {
    const wide = station('n1', 'Zizenhausen', stop('n1', 23_800), stop('n2', 0), stop('n3', 30));
    expect(suggestedSplit(wide)).toEqual(['n1']);
    expect(suggestedSplit(station('n1', 'Allein', stop('n1', 0)))).toEqual([]);
  });

  test('kennt der Import die Namen der Bahnsteige, bleibt der Name beim passenden Teil', () => {
    const other = (id: string, metres: number) => stop(id, metres, ['r1/1'], 'Krauchenwies');
    const wide = station('n1', 'Zizenhausen', other('n1', 23_800), other('n2', 23_830), stop('n3', 0));
    expect(suggestedSplit(wide)).toEqual(['n1', 'n2']);
  });
});

describe('Zurücknehmen', () => {
  test('holt auch die Bahnsteige zurück, die eine Haltestelle abgegeben hat', () => {
    let edits = moveStops(region, start, ['n2'], null, 'Alter Brunnen').edits;
    edits = renameStation(region, edits, 'n2', 'Neuer Brunnen');
    expect([...editedStationIds(region, edits)].sort()).toEqual(['n2', 'x1']);
    expect(resetStation(region, edits, 'n2')).toEqual(start);
    // Von der abgetrennten Haltestelle aus bleibt der neue Name der anderen.
    expect(resetStation(region, edits, 'x1')).toEqual({ ...start, stationNames: { n2: 'Neuer Brunnen' } });
  });

  test('andere Änderungen bleiben', () => {
    const renamed = renameStation(region, { ...start, stationsOff: ['n3'] }, 'n3', 'Allee');
    const edits = mergeStations(region, renamed, 'n1', 'n2');
    expect(resetStation(region, edits, 'n2')).toEqual(renamed);
  });
});

describe('Prüfliste', () => {
  const kinds = (problems: StationProblem[]) => problems.map((p) => [p.kind, p.station]);
  const odd = row({
    stations: [
      station('n1', 'Stadwerke', stop('n1', 0)),
      station('n2', 'Stadtwerke', stop('n2', 30), stop('n22', 40)),
      station('n3', UNNAMED_STATION, stop('n3', 3000)),
      station('n4', 'Zizenhausen', stop('n4', 5000), stop('n5', 28_800)),
    ],
    lines: row().lines.map((l) => ({ ...l, variants: [] })),
  });
  const edits = defaultEdits(odd);

  test('zu weit, ohne Namen, doppelt', () => {
    const problems = stationProblems(odd, edits);
    expect(kinds(problems)).toEqual([
      ['wide', 'n4'],
      ['unnamed', 'n3'],
      ['close', 'n1'],
    ]);
    expect(problems[0]).toMatchObject({ extentM: expect.closeTo(23_800, -2) });
    expect(problems[2]).toMatchObject({ other: 'n2', distanceM: expect.closeTo(35, 0) });
    expect(stationProblems(region, start)).toEqual([]);
  });

  test('ist eine ohne Namen dabei, steht das Paar unter ihr, auch bei mehr Abstand', () => {
    const pair = (name: string) => {
      const both = row({
        stations: [
          station('n1', 'Anger', stop('n1', 0), stop('n11', 10)),
          station('n2', name, stop('n2', 60)),
        ],
        lines: [],
      });
      const active = { ...both, lines: row().lines.map((l) => ({ ...l, variants: [] })) };
      return stationProblems(active, defaultEdits(active));
    };
    expect(pair('Brunnen')).toEqual([]);
    expect(pair(UNNAMED_STATION)).toEqual([
      { station: 'n2', kind: 'unnamed' },
      { station: 'n2', kind: 'close', other: 'n1', distanceM: expect.closeTo(55, 0) },
    ]);
  });

  test('jede Art der Änderung erledigt ihren Hinweis', () => {
    expect(kinds(stationProblems(odd, mergeStations(odd, edits, 'n1', 'n2')))).not.toContainEqual(['close', 'n1']);
    expect(kinds(stationProblems(odd, renameStation(odd, edits, 'n3', 'Siedlung')))).toEqual([
      ['wide', 'n4'],
      ['close', 'n1'],
    ]);
    expect(kinds(stationProblems(odd, moveStops(odd, edits, ['n5'], null, 'Krauchenwies').edits))).toEqual([
      ['unnamed', 'n3'],
      ['close', 'n1'],
    ]);
  });

  test('was nicht mitspielt, muss niemand prüfen', () => {
    expect(kinds(stationProblems(odd, { ...edits, stationsOff: ['n1', 'n3'] }))).toEqual([['wide', 'n4']]);
    expect(stationProblems(odd, { ...edits, modes: ['bus'] })).toEqual([]);
  });

  test('„Passt so“ gilt für beide eines Paars und nur, bis sich etwas ändert', () => {
    const checked = markChecked(edits, 'n1', true);
    expect(kinds(stationProblems(odd, checked))).toEqual([['wide', 'n4'], ['unnamed', 'n3']]);
    expect(markChecked(checked, 'n1', false)).toEqual(edits);
    const moved = moveStops(odd, markChecked(edits, 'n4', true), ['n5'], 'n2').edits;
    expect(moved.stationsChecked).toBeUndefined();
    expect(kinds(stationProblems(odd, moved))[0]).toEqual(['wide', 'n2']);
  });
});

describe('Format', () => {
  test('nachgebesserte Haltestellen überstehen Speichern und Laden', () => {
    let edits = moveStops(region, start, ['n2'], null, 'Alter Brunnen').edits;
    edits = markChecked(edits, 'x1', true);
    const file = regionSchema.parse(JSON.parse(JSON.stringify({ ...region, edits })));
    expect(file.edits).toEqual(edits);
    expect(shape(file, file.edits!)).toEqual(shape(region, edits));
  });

  test('der eigene Name eines Bahnsteigs bleibt erhalten', () => {
    const named = row({
      stations: [
        station('n1', 'Anger', stop('n1', 0, ['r1/1'], 'Krauchenwies')),
        station('n2', 'Brunnen', stop('n2', 1000)),
        station('n3', 'Chaussee', stop('n3', 2000, ['r1/1', 'r3/20'])),
      ],
    });
    expect(regionSchema.parse(named).stations[0].stops[0].name).toBe('Krauchenwies');
  });

  test('Einstellungen von früher gelten weiter, unbrauchbare Kennungen nicht', () => {
    expect(editsSchema.parse(start)).toEqual(start);
    expect(editsSchema.safeParse({ ...start, stationNames: { anger: 'Anger' } }).success).toBe(false);
    expect(editsSchema.safeParse({ ...start, stationNames: { n1: ' ' } }).success).toBe(false);
    expect(editsSchema.safeParse({ ...start, stopsMoved: { n1: '__proto__' } }).success).toBe(false);
  });
});

/** Beliebige Folgen von Änderungen, wie ein Host sie antippen könnte */
type Step =
  | { do: 'merge' | 'move'; a: number; b: number }
  | { do: 'split'; a: number; b: number }
  | { do: 'rename' | 'reset' | 'check'; a: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ do: fc.constantFrom('merge' as const, 'move' as const, 'split' as const), a: fc.nat(), b: fc.nat() }),
  fc.record({ do: fc.constantFrom('rename' as const, 'reset' as const, 'check' as const), a: fc.nat() }),
);

function apply(edits: RegionEdits, s: Step, r: Region): RegionEdits {
  const { stations } = editedTransit(r, edits);
  const a = stations[s.a % stations.length];
  switch (s.do) {
    case 'merge': {
      const b = stations[s.b % stations.length];
      return a === b ? edits : mergeStations(r, edits, a.id, b.id);
    }
    case 'move':
      return moveStops(r, edits, [a.stops[s.b % a.stops.length].id], stations[s.b % stations.length].id).edits;
    case 'split':
      return moveStops(r, edits, [a.stops[s.b % a.stops.length].id], null, `Neu ${s.b}`).edits;
    case 'rename':
      return renameStation(r, edits, a.id, `Name ${s.a}`);
    case 'reset':
      return resetStation(r, edits, a.id);
    case 'check':
      return markChecked(edits, a.id, true);
  }
}

test('egal, was der Host antippt: Jeder Bahnsteig gehört zu genau einer Haltestelle', async () => {
  const allStops = region.stations.flatMap((s) => s.stops.map((p) => p.id)).sort();
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
      let edits = start;
      for (const s of steps) edits = apply(edits, s, region);
      const edited = editedTransit(region, edits);
      const { stations, lines } = edited;
      const ids = new Set(stations.map((s) => s.id));
      // Die Prüfansicht zeigt schon nachgebesserte Haltestellen, noch einmal ändert nichts mehr.
      const again = editedTransit({ ...region, ...edited }, edits);
      expect([again.stations, again.lines]).toEqual([stations, lines]);

      expect(stations.flatMap((s) => s.stops.map((p) => p.id)).sort()).toEqual(allStops);
      expect(ids.size).toBe(stations.length);
      expect(stations.every((s) => s.stops.length > 0 && s.name.length > 0)).toBe(true);
      // Jede Fahrt nennt genau die Haltestellen, an denen ihre Linie hält, jede einmal.
      for (const line of lines) {
        const served = stations.filter((s) => s.stops.some((p) => p.lines.includes(line.id)));
        expect([...line.variants[0].stations].sort()).toEqual(served.map((s) => s.id).sort());
      }
      expect(editsSchema.parse(edits)).toEqual(edits);
      // Einträge für Haltestellen, die es nicht gibt, bleiben nirgends liegen.
      for (const id of [
        ...Object.keys(edits.stationNames ?? {}),
        ...Object.values(edits.stopsMoved ?? {}),
        ...(edits.stationsChecked ?? []),
      ]) {
        expect(ids).toContain(id);
      }

      for (const { id } of stations) edits = resetStation(region, edits, id);
      for (const { id } of region.stations) edits = resetStation(region, edits, id);
      expect(edits).toEqual(start);
    }),
    { numRuns: 500 },
  );
});
