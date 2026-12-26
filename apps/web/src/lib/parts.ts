import type { MultiPolygonCoords } from '@app/spiel';

/** Ein Teil des Spielgebiets: ein Ort aus der Suche oder eine gezeichnete Fläche */
export interface AreaPart {
  /** Kennung des Treffers wie „R62518“ oder „gezeichnet-1“ */
  id: string;
  name: string;
  area: MultiPolygonCoords;
}

const DRAWN = 'gezeichnet-';
const MAX_NAME = 80;

const isDrawn = (part: AreaPart) => part.id.startsWith(DRAWN);
/** Die Teile aus der Ortssuche */
export const foundPlaces = (parts: AreaPart[]) => parts.filter((part) => !isDrawn(part));

/** Nimmt einen Teil dazu. Denselben Ort gibt es nur einmal. */
export function withPart(parts: AreaPart[], part: AreaPart): AreaPart[] {
  return [...parts.filter((p) => p.id !== part.id), part];
}

export function withDrawn(parts: AreaPart[], area: MultiPolygonCoords): AreaPart[] {
  const numbers = parts.filter(isDrawn).map((p) => Number(p.id.slice(DRAWN.length)));
  const number = Math.max(0, ...numbers) + 1;
  const name = number === 1 ? 'Gezeichnete Fläche' : `Gezeichnete Fläche ${number}`;
  return withPart(parts, { id: `${DRAWN}${number}`, name, area });
}

/** Vorschlag für den Namen des Gebiets, zum Beispiel „Karlsruhe und Landkreis Karlsruhe“ */
export function nameOfParts(parts: AreaPart[]): string {
  const names = foundPlaces(parts).map((p) => p.name);
  const joined = joinNames(names);
  if (joined.length <= MAX_NAME) return joined;
  const rest = names.length - 1;
  const short = rest > 0 ? `${names[0]} und ${rest} ${rest === 1 ? 'weiteres' : 'weitere'}` : names[0];
  return short.length <= MAX_NAME ? short : `${short.slice(0, MAX_NAME - 1)}…`;
}

export function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`;
}
