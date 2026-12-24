import { describe, expect, test } from 'vitest';
import { centreJob, rectangle } from '../../../tests/helpers/job.ts';
import { at, group, route, stop, transit } from '../../../tests/helpers/raw.ts';
import {
  AreaIndex,
  buildTransit,
  comparableName,
  stationName,
  type RawTransit,
} from '../src/index.ts';

const area = new AreaIndex(rectangle(8.35, 48.95, 8.45, 49.05));
const build = (raw: RawTransit, selectedModes = ['tram']) =>
  buildTransit(raw, centreJob({ selectedModes }), area);
const stationsOf = (raw: RawTransit) =>
  build(raw).stations.map((s) => [s.name, s.stops.map((p) => p.id)]);

describe('Namen vergleichen', () => {
  test.each([
    ['August-Dosenbach-Straße', 'August-Dosenbach-Str.'],
    ['Hauptstraße', 'Hauptstrasse'],
    ['Europaplatz (U)', 'Europaplatz (Karlstraße)'],
    ['Bahnhof Hagsfeld', 'Hagsfeld Bahnhof'],
    ['Tullastraße/Alter Schlachthof', 'Tullastraße / Alter Schlachthof'],
    ['Untertürkheim, Bahnsteig 6', 'Untertürkheim'],
    ['ZOB Steig 2', 'ZOB [Bstg. 11a]'],
  ])('%s = %s', (a, b) => {
    expect(comparableName(a)).toBe(comparableName(b));
  });

  test.each([
    ['Marktplatz', 'Marktstraße'],
    ['Karlsruhe West', 'Westbahnhof'],
    ['Straße 1', 'Straße 2'],
    ['Am Steig', 'Am'],
  ])('%s ≠ %s', (a, b) => {
    expect(comparableName(a)).not.toBe(comparableName(b));
  });

  test.each(['Gleis 24', 'Steig B', '3', 'Bstg. 2', 'Gleise 1-2', '101a', '', undefined])(
    '„%s“ ist kein Name einer Haltestelle',
    (name) => {
      expect(comparableName(name)).toBeNull();
    },
  );

  test('ein Zusatz ohne Rest davor bleibt stehen', () => {
    expect(comparableName('(Betriebshof)')).toBe('betriebshof');
  });
});

describe('Name der Haltestelle', () => {
  const named = (...names: (string | undefined)[]) =>
    names.map((name, i) => stop(`n${i}`, at(i), name));

  test('der Name der stop_area gewinnt', () => {
    expect(stationName(['Marktplatz'], named('Marktplatz (U)', 'Marktplatz (U)'))).toBe('Marktplatz');
  });

  test('heißt sie nur „Bahnhof“, gewinnt der genauere Name der Halte', () => {
    expect(stationName(['Bahnhof'], named('Blankenloch Bahnhof', 'Gleis 1'))).toBe('Blankenloch Bahnhof');
  });

  test('sonst der häufigste, Bahnsteignamen zählen nicht', () => {
    expect(stationName([], named('Gleis 1', 'Gleis 1', 'Hbf', 'Hbf', 'Hauptbahnhof'))).toBe('Hbf');
    expect(stationName([], named('Gleis 1', undefined))).toBeNull();
    expect(stationName(['ZOB'], named('ZOB Steig 1', 'ZOB Steig 2'))).toBe('ZOB');
    expect(stationName([], named('ZOB (Steig 1)'))).toBe('ZOB');
  });

  test('verschiedene Zusätze fallen weg, ein einheitlicher bleibt', () => {
    expect(stationName([], named('Europaplatz (U)', 'Europaplatz (Karlstraße)'))).toBe('Europaplatz');
    expect(stationName([], named('Ettlinger Tor (U)', 'Ettlinger Tor (U)'))).toBe('Ettlinger Tor (U)');
  });
});

