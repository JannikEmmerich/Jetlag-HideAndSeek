/**
 * Geometrie auf der Erdkugel.
 *
 * Koordinaten sind immer [Länge, Breite] in Grad, Entfernungen in Metern.
 * Gerechnet wird mit Einheitsvektoren, weil flache Projektionen über ganz
 * Baden-Württemberg bis zu 1,9 km danebenliegen.
 */

export type LonLat = [lon: number, lat: number];
export type Vec3 = [x: number, y: number, z: number];
/** [West, Süd, Ost, Nord] */
export type Bbox = [west: number, south: number, east: number, north: number];
export type Ring = LonLat[];
export type PolygonCoords = Ring[];
export type MultiPolygonCoords = PolygonCoords[];

export const EARTH_RADIUS_M = 6371008.8;
const RAD = Math.PI / 180;
const METERS_PER_DEGREE = EARTH_RADIUS_M * RAD;

export function toVec([lon, lat]: LonLat): Vec3 {
  const cosLat = Math.cos(lat * RAD);
  return [cosLat * Math.cos(lon * RAD), cosLat * Math.sin(lon * RAD), Math.sin(lat * RAD)];
}

export function toLonLat([x, y, z]: Vec3): LonLat {
  return [Math.atan2(y, x) / RAD, Math.atan2(z, Math.sqrt(x * x + y * y)) / RAD];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vecDistance(a: Vec3, b: Vec3): number {
  // Ausgeschrieben, weil die Eingrenzung das millionenfach rechnet.
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  return EARTH_RADIUS_M * Math.atan2(Math.sqrt(x * x + y * y + z * z), dot(a, b));
}

export function distance(a: LonLat, b: LonLat): number {
  return vecDistance(toVec(a), toVec(b));
}

/** Kürzester Abstand vom Punkt p zum Großkreisbogen zwischen a und b. */
export function vecDistanceToSegment(p: Vec3, a: Vec3, b: Vec3): number {
  // (a + b) × (b − a) ist 2 (a × b). Direkt gerechnet gingen bei Strecken unter
  // einem Meter so viele Stellen verloren, dass das Ergebnis um Zentimeter abweicht.
  const sx = a[0] + b[0];
  const sy = a[1] + b[1];
  const sz = a[2] + b[2];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const nx = sy * dz - sz * dy;
  const ny = sz * dx - sx * dz;
  const nz = sx * dy - sy * dx;
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
  // Der Lotfußpunkt liegt zwischen a und b, wenn p auf der richtigen Seite der beiden
  // Ebenen liegt, die senkrecht auf dem Bogen durch a und b stehen: (n × a) · p = n · (a × p).
  if (len > 0 && alongside(nx, ny, nz, a, p) >= 0 && alongside(nx, ny, nz, b, p) <= 0) {
    const sine = (p[0] * nx + p[1] * ny + p[2] * nz) / len;
    return EARTH_RADIUS_M * Math.abs(Math.asin(Math.max(-1, Math.min(1, sine))));
  }
  return Math.min(vecDistance(p, a), vecDistance(p, b));
}

/** n · (q × p) */
function alongside(nx: number, ny: number, nz: number, q: Vec3, p: Vec3): number {
  return (
    nx * (q[1] * p[2] - q[2] * p[1]) +
    ny * (q[2] * p[0] - q[0] * p[2]) +
    nz * (q[0] * p[1] - q[1] * p[0])
  );
}

/**
 * Eine Ebene, die die Kugel in `centre` berührt, mit x nach Osten und y nach Norden in
 * Metern. Auf der Kugel liegen zwei Punkte nie weiter auseinander als in der Ebene.
 */
export function tangentPlane(centre: Vec3): (x: number, y: number) => Vec3 {
  const scale = 1 / (Math.sqrt(centre[0] ** 2 + centre[1] ** 2) * EARTH_RADIUS_M);
  const east: Vec3 = [-centre[1] * scale, centre[0] * scale, 0];
  const north = cross(centre, east);
  return (x, y) => {
    const vx = centre[0] + x * east[0] + y * north[0];
    const vy = centre[1] + x * east[1] + y * north[1];
    const vz = centre[2] + y * north[2];
    const len = Math.sqrt(vx * vx + vy * vy + vz * vz);
    return [vx / len, vy / len, vz / len];
  };
}

export function emptyBbox(): Bbox {
  return [Infinity, Infinity, -Infinity, -Infinity];
}

export function extendBbox(bbox: Bbox, [lon, lat]: LonLat): void {
  if (lon < bbox[0]) bbox[0] = lon;
  if (lat < bbox[1]) bbox[1] = lat;
  if (lon > bbox[2]) bbox[2] = lon;
  if (lat > bbox[3]) bbox[3] = lat;
}

export function bboxOf(points: Iterable<LonLat>): Bbox {
  const bbox = emptyBbox();
  for (const p of points) extendBbox(bbox, p);
  return bbox;
}

export function bboxOfArea(area: MultiPolygonCoords): Bbox {
  const bbox = emptyBbox();
  for (const polygon of area) for (const p of polygon[0] ?? []) extendBbox(bbox, p);
  return bbox;
}

export function bboxCenter(bbox: Bbox): LonLat {
  return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
}

export function inBbox([lon, lat]: LonLat, bbox: Bbox): boolean {
  return lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

export function bboxesOverlap(a: Bbox, b: Bbox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** Rechteck um den Teil der Linien, der im Ausschnitt liegt. null: Keine läuft hindurch. */
export function bboxOfVisible(lines: LonLat[][], view: Bbox): Bbox | null {
  const bbox = emptyBbox();
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      for (const p of clip(line[i - 1], line[i], view)) extendBbox(bbox, p);
    }
  }
  return bbox[0] <= bbox[2] ? bbox : null;
}

/** Anfang und Ende des Stücks einer Strecke, das im Ausschnitt liegt */
function clip(a: LonLat, b: LonLat, view: Bbox): LonLat[] {
  let from = 0;
  let to = 1;
  for (const axis of [0, 1]) {
    const way = b[axis] - a[axis];
    const low = view[axis] - a[axis];
    const high = view[axis + 2] - a[axis];
    if (way === 0 && (low > 0 || high < 0)) return [];
    if (way === 0) continue;
    from = Math.max(from, Math.min(low / way, high / way));
    to = Math.min(to, Math.max(low / way, high / way));
  }
  if (from > to) return [];
  return [from, to].map((share) => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]);
}

