import { difference, type Geom } from 'polyclip-ts';
import {
  areaTester,
  bboxOf,
  inBbox,
  multiPolygonAreaM2,
  pointInPolygon,
  polygonAreaM2,
  roundLonLat,
  simplifyLine,
  type AdminLevelConfig,
  type AdminLevelInfo,
  type Bbox,
  type LonLat,
  type MultiPolygonCoords,
  type Note,
  type Ring,
} from '@app/spiel';
import type { AreaIndex } from './area.ts';
import type { RawBoundary } from './source.ts';
import { compareNames } from './transit.ts';

/**
 * Baut Verwaltungsgrenzen aus ihren Teilstücken zusammen und legt mehrere Ebenen
 * übereinander. Danach gehört jeder Punkt zu höchstens einer Fläche: der kleinsten.
 */

const GRID_POINTS = 20_000;
/** Näher am Rand zählt eine Überdeckung nicht, sonst rutschen Nachbargemeinden mit hinein. */
const MIN_BORDER_MARGIN_M = 30;
/** Reste und Lücken unter diesem Anteil sind Ungenauigkeiten der Grenzen. */
const NEGLIGIBLE = 0.005;

export interface AdminResult {
  adminLevels: AdminLevelInfo[];
  notes: Note[];
}

interface Shape {
  id: number;
  name: string;
  level: number;
  area: MultiPolygonCoords;
  bbox: Bbox;
  size: number;
  contains: (p: LonLat) => boolean;
}

export function buildAdminLevels(
  raw: RawBoundary[],
  configs: AdminLevelConfig[],
  area: AreaIndex,
): AdminResult {
  const notes: Note[] = [];
  const adminLevels: AdminLevelInfo[] = [];
  if (configs.length === 0) return { adminLevels, notes };

  const marginM = Math.max(MIN_BORDER_MARGIN_M, 5 * area.toleranceM);
  const isInside = (p: LonLat) => area.contains(p) && area.distanceToBorder(p) > marginM;

  const broken: string[] = [];
  const shapes: Shape[] = [];
  for (const boundary of raw) {
    const name = boundary.tags.name?.trim() || `Fläche r${boundary.id}`;
    const { polygons, complete } = assemblePolygons(boundary, area.toleranceM);
    if (!complete && boundary.ways.some((w) => w.line.some(isInside))) broken.push(name);
    if (polygons.length === 0) continue;
    shapes.push({
      id: boundary.id,
      name,
      level: Number(boundary.tags.admin_level),
      area: polygons,
      bbox: bboxOf(polygons.flatMap((p) => p[0])),
      size: multiPolygonAreaM2(polygons),
      contains: areaTester(polygons),
    });
  }

  const samples = area.grid(GRID_POINTS).points.filter(isInside);

  for (const config of configs) {
    const candidates = shapes
      .filter((s) => config.levels.includes(s.level))
      .sort((a, b) => a.size - b.size || a.id - b.id);
    const result = overlay(candidates, samples, isInside);
    if (result.areas.length === 0) {
      notes.push({ kind: 'info', text: `${config.name}: Im Gebiet verläuft keine solche Grenze. Die Frage danach entfällt.` });
      continue;
    }
    if (result.areas.length === 1 && result.coverage > 1 - NEGLIGIBLE) {
      notes.push({
        kind: 'info',
        text: `${config.name}: Das ganze Gebiet liegt in „${result.areas[0].name}“. Die Frage danach entfällt.`,
      });
      continue;
    }
    if (result.replaced.length > 0) {
      notes.push({
        kind: 'info',
        text: `${config.name}: ${listOf(result.replaced)} ${result.replaced.length === 1 ? 'ist' : 'sind'} weiter unterteilt. Es zählen die kleineren Flächen.`,
      });
    }
    if (result.coverage < 1 - NEGLIGIBLE) {
      notes.push({
        kind: 'warning',
        text: `${config.name}: Die Flächen decken nur ${(result.coverage * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % des Gebiets ab.`,
      });
    }
    adminLevels.push({
      id: config.id,
      name: config.name,
      levels: config.levels,
      coverage: Math.round(result.coverage * 10_000) / 10_000,
      areas: result.areas,
    });
  }
  if (broken.length > 0) {
    notes.push({
      kind: 'warning',
      text: `Diese Grenzen sind in den Daten unvollständig und fehlen ganz oder teilweise: ${listOf(broken)}.`,
    });
  }
  return { adminLevels, notes };
}

function listOf(names: string[], limit = 12): string {
  const shown = names.slice(0, limit).join(', ');
  return names.length > limit ? `${shown} und ${names.length - limit} weitere` : shown;
}

