import { z } from 'zod';
import {
  adminLevelSchema,
  idSchema,
  modeSchema,
  placeTypeSchema,
} from './config.ts';
import { FORMAT_VERSION, JOB_FORMAT } from './constants.ts';
import { areaSchema, regionNameSchema } from './region.ts';

/**
 * Der Importauftrag: Gebiet, Verkehrsmittel und Ortstypen samt OSM-Tags. Er
 * enthält alles, damit das Skript ohne die App und ihre Konfiguration auskommt.
 */
export const jobSchema = z
  .object({
    format: z.literal(JOB_FORMAT),
    version: z.literal(FORMAT_VERSION),
    name: regionNameSchema,
    area: areaSchema,
    modes: z.array(modeSchema).min(1).max(30),
    selectedModes: z.array(idSchema).min(1, 'Wähle mindestens ein Verkehrsmittel').max(30),
    sameNameRadiusM: z.number().min(0).max(1000),
    placeTypes: z.array(placeTypeSchema).max(60),
    adminLevels: z.array(adminLevelSchema).max(12),
  })
  .superRefine((job, ctx) => {
    const modes = new Set(job.modes.map((m) => m.id));
    if (job.selectedModes.some((m) => !modes.has(m))) {
      ctx.addIssue({ code: 'custom', message: 'Ein ausgewähltes Verkehrsmittel ist unbekannt' });
    }
  });

export type ImportJob = z.infer<typeof jobSchema>;