/** Vergrößert das Rechteck so, dass alles im Umkreis von `meters` darin liegt. */
export function expandBbox(bbox: Bbox, meters: number): Bbox {
  const dLat = meters / METERS_PER_DEGREE;
  const south = Math.max(-90, bbox[1] - dLat);
  const north = Math.min(90, bbox[3] + dLat);
  const cosLat = Math.max(0.01, Math.cos(Math.max(Math.abs(south), Math.abs(north)) * RAD));
  const dLon = dLat / cosLat;
  return [Math.max(-180, bbox[0] - dLon), south, Math.min(180, bbox[2] + dLon), north];
}

function pointInRing([x, y]: LonLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: LonLat, polygon: PolygonCoords): boolean {
  if (polygon.length === 0 || !pointInRing(p, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i++) if (pointInRing(p, polygon[i])) return false;
  return true;
}

/**
 * Schneller Test für viele Punkte gegen dieselbe Fläche. Die Kanten werden nach
 * geografischer Breite in Streifen sortiert, geprüft wird nur der Streifen des Punkts.
 */
export function areaTester(area: MultiPolygonCoords): (p: LonLat) => boolean {
  const bbox = bboxOfArea(area);
  const [, south, , north] = bbox;
  const edges: number[] = [];
  for (const polygon of area) {
    for (const ring of polygon) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if (ring[i][1] !== ring[j][1]) edges.push(...ring[j], ...ring[i]);
      }
    }
  }
  const count = Math.max(1, Math.min(2048, Math.ceil(edges.length / 32)));
  const height = (north - south) / count || 1;
  const bandOf = (lat: number) =>
    Math.max(0, Math.min(count - 1, Math.floor((lat - south) / height)));
  const bands: number[][] = Array.from({ length: count }, () => []);
  for (let e = 0; e < edges.length; e += 4) {
    const low = bandOf(Math.min(edges[e + 1], edges[e + 3]));
    const high = bandOf(Math.max(edges[e + 1], edges[e + 3]));
    for (let k = low; k <= high; k++) bands[k].push(e);
  }
  return (p) => {
    if (!inBbox(p, bbox)) return false;
    const [x, y] = p;
    let inside = false;
    for (const e of bands[bandOf(y)]) {
      const y1 = edges[e + 1];
      const y2 = edges[e + 3];
      if (y1 > y !== y2 > y) {
        const x1 = edges[e];
        if (x < ((edges[e + 2] - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
      }
    }
    return inside;
  };
}

/** Fläche eines Rings auf der Kugel in Quadratmetern, ohne Vorzeichen. */
export function ringAreaM2(ring: Ring): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [lon1, lat1] = ring[j];
    const [lon2, lat2] = ring[i];
    sum += (lon2 - lon1) * RAD * (2 + Math.sin(lat1 * RAD) + Math.sin(lat2 * RAD));
  }
  return Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function polygonAreaM2(polygon: PolygonCoords): number {
  return polygon.reduce((sum, ring, i) => sum + (i === 0 ? 1 : -1) * ringAreaM2(ring), 0);
}

/** Ein Punkt für den Namen: der Schwerpunkt der größten Teilfläche */
export function middleOf(area: MultiPolygonCoords): LonLat {
  const largest = area.reduce((a, b) => (polygonAreaM2(b) > polygonAreaM2(a) ? b : a));
  const ring = largest[0];
  let sum = 0;
  let x = 0;
  let y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const w = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    sum += w;
    x += (ring[j][0] + ring[i][0]) * w;
    y += (ring[j][1] + ring[i][1]) * w;
  }
  return sum === 0 ? ring[0] : [x / (3 * sum), y / (3 * sum)];
}

