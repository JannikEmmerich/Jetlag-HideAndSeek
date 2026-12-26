import { toVec, vecDistance, vecDistanceToSegment, type LonLat, type Vec3 } from '../geo.ts';

/** So viele Strecken einer Linie bleiben zusammen. */
const PIECE = 8;

export interface Found<T> {
  value: T;
  distanceM: number;
}

/**
 * Findet unter vielen Orten, Flüssen oder Grenzen, was einem Punkt am nächsten ist. Die Grenzen
 * aller Gemeinden in Deutschland haben über eine Million Strecken. Sie sind nach Lage sortiert,
 * so genügt es, sich wenige davon anzusehen.
 */
export class Nearest<T> {
  readonly values: T[];
  /** Auch die weggelassenen, denn auf sie zeigen die Stücke im Baum. */
  private owners: T[];
  private tree: Tree;
  /** Das nächste Stück beim letzten Aufruf von `distance` */
  private last: number | null = null;

  /** `linesOf` liefert den Verlauf. Ein einzelner Punkt ist eine Linie mit nur einer Ecke. */
  constructor(values: T[], linesOf: (value: T) => LonLat[][]) {
    this.values = values;
    this.owners = values;
    const corners: number[] = [];
    const pieces: Piece[] = [];
    values.forEach((value, owner) => {
      for (const line of linesOf(value)) {
        const points = line.map(toVec);
        const before = corners.length / 3;
        for (const p of points) corners.push(...p);
        for (let i = 0; i === 0 || i < points.length - 1; i += PIECE) {
          const part = points.slice(i, i + PIECE + 1);
          const first = before + i;
          pieces.push({ ...circleAround(part), first, last: first + part.length - 1, owner });
        }
      }
    });
    this.tree = treeOf(corners, pieces);
  }

  /** Dasselbe ohne einige davon. Der Baum wird dafür nicht noch einmal gebaut. */
  without(gone: Set<T>): Nearest<T> {
    const rest = new Nearest(this.values.filter((value) => !gone.has(value)), () => []);
    rest.owners = this.owners;
    rest.tree = prune(this.tree, (owner) => gone.has(this.owners[owner]));
    return rest;
  }

  find(p: Vec3): Found<T> | null {
    const { piece, distanceM } = search(this.tree, p, null);
    return piece === null ? null : { value: this.ownerOf(piece), distanceM };
  }

  /** Alles, das Nächste zuerst */
  ranked(p: Vec3): Found<T>[] {
    const found = new Map(this.values.map((value) => [value, { value, distanceM: Infinity }]));
    for (let piece = 0; piece < this.tree.size; piece++) {
      const mine = found.get(this.ownerOf(piece));
      if (mine) mine.distanceM = Math.min(mine.distanceM, distanceTo(this.tree, piece, p));
    }
    return [...found.values()].sort((a, b) => a.distanceM - b.distanceM);
  }

  /** `Infinity`, wenn es gar nichts gibt */
  distance(p: Vec3): number {
    // Beim Zeichnen liegen die Punkte dicht beieinander. Das Stück von eben ist dann meist
    // wieder das nächste oder nah genug, dass sich fast alle anderen erübrigen.
    const { piece, distanceM } = search(this.tree, p, this.last);
    this.last = piece;
    return distanceM;
  }

  private ownerOf(piece: number): T {
    return this.owners[this.tree.pieces[3 * piece + 2]];
  }
}

interface Circle {
  centre: Vec3;
  /** Nichts darin liegt weiter von der Mitte weg. */
  radiusM: number;
}

/** Ein Punkt oder ein kurzes Stück einer Linie */
interface Piece extends Circle {
  /** Erste und letzte Ecke */
  first: number;
  last: number;
  owner: number;
}

/**
 * Alle Stücke, nach Lage sortiert, und darüber ein Baum aus Kreisen. Ein Kreis um n Stücke hat
 * zwei Hälften: Die erste mit n/2 Stücken folgt direkt auf ihn, danach kommt die zweite.
 *
 * Alles liegt in flachen Feldern. Als einzelne Objekte bräuchten die Grenzen in Deutschland auf
 * jedem Handy viermal so viel Speicher.
 */
interface Tree {
  /** Anzahl der Stücke */
  size: number;
  /** Je Ecke drei Zahlen */
  corners: Float64Array;
  /** Je Stück erste Ecke, letzte Ecke und wem es gehört */
  pieces: Uint32Array;
  /** Je Kreis die Mitte und der Radius. Der ist -Infinity, wenn nichts mehr darin liegt. */
  circles: Float64Array;
}

function treeOf(corners: number[], pieces: Piece[]): Tree {
  const size = pieces.length;
  const tree: Tree = {
    size,
    corners: new Float64Array(corners),
    pieces: new Uint32Array(3 * size),
    circles: new Float64Array(8 * size),
  };
  if (size > 0) plant(tree, pieces, 0, 0);
  return tree;
}

