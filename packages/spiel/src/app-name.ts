/** Der einzige Ort, an dem der Name der App steht. */
export const APP_NAME = 'Abgetaucht';

/** So meldet sich die App bei Nominatim und Overpass, wenn nichts anderes eingestellt ist. */
export const DEFAULT_USER_AGENT = `${asciiOnly(APP_NAME)}/0.1 (private hide-and-seek companion app)`;

/** Kopfzeilen von HTTP dürfen nur einfache Zeichen enthalten. */
function asciiOnly(text: string): string {
  return text.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
}

/** Name für Dateien und Adressen: aus „Groß-Gerau (Süd)“ wird „gross-gerau-sued“. */
export function slug(text: string): string {
  const plain = text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return plain || 'gebiet';
}
