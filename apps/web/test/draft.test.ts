import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SetupInfo } from '@app/spiel';
import { config, CENTRE } from '../../../tests/helpers/job.ts';
import { clearDraft, emptyDraft, loadDraft, nameOf, saveDraft } from '../src/lib/draft.ts';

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

test('unlesbare und veraltete Entwürfe stören nicht', () => {
  for (const text of ['{kaputt', 'null', '[]', JSON.stringify({ name: 'Alt', area: CENTRE })]) {
    stored.set('neues-gebiet', text);
    expect(loadDraft(setup)).toEqual(emptyDraft(setup));
  }
});