export function multiPolygonAreaM2(area: MultiPolygonCoords): number {
  return area.reduce((sum, polygon) => sum + polygonAreaM2(polygon), 0);
}

/**
 * Vereinfacht einen Linienzug nach Douglas-Peucker. Anfang und Ende bleiben,
 * kein weggelassener Punkt liegt weiter als `toleranceM` von der neuen Linie.
 */
export function simplifyLine(line: LonLat[], toleranceM: number): LonLat[] {
  if (line.length <= 2 || toleranceM <= 0) return line.slice();
  const cosLat = Math.cos(line[0][1] * RAD);
  const x = line.map((p) => p[0] * cosLat * METERS_PER_DEGREE);
  const y = line.map((p) => p[1] * METERS_PER_DEGREE);
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  const tolerance2 = toleranceM * toleranceM;
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let worst = tolerance2;
    let index = -1;
    const dx = x[last] - x[first];
    const dy = y[last] - y[first];
    const len2 = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i++) {
      let t = len2 > 0 ? ((x[i] - x[first]) * dx + (y[i] - y[first]) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x[i] - x[first] - t * dx;
      const ey = y[i] - y[first] - t * dy;
      const d2 = ex * ex + ey * ey;
      if (d2 > worst) {
        worst = d2;
        index = i;
      }
    }
    if (index >= 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

/** Fügt Zwischenpunkte ein, bis kein Abstand mehr größer als `spacingM` ist. */
export function densify(line: LonLat[], spacingM: number): LonLat[] {
  const result: LonLat[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [lon1, lat1] = line[i - 1];
    const [lon2, lat2] = line[i];
    const dx = (lon2 - lon1) * Math.cos(lat1 * RAD) * METERS_PER_DEGREE;
    const dy = (lat2 - lat1) * METERS_PER_DEGREE;
    const steps = Math.ceil(Math.hypot(dx, dy) / spacingM);
    for (let k = 1; k < steps; k++) {
      result.push([lon1 + ((lon2 - lon1) * k) / steps, lat1 + ((lat2 - lat1) * k) / steps]);
    }
    result.push(line[i]);
  }
  return result;
}

/** Vereinfacht einen geschlossenen Ring. Liefert null, wenn nichts Flächiges übrig bleibt. */
export function simplifyRing(ring: Ring, toleranceM: number): Ring | null {
  if (ring.length < 4) return null;
  // Ein Ring hat keinen natürlichen Anfang. Er wird deshalb am Punkt geteilt,
  // der am weitesten vom Startpunkt entfernt ist, und in zwei Hälften vereinfacht.
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const d = distance(ring[0], ring[i]);
    if (d > farDistance) {
      farDistance = d;
      far = i;
    }
  }
  const first = simplifyLine(ring.slice(0, far + 1), toleranceM);
  const second = simplifyLine(ring.slice(far), toleranceM);
  const result = [...first, ...second.slice(1)];
  return result.length >= 4 ? result : null;
}

export function simplifyArea(area: MultiPolygonCoords, toleranceM: number): MultiPolygonCoords {
  const result: MultiPolygonCoords = [];
  for (const polygon of area) {
    const outer = polygon[0] && simplifyRing(polygon[0], toleranceM);
    if (!outer) continue;
    const holes = polygon.slice(1).map((ring) => simplifyRing(ring, toleranceM));
    result.push([outer, ...holes.filter((ring) => ring !== null)]);
  }
  return result;
}

/** Kreis als Polygon, nur für die Anzeige. */
export function circlePolygon(center: LonLat, radiusM: number, steps = 48): PolygonCoords {
  const c = toVec(center);
  const axis: Vec3 = Math.abs(c[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e = cross(axis, c);
  const eLen = length(e);
  const east: Vec3 = [e[0] / eLen, e[1] / eLen, e[2] / eLen];
  const north = cross(c, east);
  const angle = radiusM / EARTH_RADIUS_M;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ring: Ring = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    const v = [0, 1, 2].map(
      (k) => c[k] * cos + (east[k] * Math.cos(a) + north[k] * Math.sin(a)) * sin,
    );
    ring.push([
      Math.atan2(v[1], v[0]) / RAD,
      Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD,
    ]);
  }
  ring.push(ring[0]);
  return [ring];
}

/** Die ganze Karte außer dieser Fläche, nur für die Anzeige. */
export function everythingBut(area: MultiPolygonCoords): MultiPolygonCoords {
  const world: Ring = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  return [
    [world, ...area.map(([outer]) => outer)],
    ...area.flatMap(([, ...holes]) => holes.map((hole): PolygonCoords => [hole])),
  ];
}

/** Mittelpunkt einer Handvoll Punkte, die nah beieinanderliegen */
export function meanOf(points: LonLat[]): LonLat {
  const sum = points.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

/** Abstand der beiden Punkte, die am weitesten auseinanderliegen */
export function extentM(points: LonLat[]): number {
  let extent = 0;
  points.forEach((a, i) => {
    for (let k = i + 1; k < points.length; k++) extent = Math.max(extent, distance(a, points[k]));
  });
  return extent;
}

/**
 * Teilt Punkte überall dort in Gruppen, wo mehr als `gapM` Meter dazwischenliegen.
 * Ohne Angabe teilt es genau einmal, an der größten Lücke. Zurück kommen Platznummern.
 */
export function splitAtGaps(points: LonLat[], gapM?: number): number[][] {
  if (points.length === 0) return [];
  // Kleinster Spannbaum nach Prim: Er überbrückt jede Lücke an ihrer schmalsten Stelle.
  const links: { from: number; to: number; meters: number }[] = [];
  const nearest = points.map((p) => ({ from: 0, meters: distance(points[0], p) }));
  const open = new Set(points.keys());
  open.delete(0);
  while (open.size > 0) {
    const to = [...open].reduce((a, b) => (nearest[b].meters < nearest[a].meters ? b : a));
    open.delete(to);
    links.push({ ...nearest[to], to });
    for (const i of open) {
      const meters = distance(points[to], points[i]);
      if (meters < nearest[i].meters) nearest[i] = { from: to, meters };
    }
  }
  const widest = links.reduce<(typeof links)[0] | null>(
    (a, b) => (a && a.meters >= b.meters ? a : b),
    null,
  );
  const groupOf = points.map((_, i) => i);
  for (const link of links) {
    const cut = gapM === undefined ? link === widest : link.meters > gapM;
    if (!cut) groupOf[link.to] = groupOf[link.from];
  }
  const groups = new Map<number, number[]>();
  groupOf.forEach((group, i) => {
    const same = groups.get(group);
    if (same) same.push(i);
    else groups.set(group, [i]);
  });
  return [...groups.values()];
}

/** Rundet auf 6 Nachkommastellen, das sind höchstens 11 cm. */
export function roundLonLat([lon, lat]: LonLat): LonLat {
  return [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
}
