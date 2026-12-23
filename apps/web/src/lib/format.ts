import type { Line, Region } from '@app/spiel';

const integer = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const oneDigit = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });

export function formatNumber(value: number): string {
  return integer.format(value);
}

/** Kleine Werte mit einer Nachkommastelle, große ohne */
export function formatKm(value: number, unit = 'km'): string {
  return `${(value < 100 ? oneDigit : integer).format(value)} ${unit}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : day.format(date);
}

export function count(value: number, one: string, many: string): string {
  return `${formatNumber(value)} ${value === 1 ? one : many}`;
}

export function describeSource(source: Region['source']): string {
  const origin = source.kind === 'extract' ? `OSM-Auszug ${source.name}` : source.name;
  return source.dataTime ? `${origin}, Stand ${formatDate(source.dataTime)}` : origin;
}

/** Linienfarbe aus OSM und dazu die Schrift, die sich darauf besser lesen lässt. */
export function lineColours(line: Line): { background: string; color: string } {
  const background = line.colour ?? '#3f5a57';
  const channel = (start: number) => {
    const c = parseInt(background.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Ab hier hat dunkle Schrift den höheren Kontrast als weiße.
  return { background, color: luminance > 0.19 ? '#0b1716' : '#ffffff' };
}

const OSM_TYPES: Record<string, string> = { n: 'node', w: 'way', r: 'relation' };

/** Adresse eines Objekts auf openstreetmap.org, zum Beispiel für „r62518“ */
export function osmUrl(id: string): string {
  return `https://www.openstreetmap.org/${OSM_TYPES[id[0]]}/${id.slice(1)}`;
}
