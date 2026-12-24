import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deviceStorage } from '../src/lib/storage.ts';
import { loadStyle } from '../src/map/style.ts';

const STYLE = 'https://karte.example/stil';
const TILES = 'https://karte.example/kacheln';
const DAY = 24 * 60 * 60 * 1000;

let answers: Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24) });
  deviceStorage.removeItem('kartenstil');
  answers = {
    [STYLE]: {
      version: 8,
      sources: { orte: { type: 'vector', url: TILES, maxzoom: 14 }, relief: { type: 'raster', tiles: ['r'] } },
      layers: [
        {
          id: 'name',
          type: 'symbol',
          source: 'orte',
          layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']] },
        },
      ],
    },
    [TILES]: { tilejson: '3.0.0', tiles: ['https://karte.example/1/{z}/{x}/{y}'], maxzoom: 16, vector_layers: [] },
  };
  vi.stubGlobal('fetch', (url: string) =>
    answers[url] ? Promise.resolve(Response.json(answers[url])) : Promise.reject(new TypeError('Kein Netz')),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Kartenstil', () => {
  test('enthält die Kacheladressen und deutsche Namen', async () => {
    const style = await loadStyle(STYLE);
    // Was im Stil steht, geht der Beschreibung der Kacheln vor.
    expect(style!.sources).toEqual({
      orte: { type: 'vector', tiles: ['https://karte.example/1/{z}/{x}/{y}'], maxzoom: 14 },
      relief: { type: 'raster', tiles: ['r'] },
    });
    expect(style!.layers[0]).toMatchObject({
      layout: { 'text-field': ['coalesce', ['get', 'name:de'], ['get', 'name']] },
    });
  });

  test('ohne Netz gilt eine Woche lang der vom letzten Mal', async () => {
    expect(await loadStyle('https://andere.example')).toBeNull();
    const style = await loadStyle(STYLE);
    // Auch wenn nur die Beschreibung der Kacheln fehlt, wäre die Karte sonst leer.
    delete answers[TILES];
    expect(await loadStyle(STYLE)).toEqual(style);
    answers = {};
    vi.advanceTimersByTime(6 * DAY);
    expect(await loadStyle(STYLE)).toEqual(style);
    expect(await loadStyle('https://andere.example')).toBeNull();
    vi.advanceTimersByTime(2 * DAY);
    expect(await loadStyle(STYLE)).toBeNull();
  });
});
