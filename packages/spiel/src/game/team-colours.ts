import type { Team } from './state.ts';

/**
 * Farben für Teams. Sie bleiben auch bei Farbfehlsichtigkeit unterscheidbar, die ersten
 * vier am besten. Heißt ein Team wie eine Farbe, bekommt es diese.
 */
export const TEAM_COLOURS = [
  { hex: '#1b5fc1', words: ['blau'] },
  { hex: '#f5a800', words: ['orange', 'gold'] },
  { hex: '#a3126f', words: ['lila', 'violett', 'magenta', 'pink', 'rosa'] },
  { hex: '#1fa56a', words: ['grün'] },
  { hex: '#d92b1f', words: ['rot'] },
  { hex: '#7cc7f5', words: ['hellblau', 'türkis'] },
  { hex: '#f4e84a', words: ['gelb'] },
  { hex: '#40382f', words: ['schwarz', 'braun', 'grau'] },
];

/** Die Farbe, nach der ein Team benannt ist, zum Beispiel bei „Die Roten“. null: keine freie. */
export function colourByName(name: string, others: readonly Team[]): number | null {
  const words = name.normalize('NFKC').toLocaleLowerCase('de').split(/[^\p{L}]+/u);
  const named = TEAM_COLOURS.findIndex((colour) =>
    colour.words.some((start) => words.some((word) => word.startsWith(start))),
  );
  return named === -1 || others.some((t) => t.colour === named) ? null : named;
}

/** Die erste Farbe, die noch kein Team hat. Sind alle vergeben, geht es von vorn los. */
export function freeColour(others: readonly Team[]): number {
  const used = new Set(others.map((t) => t.colour));
  const free = TEAM_COLOURS.findIndex((_, i) => !used.has(i));
  return free === -1 ? others.length % TEAM_COLOURS.length : free;
}
