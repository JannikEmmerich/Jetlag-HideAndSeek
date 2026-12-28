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

test('ein Strich heißt: nicht eingetragen', () => {
  const only: TagFilter = { any: [{ service: ['-'], route: ['train'] }], none: [] };
  expect(matchesFilter(only, { route: 'train' })).toBe(true);
  expect(matchesFilter(only, { route: 'train', service: 'night' })).toBe(false);
  const orLocal: TagFilter = { any: [{ route: ['train'], service: ['-', 'local'] }], none: [] };
  expect(matchesFilter(orLocal, { route: 'train' })).toBe(true);
  expect(matchesFilter(orLocal, { route: 'train', service: 'local' })).toBe(true);
  expect(matchesFilter(orLocal, { route: 'train', service: 'night' })).toBe(false);
  const except: TagFilter = { any: [{ route: ['*'] }], none: [{ name: ['-'] }] };
  expect(matchesFilter(except, { route: 'train', name: 'Regio' })).toBe(true);
  expect(matchesFilter(except, { route: 'train' })).toBe(false);
});

test('Vorauswahl: jede passende Regel hat einen der Schlüssel', () => {
  expect(requiredKeys([filter])).toEqual(new Set(['leisure', 'route']));
  const missing: TagFilter = { any: [{ service: ['-', 'local'], route: ['train'] }], none: [] };
  expect(requiredKeys([missing])).toEqual(new Set(['route']));
});

test('Übersetzung für Overpass', () => {
  expect(ruleToOverpass({ leisure: ['park'], name: ['*'] })).toBe('["leisure"="park"]["name"]');
  expect(ruleToOverpass({ route: ['tram', 'light_rail'] })).toBe('["route"~"^tram$|^light_rail$"]');
  expect(ruleToOverpass({ ref: ['~^S ?[0-9]'] })).toBe('["ref"~"(^S ?[0-9])"]');
  expect(ruleToOverpass({ route: ['train'], service: ['-'] })).toBe('["route"="train"][!"service"]');
  // Diese Bedingung kennt Overpass nicht. Was zu viel kommt, sortiert matchesFilter() aus.
  expect(ruleToOverpass({ route: ['train'], service: ['-', 'local'] })).toBe('["route"="train"]');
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

  // So stehen Züge anderswo in OSM.
  test.each<[string, Tags, string[]]>([
    ['Madrid', { ref: 'C-3', service: 'commuter', network: 'Cercanías Madrid' }, ['sbahn']],
    ['Dublin, ohne Nummer', { name: 'DART: Howth => Bray', service: 'commuter' }, ['sbahn']],
    ['Palma', { ref: 'T3', service: 'light_rail' }, ['sbahn']],
    ['Paris', { ref: 'A', network: 'RER', service: 'commuter' }, ['sbahn']],
    ['Paris, ohne service', { ref: 'D', network: 'RER' }, ['sbahn']],
    ['Stockholm, ohne service', { ref: '27', network: 'SL' }, ['sbahn']],
    ['Posen, ohne service', { ref: 'PKM4' }, ['sbahn']],
    ['Brüssel, S-Bahn als regional', { ref: 'S1', service: 'regional' }, ['sbahn']],
    ['Bern, RE als commuter', { ref: 'RE5', service: 'commuter' }, ['regionalzug']],
    ['Barcelona, beides', { ref: 'R1', service: 'commuter' }, ['sbahn', 'regionalzug']],
    ['Ulm, Regio-S-Bahn', { ref: 'RS 5', service: 'regional' }, ['sbahn', 'regionalzug']],
    ['Lyon', { ref: 'K13', service: 'regional' }, ['regionalzug']],
    ['Minsk, zwei Angaben', { ref: '7027', service: 'regional;international' }, ['regionalzug']],
    ['Poitiers, ohne service', { ref: 'TER 14', name: 'TER 14 : Poitiers' }, ['regionalzug']],
    ['Cork, nur mit Verbund', { name: 'Cork - Mallow', network: 'Commuter' }, ['regionalzug']],
    ['Museumsbahn', { name: 'Train 1900: Pétange => Fond-de-Gras', operator: 'AMTF' }, []],
    ['Museumsbahn mit Nummer', { ref: 'JKD', service: 'tourism' }, []],
    ['Museumsbahn, ohne service', { ref: 'DBK', network: 'DBK', usage: 'tourism' }, []],
    ['TGV', { ref: 'TGV 515', service: 'high_speed', network: 'TGV' }, []],
    ['TGV, ohne service', { ref: '6202', name: 'TGV InOui 6202 : Perpignan', network: 'TGV' }, []],
    ['Railjet, ohne service', { ref: 'RJ 133', network: 'ÖBB railjet' }, []],
    ['Belgischer Intercity', { ref: 'IC-04', service: 'national', network: 'IC' }, []],
  ])('Zug in: %s', (_name, tags, modes) => {
    expect(modesOf({ route: 'train', ...tags })).toEqual(modes);
  });

  test('die S-Bahn in Kopenhagen steht als Stadtbahn in OSM', () => {
    const tags = { route: 'light_rail', ref: 'A', name: 'S-tog A: Hillerød => Hundige' };
    expect(modesOf(tags)).toEqual(['sbahn', 'tram']);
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
