import type { AdminLevelConfig, ImportStart, SetupInfo } from '@app/spiel';
import { nameOfParts, type AreaPart } from './parts.ts';

/** Das halb ausgefüllte Formular für ein neues Gebiet. Es übersteht Neuladen und Fehler. */
export interface Draft {
  /** null: Der Name ergibt sich aus den Teilen. */
  name: string | null;
  /** Orte und gezeichnete Flächen, die zusammen das Gebiet ergeben */
  parts: AreaPart[];
  selectedModes: string[];
  placeTypes: string[];
  country: string;
  adminLevels: (AdminLevelConfig & { on: boolean })[];
  source: ImportStart['source'];
}

const KEY = 'neues-gebiet';

export function emptyDraft(setup: SetupInfo): Draft {
  const [country] = setup.countries;
  return {
    name: null,
    parts: [],
    selectedModes: [],
    placeTypes: setup.placeTypes.map((t) => t.id),
    country: country.id,
    adminLevels: country.levels.map((level) => ({ ...level, on: true })),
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
  return {
    ...draft,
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
