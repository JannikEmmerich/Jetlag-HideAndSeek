import {
  areaTester,
  bboxOfArea,
  EARTH_RADIUS_M,
  multiPolygonAreaM2,
  simplifyArea,
  type Bbox,
  type LonLat,
  type MultiPolygonCoords,
} from '@app/spiel';

const METERS_PER_DEGREE = (EARTH_RADIUS_M * Math.PI) / 180;

/** Das Spielgebiet, vorbereitet für viele Abfragen. */
export class AreaIndex {
  readonly outline: MultiPolygonCoords;
  readonly bbox: Bbox;
  readonly areaKm2: number;
  /** Genauigkeit, mit der Grenzen und Verläufe fürs Handy vereinfacht werden */
  readonly toleranceM: number;
  readonly contains: (p: LonLat) => boolean;
  /** Umriss fürs Handy: Baden-Württemberg hat im Original 30.470 Punkte. */
  readonly simplified: MultiPolygonCoords;
  /** Strecken des vereinfachten Umrisses als [lon1, lat1, lon2, lat2, …] */
  private readonly edges: Float64Array;

  constructor(outline: MultiPolygonCoords) {
    this.outline = outline;
    this.bbox = bboxOfArea(outline);
    this.areaKm2 = multiPolygonAreaM2(outline) / 1e6;
    this.toleranceM = Math.min(40, Math.max(4, Math.sqrt(this.areaKm2) / 8));
    this.contains = areaTester(outline);
    const simplified = simplifyArea(outline, this.toleranceM * 4);
    this.simplified = simplified.length > 0 ? simplified : outline;
    const edges: number[] = [];
    for (const polygon of this.simplified) {
      for (const ring of polygon) {
        for (let i = 1; i < ring.length; i++) edges.push(...ring[i - 1], ...ring[i]);
      }
    }
    this.edges = Float64Array.from(edges);
  }

  /** Abstand zum Rand in Metern, auf etwa 1 % genau. Das reicht für Puffer in Kilometern. */
  distanceToBorder([lon, lat]: LonLat): number {
    const kx = Math.cos((lat * Math.PI) / 180) * METERS_PER_DEGREE;
    const ky = METERS_PER_DEGREE;
    const { edges } = this;
    let best = Infinity;
    for (let i = 0; i < edges.length; i += 4) {
      const ax = (edges[i] - lon) * kx;
      const ay = (edges[i + 1] - lat) * ky;
      const dx = (edges[i + 2] - lon) * kx - ax;
      const dy = (edges[i + 3] - lat) * ky - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const x = ax + t * dx;
      const y = ay + t * dy;
      const d2 = x * x + y * y;
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best);
  }

  /** 0 im Gebiet, sonst der Abstand zum Rand */
  distanceTo(p: LonLat): number {
    return this.contains(p) ? 0 : this.distanceToBorder(p);
  }

  /**
   * Gitterpunkte im Gebiet, ungefähr `count` Stück. Der Abstand zwischen zwei
   * Punkten ist höchstens `spacingM`.
   */
  grid(count: number): { points: LonLat[]; spacingM: number } {
    const spacingM = Math.sqrt((this.areaKm2 * 1e6) / count);
    const [west, south, east, north] = this.bbox;
    const dLat = spacingM / METERS_PER_DEGREE;
    const points: LonLat[] = [];
    for (let lat = south + dLat / 2; lat < north; lat += dLat) {
      const dLon = dLat / Math.cos((lat * Math.PI) / 180);
      for (let lon = west + dLon / 2; lon < east; lon += dLon) {
        if (this.contains([lon, lat])) points.push([lon, lat]);
      }
    }
    return { points, spacingM };
  }

  /** Punkte auf dem Rand mit höchstens `spacingM` Abstand */
  borderPoints(spacingM: number): LonLat[] {
    const points: LonLat[] = [];
    for (const polygon of this.outline) {
      for (const ring of polygon) points.push(...densify(ring, spacingM));
    }
    return points;
  }
}

/** Fügt Zwischenpunkte ein, bis kein Abstand mehr größer als `spacingM` ist. */
export function densify(line: LonLat[], spacingM: number): LonLat[] {
  const result: LonLat[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [lon1, lat1] = line[i - 1];
    const [lon2, lat2] = line[i];
    const dx = (lon2 - lon1) * Math.cos((lat1 * Math.PI) / 180) * METERS_PER_DEGREE;
    const dy = (lat2 - lat1) * METERS_PER_DEGREE;
    const steps = Math.ceil(Math.hypot(dx, dy) / spacingM);
    for (let k = 1; k < steps; k++) {
      result.push([lon1 + ((lon2 - lon1) * k) / steps, lat1 + ((lat2 - lat1) * k) / steps]);
    }
    result.push(line[i]);
  }
  return result;
}
