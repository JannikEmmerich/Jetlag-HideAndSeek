import { describe, expect, test } from 'vitest';
import { UNNAMED_STATION } from '@app/spiel';
import { centreJob, rectangle } from '../../../tests/helpers/job.ts';
import { at, group, route, stop, transit } from '../../../tests/helpers/raw.ts';
import {
  AreaIndex,
  buildTransit,
  comparableName,
  stationName,
  unnamedStations,
  withNearbyNames,
  type NamedPoint,
  type RawRoute,
  type RawTransit,
  type Tags,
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
    ['Rutesheim Rathaus Pos.1', 'Rutesheim Rathaus (Pos. 3)'],
    ['ZOB Haltepunkt 12', 'ZOB Haltepunkt 3'],
    ['Au Elchesheimerstr.', 'Au Elchesheimer Straße'],
    ['Heimerdingen BHF', 'Heimerdingen Bf'],
    ['Bochum Hbf', 'Bochum Hauptbahnhof'],
    ['Kamppi, laituri 12', 'Kamppi'],
    ['Borongaj peron 1', 'Borongaj peron 2'],
    ['Atocha - Vía 4', 'Atocha'],
    ['Bury Interchange STAND C', 'Bury Interchange (Stop D)'],
    ['Plaza de Castilla (Isla 2, Dársena 25)', 'Plaza de Castilla'],
  ])('%s = %s', (a, b) => {
    expect(comparableName(a)).toBe(comparableName(b));
  });

  test.each([
    ['Marktplatz', 'Marktstraße'],
    ['Karlsruhe West', 'Westbahnhof'],
    ['Straße 1', 'Straße 2'],
    ['Am Steig', 'Am'],
    ['Alte Steige', 'Alte'],
    ['An der Steige', 'An der'],
    ['Bochum Hbf', 'Bochum Bf'],
    ['Gran Vía 12', 'Gran'],
  ])('%s ≠ %s', (a, b) => {
    expect(comparableName(a)).not.toBe(comparableName(b));
  });

  test.each([
    'Gleis 24',
    'Steig B',
    '3',
    'Bstg. 2',
    'Gleise 1-2',
    'Bahnsteige 2 und 3',
    'Pos. 2',
    '101a',
    '',
    undefined,
  ])('„%s“ ist kein Name einer Haltestelle', (name) => {
    expect(comparableName(name)).toBeNull();
  });

  test.each(['Steige', 'Haltepunkt', 'Undine'])('„%s“ ist einer', (name) => {
    expect(comparableName(name)).toBe(name.toLowerCase());
  });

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
    expect(stationName([], named('Alte Steige', 'Alte Steige'))).toBe('Alte Steige');
    expect(stationName([], named('Plaza (Isla 2, Dársena 25)'))).toBe('Plaza (Isla 2)');
  });

  test('bei Gleichstand gewinnt der ausgeschriebene', () => {
    expect(stationName([], named('A.-Dosenbach-Str.', 'August-Dosenbach-Straße'))).toBe(
      'August-Dosenbach-Straße',
    );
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

  test('was in einer stop_area weit abseits liegt, gehört nicht dazu', () => {
    // So steht es wirklich in OSM: „Zizenhausen“ enthält einen Halt von Krauchenwies.
    const raw = transit({
      stops: [
        stop('n1', at(-3000), 'Krauchenwies'),
        stop('n2', at(-2960), 'Krauchenwies'),
        stop('n3', at(500), 'Zizenhausen'),
        stop('w4', at(530)),
      ],
      routes: [route(1, ['n1', 'n3', 'w4*']), route(2, ['n2'])],
      stopAreas: [group(77, ['n1', 'n3', 'w4'], { name: 'Zizenhausen' })],
    });
    const { lines, stations } = build(raw);
    expect(stations.map((s) => [s.id, s.name, s.stops.map((p) => p.id)])).toEqual([
      ['n1', 'Krauchenwies', ['n1', 'n2']],
      ['r77', 'Zizenhausen', ['w4', 'n3']],
    ]);
    expect(lines[0].variants[0].stations).toEqual(['n1', 'r77']);
  });

  test('der Name bleibt bei dem Teil, zu dem er passt, auch wenn der kleiner ist', () => {
    const raw = transit({
      stops: [
        stop('n1', at(0), 'Dorf'),
        stop('n2', at(900), 'Wald'),
        stop('n3', at(940), 'Wiese'),
      ],
      routes: [route(1, ['n1', 'n2', 'n3'])],
      stopAreas: [group(77, ['n1', 'n2', 'n3'], { name: 'Dorf' })],
    });
    expect(build(raw).stations.map((s) => [s.id, s.name])).toEqual([
      ['r77', 'Dorf'],
      ['n2', 'Wald'],
      ['n3', 'Wiese'],
    ]);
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

  test('ganz nah darf es auch die Haltestelle einer anderen Linie sein', () => {
    const near = (metres: number) =>
      stationsOf(
        transit({
          stops: [stop('n1', at(0), 'Anger'), stop('w3', at(metres), '1')],
          routes: [route(1, ['n1']), route(2, ['w3*'], { ref: '2' })],
        }),
      );
    expect(near(45)).toEqual([['Anger', ['w3', 'n1']]]);
    expect(near(60)).toEqual([
      ['Anger', ['n1']],
      ['Haltestelle ohne Namen', ['w3']],
    ]);
  });

  test('namenlose Halte nebeneinander sind eine Haltestelle', () => {
    const raw = transit({
      stops: [stop('n1', at(0)), stop('n2', at(20)), stop('n3', at(200))],
      routes: [route(1, ['n1', 'n3']), route(2, ['n2'])],
    });
    expect(stationsOf(raw)).toEqual([
      ['Haltestelle ohne Namen', ['n1', 'n2']],
      ['Haltestelle ohne Namen', ['n3']],
    ]);
  });

  test('ein namenloses Paar verbindet keine zwei benannten Haltestellen', () => {
    const raw = transit({
      stops: [
        stop('n1', at(0), 'Links'),
        stop('n2', at(200), 'Rechts'),
        stop('w3', at(60)),
        stop('w4', at(140)),
      ],
      routes: [route(1, ['n1', 'w3*', 'w4*', 'n2'])],
      stopAreas: [group(77, ['w3', 'w4'])],
    });
    expect(stationsOf(raw).map(([name]) => name)).toEqual(['Links', 'Rechts']);
  });

  test('weit weg von allem bleibt er für sich', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Anger'), stop('w3', at(300))],
      routes: [route(1, ['n1', 'w3*'])],
    });
    expect(stationsOf(raw).map(([name]) => name)).toEqual(['Anger', UNNAMED_STATION]);
  });

  test('Halt und Bahnsteig derselben Fahrt, nur verschieden benannt', () => {
    const pair = (metres: number, routes = [route(1, ['n1', 'w2*'])]) =>
      stationsOf(
        transit({
          stops: [stop('n1', at(0), 'Gewerbegebiet'), stop('w2', at(metres), 'Industriepark')],
          routes,
        }),
      ).length;
    expect(pair(12)).toBe(1);
    expect(pair(20)).toBe(2);
    // Fährt keine Fahrt über beide, könnten es zwei Haltestellen sein.
    expect(pair(12, [route(1, ['n1']), route(2, ['w2*'])])).toBe(2);
  });

  test.each([
    ['Stadtwerke', 'Stadwerke', 1],
    ['Tiefenbach Rathaus', 'Tiefennbach Rathaus', 1],
    ['Rathaus Tiefenbach', 'Tiefennbach Rathaus', 1],
    ['Bergstraße', 'Burgstraße', 2],
    ['Tiefenbach Rathaus', 'Tiefennbach Kirche', 2],
    ['Werkstor10', 'Werkstor1', 2],
    ['Aue', 'Auen', 2],
    ['Casale 25', 'Casale 33', 1],
    ['Messe (Metro) P1', 'Messe (Metro) P20', 1],
    ['Casale 25', 'Casale Nord', 2],
    ['Casale 25', 'Garibaldi 33', 2],
  ])('dicht beieinander und fast derselbe Name: %s, %s', (a, b, expected) => {
    const pair = (metres: number) =>
      stationsOf(
        transit({
          stops: [stop('n1', at(0), a), stop('n2', at(metres), b)],
          routes: [route(1, ['n1']), route(2, ['n2'])],
        }),
      );
    expect(pair(70)).toHaveLength(expected);
    expect(pair(90)).toHaveLength(2);
  });

  test('in Polen steht die Nummer des Steigs im Namen', () => {
    const stops = [
      stop('n1', at(0), 'Wiatraczna 01'),
      stop('n2', at(100), 'Wiatraczna 02'),
      stop('n3', at(200), 'Wiatraczna 11'),
      stop('n4', at(240), 'Mokotowska 12'),
    ];
    const routes = [route(1, ['n1', 'n2', 'n3']), route(2, ['n4'])];
    expect(stationsOf(transit({ stops, routes }))).toEqual([
      // Ohne eine Nummer mit führender Null kann es eine Hausnummer sein.
      ['Mokotowska 12', ['n4']],
      ['Wiatraczna', ['n1', 'n2', 'n3']],
    ]);
  });

  test('die Haltestelle „Bahnhof“ vor einem Bahnhof gehört dazu', () => {
    const pair = (name: string, kind = 'light_rail') =>
      stationsOf(
        transit({
          stops: [
            stop('n1', at(0), 'Stuttgart Rohr'),
            stop('n2', at(50), name),
            stop('n3', at(70), name),
          ],
          routes: [route(1, ['n1'], { route: kind }), route(2, ['n2', 'n3'], { route: 'bus' })],
        }),
      );
    const together = [['Stuttgart Rohr', ['n1', 'n2', 'n3']]];
    expect(pair('Rohr Bahnhof')).toEqual(together);
    expect(pair('Bf')).toEqual(together);
    expect(pair('Südbahnhof')).toEqual(together);
    expect(pair('Bahnhofstraße')).toHaveLength(2);
    // Neben einer Tram heißt „Bahnhof“ nichts, der Bahnhof kann auf der anderen Seite liegen.
    expect(pair('Rohr Bahnhof', 'tram')).toHaveLength(2);
  });

  test('derselbe Name, einmal mit und einmal ohne Ort', () => {
    const pair = (metres: number, other: string) =>
      stationsOf(
        transit({
          stops: [stop('n1', at(0), 'Werderstraße'), stop('n2', at(metres), other)],
          routes: [route(1, ['n1']), route(2, ['n2'])],
        }),
      );
    expect(pair(70, 'Sinsheim, Werderstraße')).toEqual([['Sinsheim, Werderstraße', ['n1', 'n2']]]);
    expect(pair(90, 'Sinsheim, Werderstraße')).toHaveLength(2);
    expect(pair(70, 'Sinsheim, Werkstraße')).toHaveLength(2);
  });

  test('ein Bahnsteig mit anderem Namen als die Haltestelle behält ihn', () => {
    const { stations } = build(
      transit({
        stops: [
          stop('n1', at(0), 'Europaplatz (U)'),
          stop('n2', at(100), ' Kaiserstraße '),
          stop('w3', at(20), 'Gleis 1'),
        ],
        routes: [route(1, ['n1', 'n2', 'w3*'])],
        stopAreas: [group(77, ['n1', 'n2', 'w3'], { name: 'Europaplatz' })],
      }),
    );
    expect(stations[0].stops.map((p) => [p.id, p.name])).toEqual([
      ['w3', undefined],
      ['n1', undefined],
      ['n2', 'Kaiserstraße'],
    ]);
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

  test('dicht beieinander mit verschiedenen Namen: Das entscheidet der Host', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Rathaus'), stop('n2', at(20), 'Kirche')],
      routes: [route(1, ['n1', 'n2'])],
    });
    expect(build(raw).stations).toHaveLength(2);
  });

  test('wo Züge halten, gilt der Name des Bahnhofs, auch wenn mehr Busse halten', () => {
    const name = (station: string) =>
      stationsOf(
        transit({
          stops: [
            stop('n1', at(0), station),
            ...[2, 3, 4].map((i) => stop(`n${i}`, at(i * 20), 'Tübingen ZOB')),
          ],
          routes: [
            route(1, ['n1'], { route: 'light_rail' }),
            route(2, ['n2', 'n3', 'n4'], { route: 'bus' }),
          ],
          stopAreas: [group(77, ['n1', 'n2', 'n3', 'n4'])],
        }),
      ).map(([own]) => own);
    expect(name('Tübingen Hbf')).toEqual(['Tübingen Hbf']);
    // Nur „ZOB“ sagt zu wenig.
    expect(name('ZOB')).toEqual(['Tübingen ZOB']);
  });
});