describe('Zusammenfassen', () => {
  test('beide Richtungen mit gleichem Namen in der Nähe', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Anger'), stop('n2', at(60), 'Anger'), stop('n3', at(600), 'Anger')],
      routes: [route(1, ['n1', 'n3']), route(2, ['n2'])],
    });
    // 600 m weiter liegt eine andere Haltestelle, die nur genauso heißt.
    expect(stationsOf(raw)).toEqual([
      ['Anger', ['n1', 'n2']],
      ['Anger', ['n3']],
    ]);
  });

  test('stop_area verbindet auch verschiedene Namen und größere Abstände', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Bahnhofsvorplatz'), stop('w2', at(400), 'Hbf (Tram)')],
      routes: [route(1, ['n1', 'w2*'])],
      stopAreas: [group(77, ['n1', 'w2'], { name: 'Hauptbahnhof' })],
    });
    const { stations } = build(raw);
    expect(stations).toHaveLength(1);
    expect(stations[0]).toMatchObject({ id: 'r77', name: 'Hauptbahnhof' });
  });

  test('ein Halt außerhalb der stop_area kommt über ihren Namen dazu', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Gleis 1'), stop('n2', at(80), 'Marktplatz')],
      routes: [route(1, ['n1']), route(2, ['n2'])],
      stopAreas: [group(77, ['n1'], { name: 'Marktplatz' })],
    });
    expect(stationsOf(raw)).toEqual([['Marktplatz', ['n1', 'n2']]]);
  });

  test('ein namenloser Bahnsteig geht zur nächsten Haltestelle derselben Linie', () => {
    const raw = transit({
      stops: [
        stop('n1', at(0), 'Links'),
        stop('n2', at(70), 'Rechts'),
        stop('w3', at(40)),
        stop('w4', at(45)),
      ],
      routes: [route(1, ['n1', 'w3*']), route(2, ['n2', 'w4*'], { ref: '2' })],
    });
    // w3 läge näher an „Rechts“, dort hält aber nur die andere Linie.
    expect(stationsOf(raw)).toEqual([
      ['Links', ['w3', 'n1']],
      ['Rechts', ['w4', 'n2']],
    ]);
  });

  test('weit weg von allem bleibt er für sich, mit Hinweis', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Anger'), stop('w3', at(300))],
      routes: [route(1, ['n1', 'w3*'])],
    });
    const { stations, notes } = build(raw);
    expect(stations.map((s) => s.name)).toEqual(['Anger', 'Haltestelle ohne Namen']);
    expect(notes[0]).toEqual({
      kind: 'warning',
      text: expect.stringContaining('Eine Haltestelle hat in OSM keinen Namen'),
    });
  });

  test('Haltestellen außerhalb des Gebiets fallen weg', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Drinnen'), stop('n2', at(9000), 'Draußen')],
      routes: [route(1, ['n1', 'n2'])],
    });
    const { lines, stations } = build(raw);
    expect(stations.map((s) => s.name)).toEqual(['Drinnen']);
    expect(lines[0].variants[0].stations).toEqual(['n1']);
  });

  test('dicht beieinander mit verschiedenen Namen: ein Hinweis, keine Automatik', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Stadtwerke'), stop('n2', at(50), 'Stadwerke')],
      routes: [route(1, ['n1', 'n2'])],
    });
    const { stations, notes } = build(raw);
    expect(stations).toHaveLength(2);
    expect(notes[0].text).toContain('Stadtwerke / Stadwerke');
  });
});

describe('Reihenfolge der Halte', () => {
  const stops = ['Anger', 'Brunnen', 'Chaussee', 'Damm'].flatMap((name, i) => [
    stop(`n${i + 1}`, at(i * 500), name),
    stop(`w${i + 1}`, at(i * 500 + 10), name),
  ]);
  const order = (members: string[]) => {
    const { lines, stations } = build(transit({ stops, routes: [route(1, members)] }));
    const names = new Map(stations.map((s) => [s.id, s.name]));
    return lines[0].variants[0].stations.map((id) => names.get(id));
  };

  test.each([
    ['Halt und Bahnsteig abwechselnd', ['n1', 'w1*', 'n2', 'w2*', 'n3', 'w3*', 'n4', 'w4*']],
    ['erst alle Halte, dann alle Bahnsteige', ['n1', 'n2', 'n3', 'n4', 'w1*', 'w2*', 'w3*', 'w4*']],
    ['ein Bahnsteig an der falschen Stelle', ['w4*', 'n1', 'w1*', 'n2', 'w2*', 'n3', 'w3*', 'n4']],
    ['nur Bahnsteige', ['w1*', 'w2*', 'w3*', 'w4*']],
    ['ein Halt fehlt, der Bahnsteig steht richtig', ['n1', 'w1*', 'w2*', 'n3', 'w3*', 'n4']],
    ['der erste Halt fehlt', ['w1*', 'n2', 'w2*', 'n3', 'n4']],
  ])('%s', (_name, members) => {
    expect(order(members)).toEqual(['Anger', 'Brunnen', 'Chaussee', 'Damm']);
  });
});

