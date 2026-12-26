import type { AdminCountryConfig, AdminLevelConfig, ImportStart, SetupInfo } from '@app/spiel';
import { foundPlaces, nameOfParts, type AreaPart } from './parts.ts';

/** Das halb ausgefüllte Formular für ein neues Gebiet. Es übersteht Neuladen und Fehler. */
export interface Draft {
  /** null: Der Name ergibt sich aus den Teilen. */
  name: string | null;
  /** Orte und gezeichnete Flächen, die zusammen das Gebiet ergeben */
  parts: AreaPart[];
  selectedModes: string[];
  placeTypes: string[];
  /** Kennung aus verwaltung.yaml */
  country: string;
  adminLevels: (AdminLevelConfig & { on: boolean })[];
  source: ImportStart['source'];
}

const KEY = 'neues-gebiet';
/** Eintrag in verwaltung.yaml für alle Länder, die dort nicht stehen */
const OTHER_COUNTRY = 'anderes';

/** Ein Land mit allen Verwaltungsgrenzen, die es dort gibt */
export function countryPart({ id, levels }: AdminCountryConfig): Pick<Draft, 'country' | 'adminLevels'> {
  return { country: id, adminLevels: levels.map((level) => ({ ...level, on: true })) };
}

/** Der erste gesuchte Ort bestimmt das Land. `code` ist sein Ländercode, zum Beispiel „fr“. */
export function atPlace(draft: Draft, code: string | null, { countries }: SetupInfo): Draft {
  if (foundPlaces(draft.parts).length > 0 || code === null || code === draft.country) return draft;
  const country =
    countries.find(({ id }) => id === code) ?? countries.find(({ id }) => id === OTHER_COUNTRY);
  return country ? { ...draft, ...countryPart(country) } : draft;
}

export function emptyDraft(setup: SetupInfo): Draft {
  return {
    name: null,
    parts: [],
    selectedModes: [],
    placeTypes: setup.placeTypes.map((t) => t.id),
    ...countryPart(setup.countries[0]),
    source: { kind: 'overpass' },
  };
}

/** Der eingetippte Name, sonst der Vorschlag aus den Teilen */
export function nameOf(draft: Draft): string {
  return draft.name ?? nameOfParts(draft.parts);
}

/** Liest den Entwurf und verwirft, was es laut Server nicht mehr gibt. */
export function loadDraft(setup: SetupInfo): Draft {
  const empty = emptyDraft(setup);
  let stored: Partial<Draft> | null;
  try {
    stored = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Draft> | null;
  } catch {
    return empty;
  }
  // Frühere Fassungen kannten nur eine einzige Fläche.
  if (!Array.isArray(stored?.parts)) return empty;
  const draft = { ...empty, ...stored };
  const { source } = draft;
  const { country, adminLevels } = setup.countries.some((c) => c.id === draft.country) ? draft : empty;
  return {
    ...draft,
    country,
    adminLevels,
    name: draft.name || null,
    selectedModes: draft.selectedModes.filter((id) => setup.modes.some((m) => m.id === id)),
    placeTypes: draft.placeTypes.filter((id) => setup.placeTypes.some((t) => t.id === id)),
    source:
      source.kind === 'extract' && !setup.extracts.some((e) => e.file === source.file)
        ? empty.source
        : source,
  };
}

export function saveDraft(draft: Draft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Kein Speicher frei oder privater Modus: Dann gilt der Entwurf nur bis zum Neuladen.
  }
}

export function clearDraft(): void {
  sessionStorage.removeItem(KEY);
}
