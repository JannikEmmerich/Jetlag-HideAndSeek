import { z } from 'zod';
import { idSchema } from './config.ts';
import { FORMAT_VERSION, MAX_AREA_KM2, REGION_FORMAT } from './constants.ts';
import type { MultiPolygonCoords } from './geo.ts';
import { multiPolygonAreaM2 } from './geo.ts';

/**
 * Die Gebietsdatei: alles, was die App über ein Spielgebiet weiß. Server und
 * Skript erzeugen sie mit demselben Code, hochgeladene Dateien werden hier geprüft.
 */

const MAX_POINTS = 400_000;

const lon = z.number().min(-180).max(180);
const lat = z.number().min(-85).max(85);
export const lonLatSchema = z.tuple([lon, lat]);

const ring = z
  .array(lonLatSchema)
  .min(4, 'Eine Fläche braucht mindestens drei Ecken')
  .refine(
    (r) => r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1],
    'Eine Fläche ist nicht geschlossen',
  );

const multiPolygon: z.ZodType<MultiPolygonCoords> = z
  .array(z.array(ring).min(1))
  .min(1, 'Die Fläche fehlt');

const wholeKm2 = (km2: number) => `${Math.round(km2).toLocaleString('de-DE')} km²`;

/** Umriss eines Spielgebiets, wie ihn der Host auswählt oder zeichnet. */
export const areaSchema = multiPolygon.superRefine((area, ctx) => {
  const points = area.reduce((n, polygon) => n + polygon.reduce((m, r) => m + r.length, 0), 0);
  if (points > MAX_POINTS) {
    ctx.addIssue({ code: 'custom', message: 'Der Umriss hat zu viele Punkte' });
  }
  const km2 = multiPolygonAreaM2(area) / 1e6;
  if (!(km2 > 0.01)) {
    ctx.addIssue({ code: 'custom', message: 'Die Fläche ist zu klein' });
  } else if (km2 > MAX_AREA_KM2) {
    ctx.addIssue({
      code: 'custom',
      message: `Die Fläche ist mit ${wholeKm2(km2)} zu groß, möglich sind höchstens ${wholeKm2(MAX_AREA_KM2)}`,
    });
  }
});

const text = z.string().max(300);
export const osmId = z.string().regex(/^[nwr]\d{1,18}$/, 'ist keine OSM-Kennung');
/** Haltestellen, die der Host selbst abgetrennt hat, heißen x1, x2 und so weiter. */
export const stationIdSchema = z.string().regex(/^[nwrx]\d{1,18}$/, 'ist keine Haltestelle');

export const regionNameSchema = z.string().trim().min(1, 'Der Name fehlt').max(80);
export const stationNameSchema = z.string().trim().min(1, 'Der Name fehlt').max(120);

