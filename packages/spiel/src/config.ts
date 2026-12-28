import { z } from 'zod';
import {
  LIMITS,
  type GameSettings,
  type GameSize,
  type QuestionSettings,
  type Repeat,
  type SizeDefaults,
} from './game/settings.ts';
import { whole } from './validation.ts';

/**
 * Aufbau der YAML-Dateien in `config/`. Dort stehen deutsche Schlüssel, im Code
 * englische. Die Schemas prüfen die Eingabe und übersetzen sie dabei.
 */

/**
 * Tag-Bedingung: exakter Wert, `*` für jeden Wert, `-` für „nicht eingetragen“ oder `~`
 * vor einem regulären Ausdruck.
 */
export type TagRule = Record<string, string[]>;

/** Trifft die Bedingung auch zu, wenn der Schlüssel fehlt? */
export function allowsMissing(values: string[]): boolean {
  return values.includes('-');
}

/** Sonst träfe die Regel auf alles zu, was es in OSM gibt. */
const needsKey = (rule: TagRule) => Object.values(rule).some((values) => !allowsMissing(values));

export interface TagFilter {
  /** Ein Objekt passt, wenn mindestens eine Regel ganz zutrifft … */
  any: TagRule[];
  /** … und keine von diesen. */
  none: TagRule[];
}

export interface ModeConfig {
  id: string;
  name: string;
  /** Wird auch geladen, wenn der Host es nicht ausgewählt hat. */
  always: boolean;
  filter: TagFilter;
}

export type PlaceReference = 'point' | 'course';

export interface PlaceTypeConfig {
  id: string;
  name: string;
  plural: string;
  reference: PlaceReference;
  bufferKm: number;
  filter: TagFilter;
}

export interface AdminLevelConfig {
  id: string;
  name: string;
  levels: number[];
}

export interface AdminCountryConfig {
  id: string;
  name: string;
  levels: AdminLevelConfig[];
}

export interface AppConfig {
  modes: ModeConfig[];
  /** Halte mit gleichem Namen in diesem Umkreis werden zu einer Haltestelle. */
  sameNameRadiusM: number;
  placeTypes: PlaceTypeConfig[];
  countries: AdminCountryConfig[];
  sizes: SizeDefaults;
}

export const idSchema = z
  .string()
  .regex(/^[a-z0-9_-]{1,40}$/, 'darf nur Kleinbuchstaben, Ziffern, _ und - enthalten');

export const tagKeySchema = z.string().regex(/^[\w:.-]{1,100}$/, 'ist kein gültiger OSM-Schlüssel');

export const tagValueSchema = z
  .string()
  .min(1, 'darf nicht leer sein')
  .max(200)
  .superRefine((value, ctx) => {
    if (!value.startsWith('~')) return;
    try {
      new RegExp(value.slice(1));
    } catch {
      ctx.addIssue({ code: 'custom', message: `„${value}“ ist kein gültiger regulärer Ausdruck` });
    }
  });

const yamlScalar = z.union([z.string(), z.number(), z.boolean()]).transform(String).pipe(tagValueSchema);

/** Ein einzelner Wert ist die Kurzform einer Liste mit einem Eintrag. */
const yamlValues = z.preprocess(
  (value) => (Array.isArray(value) ? value : [value]),
  z.array(yamlScalar).min(1).max(50),
);

const yamlRule = z
  .record(tagKeySchema, yamlValues)
  .refine((rule) => Object.keys(rule).length > 0, {
    error: 'braucht mindestens einen Schlüssel',
    abort: true,
  });

const yamlSearchRule = yamlRule.refine(needsKey, "braucht neben '-' einen Schlüssel mit Wert");

const nameSchema = z.string().trim().min(1, 'darf nicht leer sein').max(60);

function uniqueIds<T extends { id: string }>(items: T[], ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.id)) {
      ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `„${item.id}“ kommt doppelt vor` });
    }
    seen.add(item.id);
  });
}

const modeYaml = z
  .strictObject({
    id: idSchema,
    name: nameSchema,
    immer_laden: z.boolean(),
    osm: z.array(yamlSearchRule).min(1),
    nicht: z.array(yamlRule).default([]),
  })
  .transform(
    (m): ModeConfig => ({
      id: m.id,
      name: m.name,
      always: m.immer_laden,
      filter: { any: m.osm, none: m.nicht },
    }),
  );