describe('Linien', () => {
  const stops = [
    stop('n1', at(0), 'Anger'),
    stop('n2', at(500), 'Brunnen'),
    stop('n3', at(1000), 'Chaussee'),
  ];

  test('Hin- und Rückfahrt sind eine Linie mit zwei Fahrten', () => {
    const { lines } = build(
      transit({
        stops,
        routes: [
          route(1, ['n1', 'n2'], { from: 'Anger', to: 'Brunnen' }),
          route(2, ['n2', 'n1'], { from: 'Brunnen', to: 'Anger' }),
        ],
        masters: [group(9, ['r1', 'r2'], { type: 'route_master' })],
      }),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].variants.map((v) => [v.from, v.to, v.stations])).toEqual([
      ['Anger', 'Brunnen', ['n1', 'n2']],
      ['Brunnen', 'Anger', ['n2', 'n1']],
    ]);
  });

  test('gleiche Nummer in zwei Verbünden bleibt getrennt', () => {
    const { lines, stations } = build(
      transit({
        stops,
        routes: [
          route(1, ['n1', 'n2'], { ref: 'S1', network: 'Verbund Nord', 'network:short': 'VN' }),
          route(2, ['n2', 'n3'], { ref: 'S1', network: 'Verbund Süd', 'network:short': 'VS' }),
        ],
      }),
    );
    expect(lines.map((l) => l.label)).toEqual(['S1 (VN)', 'S1 (VS)']);
    const middle = stations.find((s) => s.name === 'Brunnen')!;
    expect(middle.stops[0].lines.sort()).toEqual(lines.map((l) => l.id).sort());
  });

  test('gleiche Nummer im selben Verbund: route_master trennt, der Laufweg steht dabei', () => {
    const { lines } = build(
      transit({
        stops,
        routes: [
          route(1, ['n1', 'n2'], { ref: 'S6', from: 'Anger', to: 'Brunnen' }),
          route(2, ['n2', 'n3'], { ref: 'S6', from: 'Brunnen', to: 'Chaussee' }),
        ],
        masters: [group(8, ['r1'], { type: 'route_master' }), group(9, ['r2'], { type: 'route_master' })],
      }),
    );
    expect(lines.map((l) => l.label)).toEqual([
      'S6 (Verkehrsverbund Test) Anger – Brunnen',
      'S6 (Verkehrsverbund Test) Brunnen – Chaussee',
    ]);
  });

  test('eine Fahrt ohne route_master kommt zur passenden Linie', () => {
    const { lines } = build(
      transit({
        stops,
        routes: [route(1, ['n1', 'n2']), route(2, ['n2', 'n1']), route(3, ['n2', 'n3'], { ref: '2' })],
        masters: [group(9, ['r1'], { type: 'route_master' })],
      }),
    );
    expect(lines.map((l) => [l.ref, l.variants.length])).toEqual([
      ['1', 2],
      ['2', 1],
    ]);
  });

  test('geplante Linien und Fernbusse zählen nicht', () => {
    const { lines } = build(
      transit({
        stops,
        routes: [
          route(1, ['n1'], { state: 'proposed' }),
          route(2, ['n1'], { route: 'bus', ref: 'N42', network: 'FlixBus' }),
          route(4, ['n1'], { route: 'bus', ref: '7', service: 'long_distance' }),
          route(3, ['n1'], { route: 'bus', ref: '42' }),
        ],
      }),
    );
    expect(lines.map((l) => l.ref)).toEqual(['42']);
  });

  test('ein gewähltes Verkehrsmittel ohne Linie wird gemeldet', () => {
    const { notes } = build(transit({ stops, routes: [route(1, ['n1'])] }), ['tram', 'ubahn']);
    expect(notes).toEqual([{ kind: 'warning', text: 'U-Bahn: Im Gebiet hält keine solche Linie.' }]);
  });

  test('Farben: kurze und lange Schreibweise, Unsinn fällt weg', () => {
    const colour = (value: string) =>
      build(transit({ stops, routes: [route(1, ['n1'], { colour: value })] })).lines[0].colour;
    expect(colour('#F80')).toBe('#ff8800');
    expect(colour('00a0C0')).toBe('#00a0c0');
    expect(colour('rot"><script>')).toBeNull();
  });
});
