/** Ändert sich, wenn alte Oberflächen den Server nicht mehr verstehen. */
export const PROTOCOL_VERSION = 4;

export const GAME_SIZES = ['S', 'M', 'L'] as const;
export type GameSize = (typeof GAME_SIZES)[number];

export interface GameSettings {
  hidingMinutes: number;
  zoneRadiusM: number;
  /** Sieht das versteckte Team auf der Karte, wo die Suchenden sind? */
  seekersVisible: boolean;
  /** Frist für eine Antwort. Fotos haben eine eigene. */
  answerMinutes: number;
  photoMinutes: number;
  /** Zeigt die App vor jeder Frage, wie viele Haltestellen je Antwort übrig blieben? */
  preview: boolean;
  repeat: Repeat;
  /** Darf das versteckte Team Fragen ablehnen oder austauschen? */
  refuse: boolean;
  swap: boolean;
  /** Darf es umziehen, und wie lange hat es dafür Zeit? */
  move: boolean;
  moveMinutes: number;
  questions: QuestionSettings;
}

/** Dieselbe Frage noch einmal kostet mehr Karten, gleich viele oder ist verboten. */
export const REPEATS = ['more', 'same', 'forbidden'] as const;
export type Repeat = (typeof REPEATS)[number];

/** Was eine Antwort dem versteckten Team einbringt: `draw` ziehen, `keep` behalten */
export interface Cards {
  draw: number;
  keep: number;
}

interface KindSettings extends Cards {
  on: boolean;
}

export interface QuestionSettings {
  match: KindSettings & {
    /** Ortstypen und Grenzen aus dem Gebiet, nach denen ihr nicht fragt */
    placesOff: string[];
    levelsOff: string[];
    lines: boolean;
  };
  measure: KindSettings & { placesOff: string[]; levelsOff: string[] };
  radar: KindSettings & {
    radiiM: number[];
    /** Geht auch jeder andere Radius? */
    anyRadius: boolean;
  };
  thermometer: KindSettings & { distancesM: number[] };
  tentacle: KindSettings & { circles: { radiusM: number; places: string[] }[] };
  photo: KindSettings;
  /** Die Karten sind hier nur ein Vorschlag. Sie stehen bei jeder freien Frage dabei. */
  free: KindSettings;
}

/** Startwerte aus `config/startwerte.yaml` und `config/fragen.yaml` */
export type SizeDefaults = Record<GameSize, GameSettings>;

/** Grenzen für Eingaben. Oberfläche und Server prüfen dieselben. */
export const LIMITS = {
  hidingMinutes: { min: 1, max: 600 },
  zoneRadiusM: { min: 50, max: 5000 },
  answerMinutes: { min: 1, max: 120 },
  moveMinutes: { min: 1, max: 600 },
  /** Zeitbonus aus den Handkarten für eine ganze Runde */
  bonusMinutes: { min: 0, max: 999 },
  curseMinutes: { min: 1, max: 600 },
  /** Umkreis oder Fahrstrecke einer Frage */
  questionDistanceM: { min: 50, max: 1_000_000 },
  /** Zeichen in Fragen und Antworten, die jemand selbst schreibt */
  questionText: 300,
  curseText: 500,
  /** Karten, die eine Antwort einbringt */
  cards: { min: 0, max: 20 },
  /** Distanzen oder Umkreise, die je Frageart zur Wahl stehen */
  distances: 20,
  /** Zeichen in Namen von Personen und Teams */
  name: 24,
  players: 60,
  teams: 20,
  /** So viele gehen höchstens in einer Runde, denn jedes Handy bekommt immer die ganze Runde. */
  questions: 300,
  curses: 50,
  /** Änderungen einer Antwort, die im Verlauf stehen bleiben */
  corrections: 20,
  /** Zeitraffer im Testmodus */
  speed: 60,
} as const;
