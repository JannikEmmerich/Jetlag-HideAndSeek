import {
  EARTH_RADIUS_M,
  pointInPolygon,
  simplifyLine,
  simplifyRing,
  toVec,
  type Bbox,
  type LonLat,
  type MultiPolygonCoords,
  type PolygonCoords,
  type Ring,
} from '../geo.ts';
import type { Margin } from './area.ts';

/** Eine erlaubte Fläche, wie die Karte sie zeichnet */
export interface Drawing {
  /** Die Fläche, am Rand des Ausschnitts abgeschnitten */
  area: MultiPolygonCoords;
  /** Ihr Rand, ohne die Stellen, an denen nur der Ausschnitt endet */
  lines: LonLat[][];
}

/** Feiner muss die Zeichnung nicht werden. */
const FINEST_M = 15;
/** Ab so vielen Feldern am Rand der Fläche wird nicht weiter unterteilt. */
const MAX_FIELDS = 8_000;
/** Spielraum für Rundungen, sonst reißt der Rand an der Ecke eines Felds ab. */
const SLACK_M = 0.5;

/** So genau liegen die gezeichneten Punkte auf dem Rand, als Anteil an der Größe eines Felds */
const PRECISION = 1 / 50;

/**
 * Zeichnet den Rand einer Fläche dort, wo `margin` null ist. Der Ausschnitt wird in Felder
 * geteilt, und nur wo der Rand verläuft, wird weiter unterteilt. In jedem Feld entsteht ein
 * gerades Stück, zusammen ergeben sie geschlossene Ringe.
 */
export function drawArea(margin: Margin, window: Bbox): Drawing {
  const at = placeIn(window);
  const marginAt = (x: number, y: number) => margin(toVec(at(x, y)));

  const { fields, size, fieldM } = findBorder(marginAt, window, FINEST_M);
  const toleranceM = fieldM * PRECISION;
  const values = new Map<number, number>();
  const valueOf = (x: number, y: number) => {
    const key = y * (size + 1) + x;
    let value = values.get(key);
    if (value === undefined) values.set(key, (value = marginAt(x / size, y / size)));
    return value;
  };

  /** Schnittpunkt des Rands mit einer Feldkante, für beide Felder daneben derselbe */
  const crossings = new Map<number, [x: number, y: number]>();
  /** Von Kante zu Kante, die Fläche liegt immer links. */
  const next = new Map<number, number>();
  const targets = new Set<number>();
  for (const [x, y] of fields) {
    const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const;
    const heights = corners.map(([cx, cy]) => valueOf(cx, cy));
    /** Kanten gegen den Uhrzeigersinn: Wo verlässt man die Fläche, wo betritt man sie? */
    const leaving: number[] = [];
    const entering: number[] = [];
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      const inside = heights[i] >= 0;
      if (inside === heights[k] >= 0) continue;
      const [ax, ay] = corners[i];
      const [bx, by] = corners[k];
      const key = 2 * (Math.min(ay, by) * (size + 1) + Math.min(ax, bx)) + (i % 2);
      if (!crossings.has(key)) {
        const pointAt = (share: number): [number, number] => [
          (ax + (bx - ax) * share) / size,
          (ay + (by - ay) * share) / size,
        ];
        const heightAt = (share: number) => marginAt(...pointAt(share));
        crossings.set(key, pointAt(findZero(heightAt, heights[i], heights[k], toleranceM)));
      }
      (inside ? leaving : entering).push(key);
    }
    // Liegen zwei Ecken schräg gegenüber in der Fläche, entscheidet die Mitte, ob beide
    // zusammenhängen. `heights[0] >= 0` sagt, welche Kante in den Listen zuerst kommt.
    const joined = leaving.length === 2 && marginAt((x + 0.5) / size, (y + 0.5) / size) >= 0;
    leaving.forEach((from, i) => {
      const shift = leaving.length === 2 && joined !== heights[0] >= 0 ? 1 - i : i;
      next.set(from, entering[shift]);
      targets.add(entering[shift]);
    });
  }

  const { closed, open } = trace(next, targets, crossings);
  const rings = [...closed, ...closeAlongEdge(open)];
  if (open.length === 0 && valueOf(0, 0) >= 0) rings.push([...CORNERS]);
  const placed = (line: Path) => line.map(([x, y]) => at(x, y));
  return {
    area: polygonsOf(
      rings.map((ring) => simplifyRing(placed([...ring, ring[0]]), toleranceM)).filter((r) => r !== null),
    ),
    lines: [...open, ...closed.map((ring) => [...ring, ring[0]])].map((line) =>
      simplifyLine(placed(line), toleranceM),
    ),
  };
}

/**
 * Wo der Rand verläuft, nur grob, dafür ohne Lücken und schnell. Jede Stelle des Rands liegt
 * höchstens `reachM` von einem der Punkte entfernt.
 */
export function sketchBorder(margin: Margin, window: Bbox, finestM: number) {
  const at = placeIn(window);
  const { fields, size, fieldM } = findBorder((x, y) => margin(toVec(at(x, y))), window, finestM);
  return {
    points: fields.map(([x, y]) => at((x + 0.5) / size, (y + 0.5) / size)),
    reachM: fieldM / 2 + SLACK_M,
  };
}

/**
 * Sucht zwischen zwei Ecken die Stelle, an der der Rand liegt, als Anteil am Weg. Meistens
 * ändert sich der Abstand gleichmäßig, dann stimmt schon der erste Versuch. Verlaufen
 * mehrere Ränder dicht nebeneinander, wird der Weg so lange halbiert, bis es passt.
 */
