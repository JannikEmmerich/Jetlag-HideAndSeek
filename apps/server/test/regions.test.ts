import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { defaultEdits, editedTransit, moveStops, renameStation } from '@app/spiel';
import { centreJob } from '../../../tests/helpers/job.ts';
import { tinyRegion } from '../../../tests/helpers/region.ts';
import { openDb } from '../src/db.ts';
import { parseRegionFile, RegionStore } from '../src/regions.ts';

const file = (data: unknown) => Buffer.from(JSON.stringify(data));

describe('Hochladen', () => {
  test('gepackt und ungepackt', async () => {
    const region = tinyRegion();
    expect(await parseRegionFile(file(region))).toEqual(region);
    expect(await parseRegionFile(gzipSync(file(region)))).toEqual(region);
  });

  const packed = gzipSync(file(tinyRegion()));
  test.each<[string, Buffer, RegExp]>([
    ['abgebrochener Download', packed.subarray(0, packed.length - 20), /beschädigt und lässt sich nicht entpacken/],
    ['ein Bild', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), /Das ist keine Gebietsdatei/],
    ['abgeschnittenes JSON', file(tinyRegion()).subarray(0, 500), /Das ist keine Gebietsdatei/],
    ['die Auftragsdatei', file(centreJob()), /Das ist die Auftragsdatei\. Starte damit zuerst das Import-Skript/],
    ['irgendein JSON', file({ hallo: 1 }), /nicht in Ordnung: format: /],
    ['null', file(null), /nicht in Ordnung/],
    ['neuere Version', file({ ...tinyRegion(), version: 2 }), /nicht in Ordnung: version: /],
    ['fehlende Haltestellen', file({ ...tinyRegion(), stations: [] }), /verweist auf eine Haltestelle, die in der Datei fehlt/],
    ['entpackt riesig', gzipSync(Buffer.alloc(151 * 1024 * 1024)), /entpackt zu groß/],
  ])('%s', async (_name, bytes, message) => {
    await expect(parseRegionFile(bytes)).rejects.toThrow(message);
  });

  test('unbekannte Felder werden nicht gespeichert', async () => {
    const region = await parseRegionFile(file({ ...tinyRegion(), notiz: 'x'.repeat(1000) }));
    expect(region).not.toHaveProperty('notiz');
  });
});

describe('Speichern', () => {
  test('Streichungen überstehen Herunterladen und Hochladen', async () => {
    const store = new RegionStore(openDb(':memory:'));
    const { id, stations, places } = await store.add(tinyRegion());
    expect({ stations, places }).toEqual({ stations: 2, places: 2 });

    const edits = { ...defaultEdits(tinyRegion()), stationsOff: ['n1'], placesOff: ['park/w2'] };
    const changed = await store.setEdits(id, edits);
    expect(changed).toMatchObject({ stations: 1, places: 1 });
    store.rename(id, 'Neuer Name');

    const { name, file: exported } = await store.exportFile(id);
    expect(name).toBe('Neuer Name');
    const copy = await store.addFile(exported);
    expect(copy.id).not.toBe(id);
    expect(copy).toMatchObject({ name: 'Neuer Name', stations: 1, places: 1 });
    expect(store.get(copy.id).edits).toEqual(edits);
    // Die Importdaten selbst bleiben vollständig.
    expect((await store.load(copy.id)).stations).toHaveLength(3);
  });

  test('nachgebesserte Haltestellen zählen mit und wandern in die Gebietsdatei', async () => {
    const store = new RegionStore(openDb(':memory:'));
    const { id } = await store.add(tinyRegion());
    const everything = { ...defaultEdits(tinyRegion()), modes: ['tram', 'bus'] };
    expect(await store.setEdits(id, everything)).toMatchObject({ stations: 3 });

    const split = moveStops(tinyRegion(), everything, ['n22'], null, 'Busbahnhof');
    const edits = renameStation(tinyRegion(), split.edits, 'n1', 'Dorfanger');
    expect(await store.setEdits(id, edits)).toMatchObject({ stations: 4 });

    const copy = await store.addFile((await store.exportFile(id)).file);
    expect(copy).toMatchObject({ stations: 4 });
    const names = editedTransit(await store.load(copy.id), store.get(copy.id).edits).stations.map((s) => s.name);
    expect(names.sort()).toEqual(['Bahnhof', 'Busbahnhof', 'Dorfanger', 'Friedhof']);
  });

  test('laden es viele gleichzeitig, liegt es trotzdem nur einmal im Speicher', async () => {
    const store = new RegionStore(openDb(':memory:'));
    const { id } = await store.add(tinyRegion());
    const first = store.packedData(id);
    expect(store.packedData(id)).toBe(first);
  });

  test('gelöscht ist weg, auch wenn es noch jemand lädt', async () => {
    const store = new RegionStore(openDb(':memory:'));
    const { id } = await store.add(tinyRegion());
    const loading = store.packedData(id);
    store.remove(id);
    expect(loading.length).toBeGreaterThan(0);
    expect(store.list()).toEqual([]);
    for (const action of [() => store.get(id), () => store.packedData(id), () => store.remove(id), () => store.rename(id, 'x')]) {
      expect(action).toThrow('Dieses Spielgebiet gibt es nicht mehr.');
    }
  });
});
