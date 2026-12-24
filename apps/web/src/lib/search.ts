/** Für die Suche zählen Groß- und Kleinschreibung, Akzente und ß nicht. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss');
}

/** Kommt jedes Wort der Suche vor? `folded` ist schon durch `fold` gegangen. */
export function matches(folded: string, query: string): boolean {
  return fold(query)
    .split(/\s+/)
    .every((word) => folded.includes(word));
}