export const modesFileSchema = z.strictObject({
  verkehrsmittel: z.array(modeYaml).min(1).superRefine(uniqueIds),
  haltestellen: z.strictObject({
    gleicher_name_umkreis_m: z.number().min(0).max(1000),
  }),
});

const placeTypeYaml = z
  .strictObject({
    id: idSchema,
    name: nameSchema,
    mehrzahl: nameSchema,
    bezug: z.enum(['punkt', 'verlauf']),
    puffer_km: z.number().positive().max(300),
    osm: z.array(yamlSearchRule).min(1),
    nicht: z.array(yamlRule).default([]),
  })
  .transform(
    (p): PlaceTypeConfig => ({
      id: p.id,
      name: p.name,
      plural: p.mehrzahl,
      reference: p.bezug === 'punkt' ? 'point' : 'course',
      bufferKm: p.puffer_km,
      filter: { any: p.osm, none: p.nicht },
    }),
  );

export const placesFileSchema = z.strictObject({
  ortstypen: z.array(placeTypeYaml).min(1).superRefine(uniqueIds),
});

const adminLevelsSchema = z.array(z.number().int().min(2).max(12)).min(1).max(6);

const adminLevelYaml = z
  .strictObject({ id: idSchema, name: nameSchema, ebenen: adminLevelsSchema })
  .transform((a): AdminLevelConfig => ({ id: a.id, name: a.name, levels: a.ebenen }));

const adminCountryYaml = z
  .strictObject({
    id: idSchema,
    name: nameSchema,
    grenzen: z.array(adminLevelYaml).min(1).superRefine(uniqueIds),
  })
  .transform((c): AdminCountryConfig => ({ id: c.id, name: c.name, levels: c.grenzen }));

export const adminFileSchema = z.strictObject({
  laender: z.array(adminCountryYaml).min(1).superRefine(uniqueIds),
});

/** Startwerte aus startwerte.yaml. Der Rest steht in fragen.yaml. */
type BasicDefaults = Omit<GameSettings, keyof QuestionDefaults>;

export type QuestionDefaults = Pick<
  GameSettings,
  'preview' | 'repeat' | 'refuse' | 'swap' | 'questions'
>;

const sizeYaml = z
  .strictObject({
    versteckzeit_min: whole(LIMITS.hidingMinutes),
    zonenradius_m: whole(LIMITS.zoneRadiusM),
    antwortzeit_min: whole(LIMITS.answerMinutes),
    antwortzeit_foto_min: whole(LIMITS.answerMinutes),
    // Fehlt in Dateien aus früheren Versionen.
    umziehen: z.boolean().default(true),
    umzugszeit_min: whole(LIMITS.moveMinutes).default(10),
  })
  .transform(
    (s): BasicDefaults => ({
      hidingMinutes: s.versteckzeit_min,
      zoneRadiusM: s.zonenradius_m,
      seekersVisible: true,
      answerMinutes: s.antwortzeit_min,
      photoMinutes: s.antwortzeit_foto_min,
      move: s.umziehen,
      moveMinutes: s.umzugszeit_min,
    }),
  );

export const defaultsFileSchema = z.strictObject({
  spielgroessen: z.strictObject({ S: sizeYaml, M: sizeYaml, L: sizeYaml }),
});

const { min: minM, max: maxM } = LIMITS.questionDistanceM;
const kilometres = z
  .number()
  .min(minM / 1000)
  .max(maxM / 1000)
  .transform((km) => Math.round(km * 1000));
const distancesYaml = z.array(kilometres).max(LIMITS.distances);
const idsYaml = z.array(idSchema).max(60);

const perSize = <T extends z.ZodType>(value: T) => z.strictObject({ S: value, M: value, L: value });

const kindYaml = {
  an: z.boolean(),
  ziehen: whole(LIMITS.cards),
  behalten: whole(LIMITS.cards),
};

const kindOf = (kind: { an: boolean; ziehen: number; behalten: number }) => ({
  on: kind.an,
  draw: kind.ziehen,
  keep: kind.behalten,
});

const REPEAT_YAML = { teurer: 'more', gleicher_preis: 'same', verboten: 'forbidden' } as const;