function findZero(
  heightAt: (share: number) => number,
  start: number,
  end: number,
  toleranceM: number,
): number {
  let share = start / (start - end);
  let [from, to] = [0, 1];
  for (let i = 0; i < 10; i++) {
    const height = heightAt(share);
    if (Math.abs(height) <= toleranceM) break;
    if (height >= 0 === start >= 0) from = share;
    else to = share;
    share = (from + to) / 2;
  }
  return share;
}

/** Punkte im Ausschnitt, beide Koordinaten von 0 bis 1 */
type Path = [x: number, y: number][];

function placeIn([west, south, east, north]: Bbox) {
  return (x: number, y: number): LonLat => [
    west + (east - west) * x,
    south + (north - south) * y,
  ];
}

/** Ecken des Ausschnitts gegen den Uhrzeigersinn. Ihre Nummer ist ihre Stelle am Rand. */
const CORNERS: Path = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Felder, durch die der Rand läuft. `fieldM` ist ihre Diagonale. */
function findBorder(
  marginAt: (x: number, y: number) => number,
  [west, south, east, north]: Bbox,
  finestM: number,
) {
  const degree = (EARTH_RADIUS_M * Math.PI) / 180;
  // Dort, wo der Ausschnitt am breitesten ist.
  const lat = south > 0 ? south : north < 0 ? north : 0;
  const width = (east - west) * degree * Math.cos((lat * Math.PI) / 180);
  // Ein Prozent Zuschlag, weil hier flach gerechnet wird.
  const windowM = 1.01 * Math.hypot(width, (north - south) * degree);

  let size = 1;
  let fields: [x: number, y: number][] = [[0, 0]];
  while (windowM / size > finestM && fields.length < MAX_FIELDS) {
    size *= 2;
    const finer: typeof fields = [];
    for (const [x, y] of fields) {
      for (const [dx, dy] of CORNERS) {
        const [fx, fy] = [2 * x + dx, 2 * y + dy];
        // Verläuft der Rand durch das Feld, ist er höchstens eine halbe Diagonale entfernt.
        const value = marginAt((fx + 0.5) / size, (fy + 0.5) / size);
        if (Math.abs(value) <= windowM / size / 2 + SLACK_M) finer.push([fx, fy]);
      }
    }
    fields = finer;
    if (fields.length === 0) break;
  }
  return { fields, size, fieldM: windowM / size };
}

/** Hängt die Stücke aneinander. Offen bleibt, was am Rand des Ausschnitts endet. */
function trace(
  next: Map<number, number>,
  targets: Set<number>,
  crossings: Map<number, [number, number]>,
): { closed: Path[]; open: Path[] } {
  const follow = (start: number): Path => {
    const path: Path = [];
    let key: number | undefined = start;
    while (key !== undefined && (path.length === 0 || key !== start)) {
      path.push(crossings.get(key)!);
      const to: number | undefined = next.get(key);
      next.delete(key);
      key = to;
    }
    return path;
  };
  const open = [...next.keys()].filter((key) => !targets.has(key)).map(follow);
  const closed: Path[] = [];
  for (const key of next.keys()) closed.push(follow(key));
  return { closed, open };
}

/** Schließt offene Stücke gegen den Uhrzeigersinn am Rand des Ausschnitts entlang. */
function closeAlongEdge(open: Path[]): Path[] {
  const rest = new Set(open);
  const rings: Path[] = [];
  for (const first of open) {
    if (!rest.has(first)) continue;
    const ring: Path = [];
    for (let path = first; rest.delete(path); ) {
      ring.push(...path);
      const end = placeOnEdge(path[path.length - 1]);
      const ahead = (place: number) => (((place - end) % 4) + 4) % 4;
      path = open.reduce((a, b) =>
        ahead(placeOnEdge(b[0])) < ahead(placeOnEdge(a[0])) ? b : a,
      );
      const way = ahead(placeOnEdge(path[0]));
      ring.push(
        ...CORNERS.map((corner, i) => ({ corner, ahead: ahead(i) }))
          .filter((c) => c.ahead < way)
          .sort((a, b) => a.ahead - b.ahead)
          .map((c) => c.corner),
      );
    }
    rings.push(ring);
  }
  return rings;
}

/** Stelle am Rand des Ausschnitts, von 0 unten links gegen den Uhrzeigersinn bis 4 */
function placeOnEdge([x, y]: [number, number]): number {
  if (y <= 0) return x;
  if (x >= 1) return 1 + y;
  if (y >= 1) return 3 - x;
  return 4 - y;
}

/** Ringe gegen den Uhrzeigersinn sind Flächen, die anderen Löcher darin. */
function polygonsOf(rings: Ring[]): MultiPolygonCoords {
  const outer = rings.filter((r) => turn(r) > 0).sort((a, b) => turn(a) - turn(b));
  const polygons = outer.map((ring): PolygonCoords => [ring]);
  for (const hole of rings.filter((r) => turn(r) < 0)) {
    // Die kleinste Fläche, in der es liegt
    polygons.find(([ring]) => pointInPolygon(hole[0], [ring]))?.push(hole);
  }
  return polygons;
}

/** Doppelte Fläche in Grad, gegen den Uhrzeigersinn positiv */
function turn(ring: Ring): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  }
  return sum;
}
