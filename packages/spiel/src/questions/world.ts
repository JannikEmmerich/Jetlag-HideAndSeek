import {
  areaTester,
  bboxOfArea,
  densify,
  inBbox,
  toLonLat,
  toVec,
  type LonLat,
  type MultiPolygonCoords,
  type Vec3,
} from '../geo.ts';
import type { AdminLevelInfo, Line, PlaceTypeInfo, Region, RegionEdits } from '../region.ts';
import {
  activeAdminLevels,
  activeCourses,
  activeLineIds,
  activePlaces,
  activePlaceTypes,
  activeStations,
  type ActiveStation,
} from '../selection.ts';
import { editedTransit } from '../stations.ts';
import { Nearest } from './nearest.ts';

/**
 * Das Spielgebiet, vorbereitet für Fragen. Server und Handys bauen es aus denselben Daten
 * und kommen deshalb immer zum selben Ergebnis. Was keine Frage braucht, entsteht nie.
 */

export interface WorldStation extends ActiveStation {
  point: Vec3;
}

export interface Site {
  id: string;
  name: string | null;
  position: LonLat;
  point: Vec3;
}

/** Eine Gemeinde, ein Stadtteil und so weiter */
export interface District {
  id: string;
  name: string;
  area: MultiPolygonCoords;
  contains(p: Vec3): boolean;
}

/** Eine Kante läuft auf der Karte gerade, auf der Kugel nicht ganz. Bei 2 km sind das 9 cm. */
const MAX_EDGE_M = 2000;

export class World {
  readonly stations: WorldStation[];
  readonly placeTypes: Map<string, PlaceTypeInfo>;
  readonly adminLevels: Map<string, AdminLevelInfo>;
  private readonly region: Region;
  private readonly edits: RegionEdits;
  private readonly built = new Map<string, unknown>();

  constructor(region: Region, edits: RegionEdits) {
    this.region = region;
    this.edits = edits;
    this.stations = activeStations(region, edits).map((s) => ({ ...s, point: toVec(s.position) }));
    this.placeTypes = new Map(activePlaceTypes(region, edits).map((t) => [t.id, t]));
    this.adminLevels = new Map(activeAdminLevels(region, edits).map((l) => [l.id, l]));
  }

  station(id: string): WorldStation | undefined {
    return this.once('stations', () => new Map(this.stations.map((s) => [s.id, s]))).get(id);
  }

  /** Orte eines Typs, die mit ihrem Mittelpunkt zählen */
  sites(type: string): Nearest<Site> {
    return this.once(`sites/${type}`, () => {
      const places = activePlaces(this.region, this.edits).filter((p) => p.type === type);
      const sites = places.map(({ id, name, lon, lat }): Site => {
        const position: LonLat = [lon, lat];
        return { id, name, position, point: toVec(position) };
      });
      return new Nearest(sites, (site) => [[site.position]]);
    });
  }

  /** Flüsse, Küsten und Grenzen, die mit ihrem Verlauf zählen */
  courses(type: string): Nearest<{ id: string; name: string | null; lines: LonLat[][] }> {
    return this.once(`courses/${type}`, () => {
      const courses = activeCourses(this.region, this.edits).filter((c) => c.type === type);
      return new Nearest(courses, (course) => course.lines);
    });
  }

  /** Alles von einem Ortstyp, ob Punkt oder Verlauf */
  places(type: string): Nearest<{ id: string; name: string | null }> {
    const { reference } = this.placeTypes.get(type) ?? {};
    return reference === 'course' ? this.courses(type) : this.sites(type);
  }

  districts(level: string): District[] {
    return this.once(`districts/${level}`, () =>
      (this.adminLevels.get(level)?.areas ?? []).map(({ id, name, area }): District => {
        const bbox = bboxOfArea(area);
        // Das Prüfen vorzubereiten lohnt sich nur für die wenigen Flächen, die vorkommen.
        let test: ((p: LonLat) => boolean) | undefined;
        const contains = (p: Vec3) => {
          const position = toLonLat(p);
          return inBbox(position, bbox) && (test ??= areaTester(area))(position);
        };
        return { id, name, area, contains };
      }),
    );
  }

  /** Alle Grenzen einer Verwaltungsebene */
  borders(level: string): Nearest<District> {
    return this.once(`borders/${level}`, () => new Nearest(this.districts(level), borderOf));
  }

  border(level: string, district: District): Nearest<District> {
    return this.once(`border/${level}/${district.id}`, () => new Nearest([district], borderOf));
  }

  line(id: string): Line | undefined {
    return this.once('lines', () => {
      const active = activeLineIds(this.region, this.edits);
      const { lines } = editedTransit(this.region, this.edits);
      return new Map(lines.filter((l) => active.has(l.id)).map((l) => [l.id, l]));
    }).get(id);
  }

  private once<V>(key: string, build: () => V): V {
    if (!this.built.has(key)) this.built.set(key, build());
    return this.built.get(key) as V;
  }
}

function borderOf(district: District): LonLat[][] {
  return district.area.flatMap((polygon) => polygon.map((ring) => densify(ring, MAX_EDGE_M)));
}
