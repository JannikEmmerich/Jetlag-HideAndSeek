import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SetupInfo } from '@app/spiel';
import { config, CENTRE } from '../../../tests/helpers/job.ts';
import {
  atPlace,
  clearDraft,
  countryPart,
  emptyDraft,
  loadDraft,
  nameOf,
  saveDraft,
} from '../src/lib/draft.ts';
import { withDrawn } from '../src/lib/parts.ts';

const setup: SetupInfo = {
  modes: config.modes.map(({ id, name }) => ({ id, name, always: false })),
  placeTypes: config.placeTypes.map(({ id, name, plural, reference }) => ({ id, name, plural, reference })),
  countries: config.countries,
  search: true,
  overpass: 'overpass.example',
  extracts: [{ file: 'karlsruhe.osm.pbf', sizeMb: 1 }],
};
const part = { id: 'R1', name: 'Karlsruhe', area: CENTRE };
let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test('der Entwurf übersteht das Neuladen, bis er verworfen wird', () => {
  const draft = { ...emptyDraft(setup), name: 'Unser Gebiet', parts: [part], selectedModes: ['tram'] };
  saveDraft(draft);
  expect(loadDraft(setup)).toEqual(draft);
  clearDraft();
  expect(loadDraft(setup)).toEqual(emptyDraft(setup));
});

test('ohne eigenen Namen heißt das Gebiet wie seine Teile', () => {
  const draft = { ...emptyDraft(setup), parts: [part] };
  expect(nameOf(draft)).toBe('Karlsruhe');
  expect(nameOf({ ...draft, name: '' })).toBe('');
  saveDraft({ ...draft, name: '' });
  expect(nameOf(loadDraft(setup))).toBe('Karlsruhe');
});

test('was der Server nicht mehr anbietet, fällt weg', () => {
  const draft = { ...emptyDraft(setup), parts: [part], selectedModes: ['tram', 'seilbahn-alt'] };
  saveDraft({ ...draft, source: { kind: 'extract', file: 'weg.osm.pbf' } });
  expect(loadDraft(setup)).toEqual({ ...draft, selectedModes: ['tram'] });
});

test('der erste gesuchte Ort bestimmt das Land und damit die Grenzen', () => {
  const draft = emptyDraft(setup);
  expect(draft.country).toBe('de');
  const french = atPlace(draft, 'fr', setup);
  expect(french).toEqual({
    ...draft,
    country: 'fr',
    adminLevels: [
      { id: 'land', name: 'Region / région', levels: [4], on: true },
      { id: 'gemeinde', name: 'Gemeinde / commune', levels: [8], on: true },
    ],
  });
  expect(atPlace(french, 'de', setup)).toEqual(draft);
  // Ein Land, das nicht in der Liste steht
  expect(atPlace(draft, 'jp', setup).country).toBe('anderes');
  expect(atPlace(draft, null, setup)).toBe(draft);

  const strasbourg = { ...french, parts: [part] };
  expect(atPlace(strasbourg, 'de', setup)).toBe(strasbourg);
  // Zu einer gezeichneten Fläche ist das Land nicht bekannt.
  const drawn = { ...draft, parts: withDrawn([], CENTRE) };
  expect(atPlace(drawn, 'fr', setup).country).toBe('fr');
});

test('im selben Land bleiben geänderte Grenzen, wie sie sind', () => {
  const [first, ...rest] = emptyDraft(setup).adminLevels;
  const draft = { ...emptyDraft(setup), adminLevels: [{ ...first, on: false }, ...rest] };
  expect(atPlace(draft, 'de', setup)).toBe(draft);
});

test('gibt es das Land nicht mehr, gilt wieder das erste', () => {
  const draft = { ...emptyDraft(setup), parts: [part] };
  saveDraft({ ...draft, ...countryPart({ id: 'deutschland', name: 'Deutschland', levels: [] }) });
  expect(loadDraft(setup)).toEqual(draft);
});

test('unlesbare und veraltete Entwürfe stören nicht', () => {
  for (const text of ['{kaputt', 'null', '[]', JSON.stringify({ name: 'Alt', area: CENTRE })]) {
    stored.set('neues-gebiet', text);
    expect(loadDraft(setup)).toEqual(emptyDraft(setup));
  }
});
