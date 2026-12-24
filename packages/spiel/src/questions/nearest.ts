import { toVec, vecDistance, vecDistanceToSegment, type LonLat, type Vec3 } from '../geo.ts';

/** So viele Strecken einer Linie bleiben zusammen. */
const PIECE = 8;

interface Node {
  centre: Vec3;
  /** Nichts darunter liegt weiter von der Mitte weg. */
  radiusM: number;
  /** Zwei Hälften … */
  halves: [Node, Node] | null;
  /** … oder das Ende: ein Punkt oder ein kurzes Stück einer Linie */
  item: number;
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
  private readonly root: Node | null;
  private last: Node | null = null;

  /** `linesOf` liefert den Verlauf. Ein einzelner Punkt ist eine Linie mit nur einer Ecke. */
  constructor(values: T[], linesOf: (value: T) => LonLat[][]) {
    this.values = values;
    const ends: Node[] = [];
    values.forEach((value, item) => {
      for (const line of linesOf(value)) {
        const points = line.map(toVec);
        for (let i = 0; i === 0 || i < points.length - 1; i += PIECE) {
          ends.push(piece(item, points.slice(i, i + PIECE + 1)));
        }
      }
    });
    this.root = ends.length > 0 ? group(ends) : null;
  }

  find(p: Vec3): Found<T> | null {
    if (!this.root) return null;
    const best: Best = { end: this.root, distanceM: Infinity };
    search(this.root, p, best);
    return { value: this.values[best.end.item], distanceM: best.distanceM };
  }

  /** `Infinity`, wenn es gar nichts gibt */
  distance(p: Vec3): number {
    if (!this.root) return Infinity;
    const best: Best = { end: this.root, distanceM: Infinity };
    // Beim Zeichnen liegen die Punkte dicht beieinander. Das Stück von eben ist dann meist
    // wieder das nächste oder nah genug, dass sich fast alle anderen erübrigen.
    if (this.last) search(this.last, p, best);
    search(this.root, p, best);
    this.last = best.end;
    return best.distanceM;
  }
}

interface Best {
  /** Das nächste Stück bisher */
  end: Node;
  distanceM: number;
}

function search(node: Node, p: Vec3, best: Best): void {
  if (!node.halves) {
    const { points } = node;
    let distanceM = points.length === 1 ? vecDistance(p, points[0]) : Infinity;
    for (let i = 1; i < points.length; i++) {
      distanceM = Math.min(distanceM, vecDistanceToSegment(p, points[i - 1], points[i]));
    }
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

function piece(item: number, points: Vec3[]): Node {
  const centre = middleOf(points);
  const radiusM = Math.max(...points.map((p) => vecDistance(centre, p)));
  return { centre, radiusM, halves: null, item, points };
}

/** Teilt die Stücke dort in zwei Hälften, wo sie am weitesten auseinanderliegen. */
function group(nodes: Node[]): Node {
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
  const halves: [Node, Node] = [group(nodes.slice(0, half)), group(nodes.slice(half))];
  const centre = middleOf(halves.map((h) => h.centre));
  const radiusM = Math.max(...halves.map((h) => vecDistance(centre, h.centre) + h.radiusM));
  return { centre, radiusM, halves, item: -1, points: [] };
}

function middleOf(points: Vec3[]): Vec3 {
  const sum = points.reduce<Vec3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  const len = Math.hypot(...sum);
  return [sum[0] / len, sum[1] / len, sum[2] / len];
}