const lineSchema = z.object({
  id: z.string().min(1).max(200),
  /** Liniennummer, zum Beispiel „S1“ */
  ref: text,
  /** Eindeutige Anzeige mit Verbund, zum Beispiel „S1 (KVV)“ */
  label: text,
  networks: z.array(text).max(20),
  modes: z.array(idSchema).min(1),
  colour: z.string().regex(/^#[0-9a-f]{6}$/).nullable(),
  /** Fahrtrichtungen und Laufwege mit ihren Haltestellen in Fahrtreihenfolge */
  variants: z.array(
    z.object({
      id: osmId,
      from: text.nullable(),
      to: text.nullable(),
      stations: z.array(osmId),
    }),
  ),
});

const stationSchema = z.object({
  id: osmId,
  name: text,
  /** Die einzelnen Bahnsteige und Halte. Die Mitte hängt davon ab, welche Linien mitspielen. */
  stops: z
    .array(
      z.object({
        id: osmId,
        /** Name in OSM, wenn er anders lautet als der Name der Haltestelle */
        name: text.optional(),
        lon,
        lat,
        lines: z.array(z.string().max(200)).min(1),
      }),
    )
    .min(1),
});

const placeTypeInfoSchema = z.object({
  id: idSchema,
  name: text,
  plural: text,
  reference: z.enum(['point', 'course']),
  /** Bis zu diesem Abstand vom Gebiet sind alle Orte geladen. */
  bufferKm: z.number().min(0),
  /** So weit ist der nächste Ort von einem Punkt im Gebiet höchstens entfernt. */
  maxDistanceKm: z.number().min(0).nullable(),
  /** false: Außerhalb des geladenen Bereichs könnte ein näherer Ort fehlen. */
  complete: z.boolean(),
});

const placeSchema = z.object({
  id: osmId,
  type: idSchema,
  name: text.nullable(),
  lon,
  lat,
  inside: z.boolean(),
});

const courseLines = z.array(z.array(lonLatSchema).min(2));

/** Fluss, Grenze oder Strecke, am Rand des Spielgebiets geteilt */
const courseSchema = z.object({
  id: osmId,
  type: idSchema,
  name: text.nullable(),
  linesInside: courseLines,
  linesOutside: courseLines,
});

const adminLevelInfoSchema = z.object({
  id: idSchema,
  name: text,
  levels: z.array(z.number().int()),
  /** Anteil des Spielgebiets, der in einer der Flächen liegt */
  coverage: z.number().min(0).max(1),
  areas: z.array(z.object({ id: osmId, name: text, area: multiPolygon })),
});

const key = z.string().min(1).max(250);

/**
 * Was der Host in der Prüfansicht streicht und nachbessert. Die Importdaten selbst
 * bleiben unverändert, jede Änderung lässt sich also zurücknehmen.
 */
export const editsSchema = z.object({
  modes: z.array(idSchema).max(30),
  linesOff: z.array(key).max(20_000),
  stationsOff: z.array(key).max(50_000),
  /** Schlüssel aus placeKey() */
  placesOff: z.array(key).max(50_000),
  placeTypesOff: z.array(idSchema).max(60),
  adminLevelsOff: z.array(idSchema).max(12),
  /** Zählen Orte außerhalb des Spielgebiets als „nächster Ort“? */
  placesOutside: z.boolean(),
  // Die Felder ab hier fehlen, solange der Host keine Haltestelle nachgebessert hat.
  /** Haltestelle → Name, den der Host vergeben hat */
  stationNames: z.record(stationIdSchema, stationNameSchema).optional(),
  /** Bahnsteig → Haltestelle, zu der er gehört, wenn es eine andere ist als beim Import */
  stopsMoved: z.record(osmId, stationIdSchema).optional(),
  /** Auffällige Haltestellen, die der Host angesehen hat und so lassen will */
  stationsChecked: z.array(stationIdSchema).max(50_000).optional(),
});

export type RegionEdits = z.infer<typeof editsSchema>;

const noteSchema = z.object({ kind: z.enum(['info', 'warning']), text: z.string().max(1000) });

export const regionSchema = z
  .object({
    format: z.literal(REGION_FORMAT),
    version: z.literal(FORMAT_VERSION),
    name: regionNameSchema,
    createdAt: z.iso.datetime(),
    source: z.object({
      kind: z.enum(['overpass', 'extract']),
      name: text,
      /** Stand der OSM-Daten */
      dataTime: z.string().max(40).nullable(),
    }),
    attribution: text,
    area: areaSchema,
    areaKm2: z.number().positive(),
    modes: z.array(z.object({ id: idSchema, name: text })),
    selectedModes: z.array(idSchema),
    lines: z.array(lineSchema),
    stations: z.array(stationSchema),
    placeTypes: z.array(placeTypeInfoSchema),
    places: z.array(placeSchema),
    courses: z.array(courseSchema),
    adminLevels: z.array(adminLevelInfoSchema),
    notes: z.array(noteSchema).max(200),
    /** Beim Herunterladen aus der App stehen die Streichungen des Hosts mit in der Datei. */
    edits: editsSchema.optional(),
  })
  .superRefine((region, ctx) => {
    const problem = (message: string) => ctx.addIssue({ code: 'custom', message });
    const lines = new Set(region.lines.map((l) => l.id));
    const stations = new Set(region.stations.map((s) => s.id));
    const types = new Set(region.placeTypes.map((t) => t.id));
    const modes = new Set(region.modes.map((m) => m.id));
    if (lines.size !== region.lines.length) problem('Eine Linie kommt doppelt vor');
    if (stations.size !== region.stations.length) problem('Eine Haltestelle kommt doppelt vor');
    if (region.stations.some((s) => s.stops.some((stop) => stop.lines.some((l) => !lines.has(l))))) {
      problem('Eine Haltestelle verweist auf eine Linie, die in der Datei fehlt');
    }
    if (region.lines.some((l) => l.variants.some((v) => v.stations.some((s) => !stations.has(s))))) {
      problem('Eine Linie verweist auf eine Haltestelle, die in der Datei fehlt');
    }
    if (
      region.lines.some((l) => l.modes.some((m) => !modes.has(m))) ||
      region.selectedModes.some((m) => !modes.has(m))
    ) {
      problem('Ein Verkehrsmittel fehlt in der Datei');
    }
    if ([...region.places, ...region.courses].some((p) => !types.has(p.type))) {
      problem('Ein Ort hat einen Ortstyp, der in der Datei fehlt');
    }
  });

export type Region = z.infer<typeof regionSchema>;
export type Line = z.infer<typeof lineSchema>;
export type Station = z.infer<typeof stationSchema>;
export type PlaceTypeInfo = z.infer<typeof placeTypeInfoSchema>;
export type Place = z.infer<typeof placeSchema>;
export type Course = z.infer<typeof courseSchema>;
export type AdminLevelInfo = z.infer<typeof adminLevelInfoSchema>;
export type Note = z.infer<typeof noteSchema>;

