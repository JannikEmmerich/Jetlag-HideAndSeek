import type { PlaceTypeInfo, Topic } from '@app/spiel';

/** Was sich auf der Karte einblenden lässt: alles, wonach man in diesem Spiel fragen kann */
export interface MapItem {
  kind: 'place' | 'level' | 'line';
  /** Kennung des Ortstyps, der Verwaltungsebene oder der Linie */
  id: string;
  /** Nur Linien bringen ihre Farbe mit. Alles andere bekommt eine freie. */
  colour?: string;
}

export type ShownItem = Required<MapItem>;

export interface Shown {
  /** Alles, wonach man in diesem Spiel fragen kann */
  offered: MapItem[];
  /** Was davon auf der Karte liegt */
  items: ShownItem[];
  show: (items: MapItem[]) => void;
  /** Kürzel der Ortstypen auf der Karte */
  codes: Map<string, string>;
}

export const isSame = (a: MapItem, b: MapItem) => a.kind === b.kind && a.id === b.id;

/**
 * Unterscheidbar auch bei Farbsehschwäche, ebenso vom Petrol der Haltestellen und vom Magenta
 * der Fragen. Mehr solche Farben gibt es nicht. Kommt eine doppelt vor, hilft das Kürzel.
 */
export const COLOURS = ['#096dd4', '#843400', '#6818ac', '#008000', '#da1d12'];

/** Was schon auf der Karte liegt, behält seine Farbe. Neues bekommt die am wenigsten benutzte. */
export function withColours(wanted: MapItem[], before: ShownItem[]): ShownItem[] {
  const shown = before.filter((item) => wanted.some((w) => isSame(w, item)));
  const uses = (colour: string) => shown.filter((item) => item.colour === colour).length;
  for (const item of wanted) {
    if (shown.some((other) => isSame(other, item))) continue;
    const free = COLOURS.reduce((a, b) => (uses(b) < uses(a) ? b : a));
    shown.push({ ...item, colour: item.colour ?? free });
  }
  return shown;
}

/** Ortstypen und Verwaltungsebenen, nach denen eine dieser Fragen fragt */
export function askedAbout(choices: Topic[]): MapItem[] {
  const items: MapItem[] = [];
  for (const topic of choices) {
    let item: MapItem;
    if ('place' in topic) item = { kind: 'place', id: topic.place };
    else if ('level' in topic) item = { kind: 'level', id: topic.level };
    else continue;
    if (!items.some((other) => isSame(other, item))) items.push(item);
  }
  return items;
}

type Named = Pick<PlaceTypeInfo, 'id' | 'name'>;

/**
 * Ein oder zwei Buchstaben je Ortstyp, zum Beispiel „M“ für Museum, „Ki“ für Kino und „Kr“ für
 * Krankenhaus. Danach unterscheiden sich auch zwei Typen mit derselben Farbe.
 */
export function shortCodes(types: Named[]): Map<string, string> {
  const initial = ({ name }: Named) => name[0].toUpperCase();
  const rivals = (type: Named) =>
    types.filter((other) => other !== type && initial(other) === initial(type));
  const longest = Math.max(0, ...types.map(({ name }) => name.length));
  const pairs = new Map<string, string>();
  // Am liebsten ein Buchstabe vorn im Namen, den dort kein anderer Name hat.
  for (const mustDiffer of [true, false]) {
    for (let i = 1; i < longest; i++) {
      for (const type of types) {
        const letter = type.name[i] ?? '';
        if (pairs.has(type.id) || !/\p{L}/u.test(letter)) continue;
        if (mustDiffer && rivals(type).some(({ name }) => name[i] === letter)) continue;
        const code = initial(type) + letter.toLowerCase();
        if (![...pairs.values()].includes(code)) pairs.set(type.id, code);
      }
    }
  }
  return new Map(
    types.map((type) => {
      const pair = rivals(type).length > 0 ? pairs.get(type.id) : undefined;
      return [type.id, pair ?? initial(type)];
    }),
  );
}