export const questionsFileSchema = z
  .strictObject({
    vorschau: z.boolean(),
    wiederholung: z
      .enum(Object.keys(REPEAT_YAML) as (keyof typeof REPEAT_YAML)[])
      .transform((key): Repeat => REPEAT_YAML[key]),
    ablehnen: z.boolean(),
    austauschen: z.boolean(),
    gleich_oder_anders: z.strictObject({
      ...kindYaml,
      ohne_orte: idsYaml,
      ohne_grenzen: idsYaml,
      linien: z.boolean(),
    }),
    naeher_dran: z.strictObject({ ...kindYaml, ohne_orte: idsYaml, ohne_grenzen: idsYaml }),
    im_umkreis: z.strictObject({
      ...kindYaml,
      radien_km: distancesYaml,
      freier_radius: z.boolean(),
    }),
    waermer_oder_kaelter: z.strictObject({ ...kindYaml, strecken_km: perSize(distancesYaml) }),
    welcher_ort: z.strictObject({
      ...kindYaml,
      umkreise: perSize(
        z
          .array(z.strictObject({ radius_km: kilometres, orte: idsYaml.min(1) }))
          .max(LIMITS.distances),
      ),
    }),
    foto: z.strictObject(kindYaml),
    freie_frage: z.strictObject(kindYaml),
  })
  .transform((file) => (size: GameSize): QuestionDefaults => {
    const same = file.gleich_oder_anders;
    const nearer = file.naeher_dran;
    const radius = file.im_umkreis;
    const questions: QuestionSettings = {
      match: {
        ...kindOf(same),
        placesOff: same.ohne_orte,
        levelsOff: same.ohne_grenzen,
        lines: same.linien,
      },
      measure: { ...kindOf(nearer), placesOff: nearer.ohne_orte, levelsOff: nearer.ohne_grenzen },
      radar: { ...kindOf(radius), radiiM: radius.radien_km, anyRadius: radius.freier_radius },
      thermometer: {
        ...kindOf(file.waermer_oder_kaelter),
        distancesM: file.waermer_oder_kaelter.strecken_km[size],
      },
      tentacle: {
        ...kindOf(file.welcher_ort),
        circles: file.welcher_ort.umkreise[size].map((circle) => ({
          radiusM: circle.radius_km,
          places: circle.orte,
        })),
      },
      photo: kindOf(file.foto),
      free: kindOf(file.freie_frage),
    };
    return {
      preview: file.vorschau,
      repeat: file.wiederholung,
      refuse: file.ablehnen,
      swap: file.austauschen,
      questions,
    };
  });

/** Kennungen in den Startwerten, die in den anderen Dateien nicht vorkommen */
export function unknownNames(
  { sizes, placeTypes, countries }: Pick<AppConfig, 'sizes' | 'placeTypes' | 'countries'>,
): string[] {
  const places = new Set(placeTypes.map((t) => t.id));
  const levels = new Set(countries.flatMap((c) => c.levels.map((l) => l.id)));
  const missing = Object.values(sizes).flatMap(({ questions: { match, measure, tentacle } }) => [
    ...[...match.placesOff, ...measure.placesOff, ...tentacle.circles.flatMap((c) => c.places)]
      .filter((id) => !places.has(id))
      .map((id) => `„${id}“ steht nicht in orte.yaml`),
    ...[...match.levelsOff, ...measure.levelsOff]
      .filter((id) => !levels.has(id))
      .map((id) => `„${id}“ steht nicht in verwaltung.yaml`),
  ]);
  return [...new Set(missing)];
}

// Dieselben Angaben in der Schreibweise des Codes, für die Auftragsdatei.

const ruleSchema = z.record(tagKeySchema, z.array(tagValueSchema).min(1).max(50));

export const tagFilterSchema: z.ZodType<TagFilter> = z.object({
  any: z.array(ruleSchema.refine(needsKey)).min(1).max(20),
  none: z.array(ruleSchema).max(20),
});

export type JobMode = Omit<ModeConfig, 'always'>;

export const modeSchema: z.ZodType<JobMode> = z.object({
  id: idSchema,
  name: nameSchema,
  filter: tagFilterSchema,
});

export const placeTypeSchema: z.ZodType<PlaceTypeConfig> = z.object({
  id: idSchema,
  name: nameSchema,
  plural: nameSchema,
  reference: z.enum(['point', 'course']),
  bufferKm: z.number().positive().max(300),
  filter: tagFilterSchema,
});

export const adminLevelSchema: z.ZodType<AdminLevelConfig> = z.object({
  id: idSchema,
  name: nameSchema,
  levels: adminLevelsSchema,
});
