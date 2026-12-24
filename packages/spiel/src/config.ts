import { z } from 'zod';
import { LIMITS, type GameSettings, type SizeDefaults } from './game/settings.ts';
import { whole } from './validation.ts';

/**
 * Aufbau der YAML-Dateien in `config/`. Dort stehen deutsche Schlüssel, im Code
 * englische. Die Schemas prüfen die Eingabe und übersetzen sie dabei.
 */

/** Tag-Bedingung: exakter Wert, `*` für jeden Wert oder `~` vor einem regulären Ausdruck. */
export type TagRule = Record<string, string[]>;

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
  .refine((rule) => Object.keys(rule).length > 0, 'braucht mindestens einen Schlüssel');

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
    osm: z.array(yamlRule).min(1),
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
    osm: z.array(yamlRule).min(1),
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

const sizeYaml = z
  .strictObject({
    versteckzeit_min: whole(LIMITS.hidingMinutes),
    zonenradius_m: whole(LIMITS.zoneRadiusM),
  })
  .transform(
    (s): GameSettings => ({
      hidingMinutes: s.versteckzeit_min,
      zoneRadiusM: s.zonenradius_m,
      seekersVisible: true,
    }),
  );

export const defaultsFileSchema = z.strictObject({
  spielgroessen: z.strictObject({ S: sizeYaml, M: sizeYaml, L: sizeYaml }),
});

// Dieselben Angaben in der Schreibweise des Codes, für die Auftragsdatei.

const ruleSchema = z.record(tagKeySchema, z.array(tagValueSchema).min(1).max(50));

export const tagFilterSchema: z.ZodType<TagFilter> = z.object({
  any: z.array(ruleSchema).min(1).max(20),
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
