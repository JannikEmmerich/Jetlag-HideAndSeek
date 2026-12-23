import { describe, expect, test } from 'vitest';
import type { TagFilter } from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import { matchesFilter, requiredKeys, ruleToOverpass, type Tags } from '../src/index.ts';

const filter: TagFilter = {
  any: [{ leisure: ['park'], name: ['*'] }, { route: ['~^(tram|bus)$'] }],
  none: [{ access: ['private', 'no'] }],
};

test('eine Regel muss ganz zutreffen, ein Ausschluss genügt', () => {
  expect(matchesFilter(filter, { leisure: 'park', name: 'Schlosspark' })).toBe(true);
  expect(matchesFilter(filter, { leisure: 'park' })).toBe(false);
  expect(matchesFilter(filter, { route: 'bus' })).toBe(true);
  expect(matchesFilter(filter, { route: 'trolleybus' })).toBe(false);
  expect(matchesFilter(filter, { route: 'bus', access: 'no' })).toBe(false);
  expect(matchesFilter(filter, {})).toBe(false);
});

test('Vorauswahl: jede passende Regel hat einen der Schlüssel', () => {
  expect(requiredKeys([filter])).toEqual(new Set(['leisure', 'route']));
});

test('Übersetzung für Overpass', () => {
  expect(ruleToOverpass({ leisure: ['park'], name: ['*'] })).toBe('["leisure"="park"]["name"]');
  expect(ruleToOverpass({ route: ['tram', 'light_rail'] })).toBe('["route"~"^tram$|^light_rail$"]');
  expect(ruleToOverpass({ ref: ['~^S ?[0-9]'] })).toBe('["ref"~"(^S ?[0-9])"]');
  // Sonderzeichen dürfen die Abfrage nicht verändern.
  expect(ruleToOverpass({ name: ['a"];out;["'] })).toBe('["name"="a\\"];out;[\\""]');
  expect(ruleToOverpass({ name: ['1+1', 'x'] })).toBe('["name"~"^1\\\\+1$|^x$"]');
});

describe('ausgelieferte Konfiguration', () => {
  const modesOf = (tags: Tags) =>
    config.modes.filter((m) => matchesFilter(m.filter, tags)).map((m) => m.id);

  // So stehen die drei Arten von S-Bahnen rund um Karlsruhe in OSM.
  test.each<[string, Tags, string[]]>([
    ['S-Bahn als Zug', { route: 'train', ref: 'S3' }, ['sbahn']],
    ['Stadtbahn als light_rail', { route: 'light_rail', ref: 'S5' }, ['sbahn', 'tram']],
    ['Stadtbahn als Tram', { route: 'tram', ref: 'S1' }, ['sbahn', 'tram']],
    ['Straßenbahn', { route: 'tram', ref: '4' }, ['tram']],
    ['Regionalzug', { route: 'train', ref: 'RE1' }, ['regionalzug']],
    ['Fernzug', { route: 'train', ref: 'ICE 20' }, []],
    ['U-Bahn', { route: 'subway', ref: 'U6' }, ['ubahn']],
    ['Bus', { route: 'bus', ref: '10' }, ['bus']],
    ['Schnellbus mit S im Namen', { route: 'bus', ref: 'S10' }, ['bus']],
  ])('%s', (_name, tags, modes) => {
    expect(modesOf(tags)).toEqual(modes);
  });

  const typesOf = (tags: Tags) =>
    config.placeTypes.filter((t) => matchesFilter(t.filter, tags)).map((t) => t.id);

  test.each<[string, Tags, string[]]>([
    ['Zoo', { tourism: 'zoo', name: 'Zoo' }, ['zoo']],
    ['Vogelpark eines Vereins', { tourism: 'zoo', zoo: 'birds' }, []],
    ['Honorarkonsulat', { office: 'diplomatic', diplomatic: 'honorary_consulate' }, []],
    ['namenloser Park', { leisure: 'park' }, []],
    ['Segelflugplatz', { aeroway: 'aerodrome' }, []],
    ['Verkehrsflughafen', { aeroway: 'aerodrome', iata: 'FKB' }, ['flughafen']],
  ])('%s', (_name, tags, types) => {
    expect(typesOf(tags)).toEqual(types);
  });
});