/** `shapes` muss nach Größe sortiert sein, die kleinste zuerst. */
function overlay(
  shapes: Shape[],
  samples: LonLat[],
  isInside: (p: LonLat) => boolean,
): { areas: AdminLevelInfo['areas']; coverage: number; replaced: string[] } {
  const total = new Array<number>(shapes.length).fill(0);
  const owned = new Array<number>(shapes.length).fill(0);
  const smallerInside = shapes.map(() => new Set<number>());
  let covered = 0;
  for (const p of samples) {
    let owner = -1;
    const above: number[] = [];
    for (let i = 0; i < shapes.length; i++) {
      if (!inBbox(p, shapes[i].bbox) || !shapes[i].contains(p)) continue;
      total[i]++;
      if (owner < 0) owner = i;
      else above.push(i);
    }
    if (owner < 0) continue;
    covered++;
    owned[owner]++;
    for (const i of above) smallerInside[i].add(owner);
  }

  const areas: AdminLevelInfo['areas'] = [];
  const replaced: string[] = [];
  shapes.forEach((shape, i) => {
    if (total[i] === 0) {
      // Sehr kleine Flächen können zwischen die Gitterpunkte fallen.
      const center = innerPoint(shape.area);
      if (!center || !isInside(center)) return;
    } else if (owned[i] / total[i] < NEGLIGIBLE) {
      replaced.push(shape.name);
      return;
    }
    let geometry = shape.area;
    if (smallerInside[i].size > 0) {
      const holes = [...smallerInside[i]].map((k) => shapes[k].area as Geom);
      const rest = difference(shape.area as Geom, ...holes) as MultiPolygonCoords;
      geometry = rest.filter((polygon) => polygonAreaM2(polygon) > 5000);
      if (geometry.length === 0) return;
    }
    areas.push({ id: `r${shape.id}`, name: shape.name, area: rounded(geometry) });
  });
  areas.sort((a, b) => compareNames(a.name, b.name));
  return { areas, coverage: samples.length > 0 ? covered / samples.length : 0, replaced };
}

function rounded(area: MultiPolygonCoords): MultiPolygonCoords {
  return area.map((polygon) => polygon.map((ring) => ring.map(roundLonLat)));
}

/** Ein Punkt, der sicher in der Fläche liegt, oder null */
function innerPoint(area: MultiPolygonCoords): LonLat | null {
  const polygon = area.reduce((a, b) => (polygonAreaM2(b) > polygonAreaM2(a) ? b : a));
  const [west, south, east, north] = bboxOf(polygon[0]);
  for (const share of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    const lat = south + (north - south) * share;
    for (let k = 1; k < 20; k++) {
      const p: LonLat = [west + ((east - west) * k) / 20, lat];
      if (pointInPolygon(p, polygon)) return p;
    }
  }
  return null;
}

/**
 * Setzt die Teilstücke zu Ringen zusammen. Vereinfacht wird vorher je Teilstück: So
 * bekommen Nachbarn dieselbe Grenzlinie, und es entstehen keine Lücken dazwischen.
 */
export function assemblePolygons(
  boundary: RawBoundary,
  toleranceM: number,
): { polygons: MultiPolygonCoords; complete: boolean } {
  const outer: LonLat[][] = [];
  const inner: LonLat[][] = [];
  const seen = new Set<number>();
  for (const way of boundary.ways) {
    // Steht ein Weg versehentlich doppelt in der Relation, würde er sich selbst aufheben.
    if (way.line.length < 2 || seen.has(way.id)) continue;
    seen.add(way.id);
    (way.inner ? inner : outer).push(simplifyLine(way.line, toleranceM));
  }
  const outerRings = assembleRings(outer);
  const innerRings = assembleRings(inner);
  const polygons: MultiPolygonCoords = outerRings.rings.map((ring) => [ring]);
  for (const hole of innerRings.rings) {
    const owner = polygons.find((polygon) => pointInPolygon(hole[0], [polygon[0]]));
    owner?.push(hole);
  }
  return {
    polygons,
    complete: outerRings.open === 0 && innerRings.open === 0 && outerRings.rings.length > 0,
  };
}

/** Hängt Linienzüge mit gemeinsamen Endpunkten zu geschlossenen Ringen zusammen. */
export function assembleRings(lines: LonLat[][]): { rings: Ring[]; open: number } {
  const key = (p: LonLat) => `${p[0]},${p[1]}`;
  const byEnd = new Map<string, number[]>();
  const attach = (p: LonLat, i: number) => {
    const at = byEnd.get(key(p));
    if (at) at.push(i);
    else byEnd.set(key(p), [i]);
  };
  lines.forEach((line, i) => {
    attach(line[0], i);
    attach(line[line.length - 1], i);
  });

  const used = new Set<number>();
  const rings: Ring[] = [];
  let open = 0;
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const ring: Ring = lines[i].slice();
    const start = key(ring[0]);
    while (key(ring[ring.length - 1]) !== start) {
      const end = key(ring[ring.length - 1]);
      const next = byEnd.get(end)?.find((k) => !used.has(k));
      if (next === undefined) break;
      used.add(next);
      const line = lines[next];
      const forward = key(line[0]) === end;
      ring.push(...(forward ? line.slice(1) : line.slice(0, -1).reverse()));
    }
    if (key(ring[ring.length - 1]) !== start) open++;
    else if (ring.length >= 4) rings.push(ring);
  }
  return { rings, open };
}