describe('Fehlende Namen', () => {
  const point = (name: string, east: number, station = false): NamedPoint => ({
    name,
    position: at(east),
    station,
  });
  const names = (raw: RawTransit, points: NamedPoint[]) => {
    const job = centreJob({ selectedModes: ['tram'] });
    const unnamed = unnamedStations(raw, job, area);
    return buildTransit(withNearbyNames(raw, unnamed, points), job, area).stations.map((s) => [
      s.name,
      s.stops.map((p) => p.id),
    ]);
  };
  const single = (kind: string) =>
    transit({ stops: [stop('w1', at(0))], routes: [route(1, ['w1*'], { route: kind })] });

  test('am Bahnsteig steht keiner, am Bahnhof daneben schon', () => {
    const name = (kind: string, points: NamedPoint[]) => names(single(kind), points)[0][0];
    const station = [point('Kelterstraße', 190, true), point('Kelter', 90)];
    expect(name('light_rail', station)).toBe('Kelterstraße');
    expect(name('light_rail', [point('Kelterstraße', 210, true)])).toBe(UNNAMED_STATION);
    // Straßenbahnen und Busse halten auch vor einem Bahnhof, der anders heißt.
    expect(name('tram', station)).toBe(UNNAMED_STATION);
  });

  test('der nächste zählt, ein Bahnhof mehr als eine Bushaltestelle', () => {
    const points = [
      point('Bergstation', -150, true),
      point('Göhren (Rügen)', 60, true),
      point('Göhren, Bahnhof', 10),
      point('Gleis 1', 1),
    ];
    expect(names(single('light_rail'), points)).toEqual([['Göhren (Rügen)', ['w1']]]);
    expect(names(single('bus'), points)).toEqual([['Göhren, Bahnhof', ['w1']]]);
    expect(names(single('bus'), [point('Rathaus', 24)])).toEqual([['Rathaus', ['w1']]]);
    expect(names(single('bus'), [point('Rathaus', 26)])).toEqual([[UNNAMED_STATION, ['w1']]]);
  });

  test('beide Bahnsteige bekommen denselben und sind dann eine Haltestelle', () => {
    const raw = transit({
      stops: [stop('w1', at(0)), stop('w2', at(100)), stop('n3', at(600), 'Lubmin')],
      routes: [route(1, ['w1*', 'w2*', 'n3'], { route: 'light_rail' })],
    });
    expect(names(raw, [])).toHaveLength(3);
    expect(names(raw, [point('Seebad Lubmin', 40, true)])).toEqual([
      ['Lubmin', ['n3']],
      ['Seebad Lubmin', ['w1', 'w2']],
    ]);
  });

  test('ein weiterer Halt derselben Linie kommt dann zur benannten Haltestelle', () => {
    const raw = transit({
      stops: [stop('n1', at(0)), stop('n2', at(90))],
      routes: [route(1, ['n1', 'n2'], { route: 'bus' })],
    });
    expect(names(raw, [point('Michelhof', 10)])).toEqual([['Michelhof', ['n1', 'n2']]]);
  });

  test('wer schon einen Namen hat, behält ihn', () => {
    const raw = transit({
      stops: [stop('n1', at(0), 'Anger'), stop('w2', at(40)), stop('n3', at(9000))],
      routes: [route(1, ['n1', 'w2*', 'n3'], { route: 'light_rail' })],
    });
    // n3 liegt nicht im Gebiet und braucht deshalb keinen.
    expect(unnamedStations(raw, centreJob({}), area)).toEqual([]);
    expect(names(raw, [point('Brunnen', 41, true)])).toEqual([['Anger', ['w2', 'n1']]]);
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

  describe('Nummern, die nicht für die ganze Linie stehen', () => {
    const there = { from: 'Anger', to: 'Chaussee' };
    const back = { from: 'Chaussee', to: 'Anger' };
    const train = (id: number, tags: Tags): RawRoute => ({
      ...route(id, ['n1', 'n3']),
      tags: { type: 'route', route: 'train', service: 'commuter', ...tags },
    });
    const refsOf = (routes: RawRoute[], tags: Tags) => {
      const members = routes.map((r) => `r${r.id}`);
      const masters = [group(9, members, { type: 'route_master', ...tags })];
      const { lines } = build(transit({ stops, routes, masters }), ['sbahn', 'bus']);
      return lines.map((l) => [l.ref, l.variants.length]);
    };

    test('ohne Nummer heißt die Linie wie ihr route_master, nicht wie jede Richtung', () => {
      const routes = [
        train(1, { name: 'Anger => Chaussee', ...there }),
        train(2, { name: 'Chaussee => Anger', ...back }),
      ];
      expect(refsOf(routes, { name: 'Anger - Chaussee' })).toEqual([['Anger - Chaussee', 2]]);
      expect(refsOf(routes, { ref: 'R7', name: 'Anger - Chaussee' })).toEqual([['R7', 2]]);
      expect(refsOf(routes, {})).toEqual([['Anger => Chaussee', 2]]);
    });

    test('Start und Ziel im Namen fallen weg, verschiedene Linien bleiben es trotzdem', () => {
      const routes = [
        train(1, { name: 'Bummelzug: Anger => Chaussee', ...there }),
        train(2, { name: 'Bummelzug : Anger → Brunnen', from: 'Anger', to: 'Brunnen' }),
      ];
      const { lines } = build(transit({ stops, routes }), ['sbahn']);
      expect(lines.map((l) => [l.ref, l.label])).toEqual([
        ['Bummelzug', 'Bummelzug Anger – Brunnen'],
        ['Bummelzug', 'Bummelzug Anger – Chaussee'],
      ]);
      // Ohne from und to stünde die Strecke sonst nirgends.
      expect(refsOf([train(1, { name: 'Bummelzug: Anger => Chaussee' })], {})).toEqual([
        ['Bummelzug: Anger => Chaussee', 1],
      ]);
    });

    test('hat jede Richtung eine eigene Nummer, gilt die des route_master', () => {
      const routes = [
        train(1, { ref: 'U ANG-CHA', ...there }),
        train(2, { ref: 'U CHA-ANG', ...back }),
        train(3, { ref: 'U ANG-BRU', from: 'Anger', to: 'Brunnen' }),
      ];
      expect(refsOf(routes, { ref: 'U ANG' })).toEqual([['U ANG', 3]]);
      // Wie die Linie heißt, weiß sonst niemand.
      expect(refsOf(routes, {})).toHaveLength(3);
    });

    test('fährt eine Nummer hin und zurück, ist sie eine eigene Linie', () => {
      const routes = [
        train(1, { ref: 'R3', ...there }),
        train(2, { ref: 'R3', ...back }),
        train(3, { ref: 'R4', ...there }),
      ];
      expect(refsOf(routes, { ref: 'R3/R4' })).toEqual([
        ['R3', 2],
        ['R4', 1],
      ]);
    });

    test('ohne Start und Ziel ist die Richtung unklar, dann bleibt es bei den Nummern', () => {
      const routes = [train(1, { ref: 'R3' }), train(2, { ref: 'R4' })];
      expect(refsOf(routes, { ref: 'R3/R4' })).toHaveLength(2);
    });

    test('nur bei Zügen, am Bus steht die Nummer der Richtung außen dran', () => {
      const routes = [
        train(1, { route: 'bus', ref: 'C1', ...there }),
        train(2, { route: 'bus', ref: 'C2', ...back }),
      ];
      expect(refsOf(routes, { ref: 'C' })).toHaveLength(2);
    });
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
