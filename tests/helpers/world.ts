import {
  defaultEdits,
  EARTH_RADIUS_M,
  tangentPlane,
  toLonLat,
  toVec,
  World,
  type LonLat,
  type PlaceTypeInfo,
  type Region,
  type RegionEdits,
} from '@app/spiel';
import { rectangle } from './job.ts';
import { tinyRegion } from './region.ts';

/** Zufall mit festem Startwert, damit sich jeder Fehler wiederholen lässt */
export class Dice {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Gleichmäßig zwischen `min` und `max` */
  number(min = 0, max = 1): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return min + (((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * (max - min);
  }

  whole(min: number, max: number): number {
    return Math.floor(this.number(min, max + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[this.whole(0, items.length - 1)];
  }

  /** Ein Punkt im Kreis, bis genau an den Rand */
  near(centre: LonLat, radiusM: number): LonLat {
    const angle = this.number(0, 2 * Math.PI);
    return shifted(centre, angle, radiusM * Math.min(1, 1.1 * Math.sqrt(this.number())));
  }
}

/** `meters` weit in eine Richtung, 0 ist Osten */
export function shifted(from: LonLat, angle: number, meters: number): LonLat {
  const flat = EARTH_RADIUS_M * Math.tan(meters / EARTH_RADIUS_M);
  return toLonLat(tangentPlane(toVec(from))(flat * Math.cos(angle), flat * Math.sin(angle)));
}

const placeType = (id: string, reference: PlaceTypeInfo['reference']): PlaceTypeInfo => ({
  id,
  name: id,
  plural: id,
  reference,
  bufferKm: 10,
  maxDistanceKm: 5,
  complete: true,
});

type StationAt = { id: string; at: LonLat; lines?: string[] };

const stationsAt = (list: StationAt[]): Region['stations'] =>
  list.map(({ id, at: [lon, lat], lines = ['r1/1'] }) => ({
    id,
    name: `Haltestelle ${id}`,
    stops: [{ id, lon, lat, lines }],
  }));

const lineOf = (id: string, variants: Record<string, string[]>): Region['lines'][0] => ({
  id,
  ref: id,
  label: id,
  networks: [],
  modes: ['tram'],
  colour: null,
  variants: Object.entries(variants).map(([variant, stations]) => ({
    id: variant,
    from: null,
    to: null,
    stations,
  })),
});

/** So viele Kilometer nördlich vom Startpunkt der Reihe, wahlweise nach Osten versetzt */
export function kmNorth(km: number, eastKm = 0): LonLat {
  const lat = 49 + (km * 1000 * 180) / (Math.PI * EARTH_RADIUS_M);
  return eastKm === 0 ? [8, lat] : shifted([8, lat], 0, eastKm * 1000);
}

/**
 * Elf Haltestellen von Süden nach Norden, je einen Kilometer auseinander: n100 bei 0 km bis
 * n110 bei 10 km. Alles andere liegt so, dass die Grenze bei 5 km gut nachzurechnen ist.
 */
export function rowRegion(): Region {
  const ids = Array.from({ length: 11 }, (_, i) => `n${100 + i}`);
  const south = ids.slice(0, 6);
  const area = rectangle(7.5, 48.5, 8.5, 49.5);
  const place = (id: string, type: string, name: string, km: number) => {
    const [lon, lat] = kmNorth(km);
    return { id, type, name, lon, lat, inside: true };
  };
  const [, border] = kmNorth(5);
  const [, peak] = kmNorth(8);
  const [, start] = kmNorth(0);
  return tinyRegion({
    area,
    selectedModes: ['tram'],
    lines: [lineOf('r1/1', { r11: ids, r12: ids.filter((_, i) => i % 2 === 0) }), lineOf('r2/2', { r21: south })],
    stations: stationsAt(
      ids.map((id, i) => ({
        id,
        at: kmNorth(i),
        lines: south.includes(id) ? ['r1/1', 'r2/2'] : ['r1/1'],
      })),
    ),
    placeTypes: [
      placeType('park', 'point'),
      placeType('museum', 'point'),
      placeType('kino', 'point'),
      placeType('zoo', 'point'),
      placeType('fluss', 'course'),
    ],
    places: [
      place('w1', 'park', 'Südpark', 2),
      place('w2', 'park', 'Nordpark', 8),
      place('w3', 'museum', 'Heimatmuseum', 2),
      place('w4', 'museum', 'Kunsthalle', 8),
      place('w5', 'kino', 'Lichtspiele', 0),
    ],
    courses: [
      {
        id: 'w6',
        type: 'fluss',
        name: 'Alb',
        linesInside: [[[7.5, start], [8, start]], [[8, start], [8.5, start]]],
        linesOutside: [],
      },
    ],
    adminLevels: [
      {
        id: 'gemeinde',
        name: 'Gemeinde',
        levels: [8],
        coverage: 1,
        areas: [
          { id: 'r1', name: 'Süddorf', area: rectangle(7.5, 48.5, 8.5, border) },
          { id: 'r2', name: 'Norddorf', area: rectangle(7.5, border, 8.5, peak) },
          // Die Grenze bei 8 km trennt zwei fremde Gemeinden. Für die Süddorfer zählt sie nicht.
          { id: 'r5', name: 'Bergdorf', area: rectangle(7.5, peak, 8.5, 49.5) },
        ],
      },
      {
        id: 'kreis',
        name: 'Landkreis',
        levels: [6],
        coverage: 1,
        areas: [
          { id: 'r3', name: 'Südkreis', area: rectangle(7.5, 48.5, 8.5, start) },
          { id: 'r4', name: 'Nordkreis', area: rectangle(7.5, start, 8.5, 49.5) },
        ],
      },
    ],
  });
}

export function rowWorld(): World {
  const region = rowRegion();
  return new World(region, defaultEdits(region));
}

/** Größe der Stadt oder des ganzen Landes, dazu der passende Zonenradius */
export const SCALES = {
  city: { box: [8.2, 48.85, 8.6, 49.15], zoneM: 400, nearM: 3_000 },
  country: { box: [7.6, 47.6, 10.4, 49.7], zoneM: 800, nearM: 20_000 },
} as const;

export interface RandomWorld {
  world: World;
  region: Region;
  edits: RegionEdits;
  dice: Dice;
  zoneM: number;
  /** Ein Punkt irgendwo im Gebiet oder nah an etwas, das eine Grenze bilden könnte */
  somewhere: () => LonLat;
}

/** Eine erfundene Gegend. Vieles liegt nah beieinander, damit oft Grenzen durch Zonen laufen. */
export function randomWorld(seed: number, scale: keyof typeof SCALES): RandomWorld {
  const dice = new Dice(seed);
  const { box, zoneM, nearM } = SCALES[scale];
  const anywhere = (): LonLat => [dice.number(box[0], box[2]), dice.number(box[1], box[3])];
  const spots: LonLat[] = [anywhere(), anywhere(), anywhere()];
  const somewhere = () => (dice.number() < 0.3 ? anywhere() : dice.near(dice.pick(spots), nearM));

  const places = (['park', 'museum'] as const).flatMap((type, t) =>
    Array.from({ length: dice.pick([1, 2, 5, 40]) }, (_, i) => {
      const [lon, lat] = somewhere();
      return { id: `w${1000 * (t + 1) + i}`, type, name: `${type} ${i}`, lon, lat, inside: true };
    }),
  );
  const courses = Array.from({ length: dice.whole(1, 4) }, (_, i) => {
    let p = somewhere();
    const line = [p];
    for (let k = dice.whole(1, 30); k > 0; k--) line.push((p = dice.near(p, nearM / 3)));
    return { id: `w${9000 + i}`, type: 'fluss', name: `Fluss ${i}`, linesInside: [line], linesOutside: [] };
  });
  const stations = Array.from({ length: 12 }, (_, i) => ({
    id: `n${i + 1}`,
    at: somewhere(),
    lines: i % 2 === 0 ? ['r1/1', 'r2/2'] : ['r1/1'],
  }));

  const region = tinyRegion({
    area: rectangle(...(box as unknown as [number, number, number, number])),
    selectedModes: ['tram'],
    lines: [
      lineOf('r1/1', { r11: stations.map((s) => s.id) }),
      lineOf('r2/2', { r21: stations.filter((_, i) => i % 2 === 0).map((s) => s.id) }),
    ],
    stations: stationsAt(stations),
    placeTypes: [placeType('park', 'point'), placeType('museum', 'point'), placeType('fluss', 'course')],
    places,
    courses,
    adminLevels: [
      {
        id: 'gemeinde',
        name: 'Gemeinde',
        levels: [8],
        coverage: 0.9,
        areas: patches(dice, box, spots[0]),
      },
    ],
  });
  const edits = defaultEdits(region);
  return { world: new World(region, edits), region, edits, dice, zoneM, somewhere };
}

/**
 * Teilt das Gebiet in schiefe Vierecke, eine Ecke liegt bei `spot`. Eine Fläche fehlt, aber
 * keine überlappt eine andere, denn das kommt auch in echten Daten nicht vor.
 */
function patches(dice: Dice, box: readonly number[], [lon, lat]: LonLat) {
  const [xs, spotX] = cuts(box[0], box[2], lon);
  const [ys, spotY] = cuts(box[1], box[3], lat);
  const n = xs.length - 1;
  const corners = ys.map((y, j) =>
    xs.map((x, i): LonLat => {
      const inner = i > 0 && i < n && j > 0 && j < n;
      if (!inner || (i === spotX && j === spotY)) return [x, y];
      return [x + wobble(dice, xs, i), y + wobble(dice, ys, j)];
    }),
  );
  const areas: Region['adminLevels'][0]['areas'] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (x === 0 && y === 0) continue;
      const ring = [corners[y][x], corners[y][x + 1], corners[y + 1][x + 1], corners[y + 1][x]];
      areas.push({ id: `r${10 * y + x}`, name: `Dorf ${x}/${y}`, area: [[[...ring, ring[0]]]] });
    }
  }
  return areas;
}

/** Drei Streifen, die Grenze mit der gelieferten Nummer liegt genau bei `at`. */
function cuts(min: number, max: number, at: number): [number[], number] {
  return at < (min + max) / 2
    ? [[min, at, (at + max) / 2, max], 1]
    : [[min, (min + at) / 2, at, max], 2];
}

/** Weniger als der halbe Streifen, sonst könnten sich zwei Kanten kreuzen. */
function wobble(dice: Dice, borders: number[], i: number): number {
  return dice.number(-0.3, 0.3) * Math.min(borders[i] - borders[i - 1], borders[i + 1] - borders[i]);
}
