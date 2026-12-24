import { TEAM_COLOURS, type Line, type LonLat, type Region, type Team } from '@app/spiel';

const integer = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const oneDigit = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });
const time = new Intl.DateTimeFormat('de-DE', { timeStyle: 'short' });

export function formatNumber(value: number): string {
  return integer.format(value);
}

/** Geschütztes Leerzeichen: Zwischen Zahl und Einheit bricht die Zeile nicht um. */
const NBSP = '\u00a0';

/** Kleine Werte mit einer Nachkommastelle, große ohne */
export function formatKm(value: number, unit = 'km'): string {
  return `${(value < 100 ? oneDigit : integer).format(value)}${NBSP}${unit}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : day.format(date);
}

/** Tag und Uhrzeit, zum Beispiel „24.12.2026 um 18:05 Uhr“ */
export function formatMoment(ms: number): string {
  return `${day.format(ms)} um ${time.format(ms)} Uhr`;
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

/** Dauer als „23:41“ oder „1:05:09“ */
export function formatDuration(ms: number, round: (value: number) => number = Math.floor): string {
  const total = Math.max(0, round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** Alter in Worten, zum Beispiel „vor 40 s“ */
export function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 5) return 'gerade eben';
  if (seconds < 90) return `vor ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `vor ${minutes} min` : `vor ${Math.round(minutes / 60)} h`;
}

/** Entfernung in Metern oder ab einem Kilometer in Kilometern */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${formatNumber(meters < 100 ? meters : Math.round(meters / 10) * 10)}${NBSP}m`;
  return formatKm(meters / 1000);
}

const DIRECTIONS = [
  'nördlich',
  'nordöstlich',
  'östlich',
  'südöstlich',
  'südlich',
  'südwestlich',
  'westlich',
  'nordwestlich',
];

/** Himmelsrichtung von `from` aus gesehen, in Worten */
export function formatDirection(from: LonLat, to: LonLat): string {
  const east = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180);
  const north = to[1] - from[1];
  return DIRECTIONS[(Math.round(Math.atan2(east, north) / (Math.PI / 4)) + 8) % 8];
}

/** Der Spielcode in zwei Hälften, so liest er sich leichter vor. */
export function formatCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export function teamColour(team: Pick<Team, 'colour'>): string {
  return TEAM_COLOURS[team.colour].hex;
}