/** Teilt die Stücke dort in zwei Hälften, wo sie am weitesten auseinanderliegen. */
function plant(tree: Tree, some: Piece[], circle: number, piece: number): Circle {
  let result: Circle = some[0];
  if (some.length === 1) {
    const { first, last, owner } = some[0];
    tree.pieces.set([first, last, owner], 3 * piece);
  } else {
    const axis = widestAxis(some);
    some.sort((a, b) => a.centre[axis] - b.centre[axis]);
    const half = some.length >> 1;
    const a = plant(tree, some.slice(0, half), circle + 1, piece);
    const b = plant(tree, some.slice(half), circle + 2 * half, piece + half);
    const centre = middleOf([a.centre, b.centre]);
    const radiusM = Math.max(...[a, b].map((c) => vecDistance(centre, c.centre) + c.radiusM));
    result = { centre, radiusM };
  }
  tree.circles.set([...result.centre, result.radiusM], 4 * circle);
  return result;
}

function widestAxis(circles: Circle[]): number {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { centre } of circles) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], centre[k]);
      high[k] = Math.max(high[k], centre[k]);
    }
  }
  const extent = high.map((h, k) => h - low[k]);
  return extent.indexOf(Math.max(...extent));
}

function circleAround(points: Vec3[]): Circle {
  const centre = middleOf(points);
  return { centre, radiusM: Math.max(...points.map((p) => vecDistance(centre, p))) };
}

function middleOf(points: Vec3[]): Vec3 {
  const sum = points.reduce<Vec3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  const len = Math.hypot(...sum);
  return [sum[0] / len, sum[1] / len, sum[2] / len];
}

/** Leert alle Kreise, in denen nur Weggelassenes liegt. */
function prune(tree: Tree, isGone: (owner: number) => boolean): Tree {
  const circles = tree.circles.slice();
  const clear = (circle: number, piece: number, count: number): boolean => {
    let isEmpty: boolean;
    if (count === 1) isEmpty = isGone(tree.pieces[3 * piece + 2]);
    else {
      const half = count >> 1;
      const a = clear(circle + 1, piece, half);
      const b = clear(circle + 2 * half, piece + half, count - half);
      isEmpty = a && b;
    }
    if (isEmpty) circles[4 * circle + 3] = -Infinity;
    return isEmpty;
  };
  if (tree.size > 0) clear(0, 0, tree.size);
  return { ...tree, circles };
}

interface Best {
  /** Das nächste Stück bisher */
  piece: number | null;
  distanceM: number;
}

/** Sucht das nächste Stück. Mit einem nahen als `guess` geht es schneller. */
function search(tree: Tree, p: Vec3, guess: number | null): Best {
  const distanceM = guess === null ? Infinity : distanceTo(tree, guess, p);
  const best: Best = { piece: guess, distanceM };
  if (tree.size > 0 && gapTo(tree, 0, p) < distanceM) searchIn(tree, 0, 0, tree.size, p, best);
  return best;
}

function searchIn(tree: Tree, circle: number, piece: number, count: number, p: Vec3, best: Best) {
  if (count === 1) {
    const distanceM = distanceTo(tree, piece, p);
    if (distanceM < best.distanceM) {
      best.distanceM = distanceM;
      best.piece = piece;
    }
    return;
  }
  const half = count >> 1;
  const a = circle + 1;
  const b = circle + 2 * half;
  const toA = gapTo(tree, a, p);
  const toB = gapTo(tree, b, p);
  // Zuerst die Hälfte, in der wohl etwas Näheres liegt. Oft erübrigt sich die andere dann.
  if (toA <= toB) {
    if (toA < best.distanceM) searchIn(tree, a, piece, half, p, best);
    if (toB < best.distanceM) searchIn(tree, b, piece + half, count - half, p, best);
  } else {
    if (toB < best.distanceM) searchIn(tree, b, piece + half, count - half, p, best);
    if (toA < best.distanceM) searchIn(tree, a, piece, half, p, best);
  }
}

/** Näher als das liegt in dem Kreis nichts. */
function gapTo({ circles }: Tree, circle: number, p: Vec3): number {
  return vecDistance(p, read(circles, 4 * circle, start)) - circles[4 * circle + 3];
}

/** Bis zu einem Punkt oder einem Stück einer Linie */
function distanceTo({ corners, pieces }: Tree, piece: number, p: Vec3): number {
  const first = pieces[3 * piece];
  const last = pieces[3 * piece + 1];
  if (first === last) return vecDistance(p, read(corners, 3 * first, start));
  let distanceM = Infinity;
  for (let i = first; i < last; i++) {
    read(corners, 3 * i, start);
    read(corners, 3 * i + 3, end);
    distanceM = Math.min(distanceM, vecDistanceToSegment(p, start, end));
  }
  return distanceM;
}

// Werden zum Rechnen immer wieder benutzt. Millionen neuer Listen wären langsamer.
const start: Vec3 = [0, 0, 0];
const end: Vec3 = [0, 0, 0];

function read(from: Float64Array, at: number, into: Vec3): Vec3 {
  into[0] = from[at];
  into[1] = from[at + 1];
  into[2] = from[at + 2];
  return into;
}
