/** Ändert sich, wenn alte Oberflächen den Server nicht mehr verstehen. */
export const PROTOCOL_VERSION = 1;

export const GAME_SIZES = ['S', 'M', 'L'] as const;
export type GameSize = (typeof GAME_SIZES)[number];

export interface GameSettings {
  hidingMinutes: number;
  zoneRadiusM: number;
  /** Sieht das versteckte Team auf der Karte, wo die Suchenden sind? */
  seekersVisible: boolean;
}

/** Startwerte aus `config/startwerte.yaml` */
export type SizeDefaults = Record<GameSize, GameSettings>;

/** Grenzen für Eingaben. Oberfläche und Server prüfen dieselben. */
export const LIMITS = {
  hidingMinutes: { min: 1, max: 600 },
  zoneRadiusM: { min: 50, max: 5000 },
  /** Umkreis oder Fahrstrecke einer Frage */
  questionDistanceM: { min: 50, max: 1_000_000 },
  /** Zeichen in Fragen und Antworten, die jemand selbst schreibt */
  questionText: 300,
  /** Karten, die eine Antwort einbringt */
  cards: { min: 0, max: 20 },
  /** Zeichen in Namen von Personen und Teams */
  name: 24,
  players: 60,
  teams: 20,
  /** Zeitraffer im Testmodus */
  speed: 60,
} as const;
