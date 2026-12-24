import { EARTH_RADIUS_M, dot, tangentPlane, vecDistance, type Vec3 } from '../geo.ts';
import type { Nearest } from './nearest.ts';

/**
 * Eine erlaubte Fläche. Beschrieben ist sie nicht durch ein Polygon, sondern durch den
 * Abstand zu ihrem Rand. Daraus folgt alles andere: ob die Antwort an einem Punkt stimmt,
 * wie knapp es dort ist, ob eine Zone die Fläche berührt und wie sie auf der Karte
 * aussieht. Vorschlag, Eingrenzung und Karte können sich deshalb nicht widersprechen.
 */
export interface Area {
  /**
   * Meter bis zum Rand: innen positiv, außen negativ. Wer einen Meter weit geht, ändert den
   * Wert um höchstens einen Meter. Draußen ist der Rand also mindestens so weit weg.
   */
  margin: Margin;
  /**
   * Fehlt, wenn `margin` draußen genau den Weg bis zur Fläche angibt. Sonst liefert es für
   * die Umgebung eines Punkts eine Fassung mit denselben Vorzeichen, die schnell geht.
   */
  near?: (centre: Vec3, radiusM: number) => Margin;
}

export type Margin = (p: Vec3) => number;

/** Spielraum für Rundungen. Im Zweifel bleibt eine Haltestelle möglich. */
const TOLERANCE_M = 1;

/** Berührt der Kreis um `centre` die Fläche? */
export function zoneTouches(area: Area, centre: Vec3, radiusM: number): boolean {
  const margin = area.margin(centre);
  if (margin >= 0) return true;
  if (margin < -radiusM - TOLERANCE_M) return false;
  return !area.near || reaches(area.near(centre, radiusM), centre, radiusM);
}

/**
 * Sucht im Kreis nach einem Punkt, an dem `margin` nicht negativ ist. Dazu wird das Quadrat
 * um den Kreis immer weiter geviertelt. Weil sich `margin` pro Meter um höchstens einen
 * Meter ändert, scheiden große Stücke sofort aus.
 */
function reaches(margin: Margin, centre: Vec3, radiusM: number): boolean {
  const point = tangentPlane(centre);
  const edge = EARTH_RADIUS_M * Math.tan(radiusM / EARTH_RADIUS_M);
  /** Vielversprechende Quadrate, das beste zuletzt */
  const open: { x: number; y: number; half: number; margin: number }[] = [
    { x: 0, y: 0, half: edge, margin: margin(centre) },
  ];
  for (let square = open.pop(); square; square = open.pop()) {
    const half = square.half / 2;
    const reach = half * Math.SQRT2;
    const parts: typeof open = [];
    for (const [dx, dy] of QUARTERS) {
      const x = square.x + dx * half;
      const y = square.y + dy * half;
      const off = Math.sqrt(x * x + y * y);
      if (off - reach > edge) continue;
      // Ragt das Quadrat über den Kreis hinaus, zählt dessen nächster Punkt.
      const pull = off > edge ? edge / off : 1;
      const value = margin(point(x * pull, y * pull));
      if (value >= 0) return true;
      if (value + reach < 0) continue;
      if (reach <= TOLERANCE_M) return true;
      parts.push({ x, y, half, margin: value });
    }
    open.push(...parts.sort((a, b) => a.margin - b.margin));
  }
  return false;
}

const QUARTERS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

/** Höchstens `radiusM` von `centre` entfernt */
export function within(centre: Vec3, radiusM: number): Area {
  return { margin: (p) => radiusM - vecDistance(p, centre) };
}

/** Weiter als `radiusM` von `centre` entfernt */
export function beyond(centre: Vec3, radiusM: number): Area {
  return { margin: (p) => vecDistance(p, centre) - radiusM };
}

/** Näher an `to` als an `from` */
export function closerTo(to: Vec3, from: Vec3): Area {
  const side = bisector(to, from);
  return { margin: (p) => toMeters(dot(p, side)) };
}

/** Von allen Orten ist `own` der nächste, wahlweise nur bis zu einem Umkreis um einen Punkt. */
export function cellOf(own: Vec3, others: Vec3[], limit?: Area): Area {
  const sides = bisectors(own, others);
  const bounded = (margin: Margin): Margin =>
    limit ? (p) => Math.min(margin(p), limit.margin(p)) : margin;
  return {
    margin: bounded((p) => toMeters(lowest(sides, p))),
    near: (centre, radiusM) => {
      // Mittelsenkrechten, die weiter weg sind, ändern am Vorzeichen nichts mehr.
      const reach = Math.sin((radiusM + TOLERANCE_M) / EARTH_RADIUS_M);
      const close = sides.filter((side) => dot(centre, side) <= reach);
      return bounded((p) => toMeters(lowest(close, p)));
    },
  };
}

/** Ein anderer Ort als `own` ist der nächste. */
export function outsideCellOf(own: Vec3, others: Vec3[]): Area {
  const sides = bisectors(own, others);
  return { margin: (p) => -toMeters(lowest(sides, p)) };
}

/** Höchstens `distanceM` vom nächsten Ziel entfernt */
export function closeTo(targets: Nearest<unknown>, distanceM: number): Area {
  return { margin: (p) => distanceM - targets.distance(p) };
}

/** Von jedem Ziel mindestens `distanceM` entfernt */
export function farFrom(targets: Nearest<unknown>, distanceM: number): Area {
  const margin: Margin = (p) => targets.distance(p) - distanceM;
  return { margin, near: () => margin };
}

/**
 * Was alle Flächen gemeinsam haben. Das darf nur zählen, solange das versteckte Team an einem
 * Ort bleibt, also in der Endphase.
 */
export function intersection(areas: Area[]): Area {
  // Auch der kleinste Abstand ändert sich pro Meter Weg um höchstens einen Meter. Bis zu einer
  // gemeinsamen Stelle kann es aber weiter sein.
  const smallest = (margins: Margin[]): Margin => (p) => {
    let least = Infinity;
    for (const margin of margins) least = Math.min(least, margin(p));
    return least;
  };
  return {
    margin: smallest(areas.map((area) => area.margin)),
    near: (centre, radiusM) =>
      smallest(areas.map(({ margin, near }) => near?.(centre, radiusM) ?? margin)),
  };
}

/** Senkrecht auf der Ebene, die beide Punkte trennt, und auf der Seite von `to` */
function bisector(to: Vec3, from: Vec3): Vec3 {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const z = to[2] - from[2];
  const len = Math.sqrt(x * x + y * y + z * z);
  return [x / len, y / len, z / len];
}

function bisectors(own: Vec3, others: Vec3[]): Vec3[] {
  // Zwei Orte an derselben Stelle sind immer gleich weit weg.
  return others.filter((o) => vecDistance(o, own) > 0).map((other) => bisector(own, other));
}

/** Ohne einen einzigen anderen Ort gehört alles zur Zelle. */
function lowest(sides: Vec3[], p: Vec3): number {
  let least = 1;
  for (const side of sides) least = Math.min(least, dot(p, side));
  return least;
}

/** Abstand zu einer Ebene durch den Erdmittelpunkt */
function toMeters(sine: number): number {
  return EARTH_RADIUS_M * Math.asin(Math.max(-1, Math.min(1, sine)));
}
