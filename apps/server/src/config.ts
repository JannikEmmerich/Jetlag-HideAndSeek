import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, YAMLParseError } from 'yaml';
import type { z } from 'zod';
import {
  adminFileSchema,
  defaultsFileSchema,
  modesFileSchema,
  placesFileSchema,
  questionsFileSchema,
  unknownNames,
  type AppConfig,
  type GameSize,
} from '@app/spiel';

/** Liest die YAML-Dateien und meldet Fehler so, dass man die Stelle findet. */
export function loadConfig(directory: string): AppConfig {
  const modes = readYaml(directory, 'verkehrsmittel.yaml', modesFileSchema);
  const places = readYaml(directory, 'orte.yaml', placesFileSchema);
  const admin = readYaml(directory, 'verwaltung.yaml', adminFileSchema);
  const defaults = readYaml(directory, 'startwerte.yaml', defaultsFileSchema);
  const questionsFor = readYaml(directory, 'fragen.yaml', questionsFileSchema);
  const settings = (size: GameSize) => ({
    ...defaults.spielgroessen[size],
    ...questionsFor(size),
  });
  const config: AppConfig = {
    modes: modes.verkehrsmittel,
    sameNameRadiusM: modes.haltestellen.gleicher_name_umkreis_m,
    placeTypes: places.ortstypen,
    countries: admin.laender,
    sizes: { S: settings('S'), M: settings('M'), L: settings('L') },
  };
  const unknown = unknownNames(config);
  if (unknown.length > 0) {
    const path = join(directory, 'fragen.yaml');
    throw new ConfigError(`${path} enthält Fehler:\n${unknown.map((u) => `  ${u}`).join('\n')}`);
  }
  return config;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function readYaml<T>(directory: string, file: string, schema: z.ZodType<T>): T {
  const path = join(directory, file);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new ConfigError(`Die Datei ${path} fehlt oder ist nicht lesbar.`);
  }
  let data: unknown;
  try {
    data = parse(text);
  } catch (error) {
    const reason = error instanceof YAMLParseError ? error.message : String(error);
    throw new ConfigError(`${path} ist kein gültiges YAML: ${reason}`);
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `  ${pathOf(issue.path, data)}: ${issue.message}`,
  );
  throw new ConfigError(`${path} enthält Fehler:\n${problems.join('\n')}`);
}

/** Aus ["ortstypen", 3, "puffer_km"] wird „ortstypen, Eintrag 4 (zoo), puffer_km“. */
function pathOf(path: PropertyKey[], data: unknown): string {
  let current = data;
  const parts = path.map((key) => {
    current = (current as Record<PropertyKey, unknown> | undefined)?.[key];
    if (typeof key !== 'number') return String(key);
    const id = (current as { id?: unknown } | undefined)?.id;
    return `Eintrag ${key + 1}${typeof id === 'string' ? ` (${id})` : ''}`;
  });
  return parts.join(', ') || 'Datei';
}
