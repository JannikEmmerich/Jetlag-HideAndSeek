import { toVec, vecDistance, vecDistanceToSegment, type LonLat, type Vec3 } from '../geo.ts';

/** So viele Strecken einer Linie bleiben zusammen. */
const PIECE = 8;

interface Node<T> {
  centre: Vec3;
  /** Nichts darunter liegt weiter von der Mitte weg. */
  radiusM: number;
  /** Zwei Hälften … */
  halves: [Node<T>, Node<T>] | null;
  /** … oder das Ende: ein Punkt oder ein kurzes Stück einer Linie von `value` */
  value: T | null;
  points: Vec3[];
}

export interface Found<T> {
  value: T;
  distanceM: number;
}

/**
 * Findet unter vielen Orten, Flüssen oder Grenzen, was einem Punkt am nächsten ist. In
 * Baden-Württemberg sind das bis zu 30.000 Strecken. Sie sind nach Lage sortiert, so
 * genügt es, sich wenige davon anzusehen.
 */
export class Nearest<T> {
  readonly values: T[];
  private root: Node<T> | null;
  private last: Node<T> | null = null;

  /** `linesOf` liefert den Verlauf. Ein einzelner Punkt ist eine Linie mit nur einer Ecke. */
  constructor(values: T[], linesOf: (value: T) => LonLat[][]) {
    this.values = values;
    const ends: Node<T>[] = [];
    for (const value of values) {
      for (const line of linesOf(value)) {
        const points = line.map(toVec);
        for (let i = 0; i === 0 || i < points.length - 1; i += PIECE) {
          ends.push(piece(value, points.slice(i, i + PIECE + 1)));
        }
      }
    }
    this.root = ends.length > 0 ? group(ends) : null;
  }

  /** Dasselbe ohne einige davon. Was vom Baum bleibt, wird nicht noch einmal gebaut. */
  without(gone: Set<T>): Nearest<T> {
    const rest = new Nearest(this.values.filter((value) => !gone.has(value)), () => []);
    rest.root = this.root && prune(this.root, gone);
    return rest;
  }

  find(p: Vec3): Found<T> | null {
    if (!this.root) return null;
    const best: Best<T> = { end: this.root, distanceM: Infinity };
    search(this.root, p, best);
    const { value } = best.end;
    return value === null ? null : { value, distanceM: best.distanceM };
  }

  /** Alles, das Nächste zuerst */
  ranked(p: Vec3): Found<T>[] {
    const found = new Map(this.values.map((value) => [value, { value, distanceM: Infinity }]));
    const visit = (node: Node<T>) => {
      node.halves?.forEach(visit);
      const mine = node.value === null ? undefined : found.get(node.value);
      if (mine) mine.distanceM = Math.min(mine.distanceM, distanceTo(node, p));
    };
    if (this.root) visit(this.root);
    return [...found.values()].sort((a, b) => a.distanceM - b.distanceM);
  }

  /** `Infinity`, wenn es gar nichts gibt */
  distance(p: Vec3): number {
    if (!this.root) return Infinity;
    const best: Best<T> = { end: this.root, distanceM: Infinity };
    // Beim Zeichnen liegen die Punkte dicht beieinander. Das Stück von eben ist dann meist
    // wieder das nächste oder nah genug, dass sich fast alle anderen erübrigen.
    if (this.last) search(this.last, p, best);
    search(this.root, p, best);
    this.last = best.end;
    return best.distanceM;
  }
}

interface Best<T> {
  /** Das nächste Stück bisher */
  end: Node<T>;
  distanceM: number;
}

function search<T>(node: Node<T>, p: Vec3, best: Best<T>): void {
  if (!node.halves) {
    const distanceM = distanceTo(node, p);
    if (distanceM < best.distanceM) {
      best.distanceM = distanceM;
      best.end = node;
    }
    return;
  }
  const [a, b] = node.halves;
  const toA = vecDistance(p, a.centre) - a.radiusM;
  const toB = vecDistance(p, b.centre) - b.radiusM;
  // Zuerst die Hälfte, in der wohl etwas Näheres liegt. Oft erübrigt sich die andere dann.
  if (toA <= toB) {
    if (toA < best.distanceM) search(a, p, best);
    if (toB < best.distanceM) search(b, p, best);
  } else {
    if (toB < best.distanceM) search(b, p, best);
    if (toA < best.distanceM) search(a, p, best);
  }
}

/** Bis zu einem Punkt oder einem Stück einer Linie */
function distanceTo({ points }: { points: Vec3[] }, p: Vec3): number {
  let distanceM = points.length === 1 ? vecDistance(p, points[0]) : Infinity;
  for (let i = 1; i < points.length; i++) {
    distanceM = Math.min(distanceM, vecDistanceToSegment(p, points[i - 1], points[i]));
  }
  return distanceM;
}

function piece<T>(value: T, points: Vec3[]): Node<T> {
  const centre = middleOf(points);
  const radiusM = Math.max(...points.map((p) => vecDistance(centre, p)));
  return { centre, radiusM, halves: null, value, points };
}

/** Teilt die Stücke dort in zwei Hälften, wo sie am weitesten auseinanderliegen. */
function group<T>(nodes: Node<T>[]): Node<T> {
  if (nodes.length === 1) return nodes[0];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { centre } of nodes) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], centre[k]);
      high[k] = Math.max(high[k], centre[k]);
    }
  }
  const extent = high.map((h, k) => h - low[k]);
  const axis = extent.indexOf(Math.max(...extent));
  nodes.sort((a, b) => a.centre[axis] - b.centre[axis]);
  const half = nodes.length >> 1;
  const halves: [Node<T>, Node<T>] = [group(nodes.slice(0, half)), group(nodes.slice(half))];
  const centre = middleOf(halves.map((h) => h.centre));
  const radiusM = Math.max(...halves.map((h) => vecDistance(centre, h.centre) + h.radiusM));
  return { centre, radiusM, halves, value: null, points: [] };
}

/** Lässt die Stücke von `gone` weg. Wo keins dabei ist, bleibt der Baum, wie er war. */
function prune<T>(node: Node<T>, gone: Set<T>): Node<T> | null {
  if (!node.halves) return node.value !== null && gone.has(node.value) ? null : node;
  const [a, b] = node.halves;
  const restA = prune(a, gone);
  const restB = prune(b, gone);
  if (restA === a && restB === b) return node;
  return restA && restB ? { ...node, halves: [restA, restB] } : (restA ?? restB);
}

function middleOf(points: Vec3[]): Vec3 {
  const sum = points.reduce<Vec3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  const len = Math.hypot(...sum);
  return [sum[0] / len, sum[1] / len, sum[2] / len];
}
