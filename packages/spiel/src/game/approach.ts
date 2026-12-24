import { distance, type LonLat } from '../geo.ts';

/**
 * Der Hinweis auf die Endphase: Sind die Suchenden in der Zone und zu Fuß unterwegs? Das weiß
 * nur der Server, denn er kennt die Haltestelle und die Standorte der Suchenden.
 */

/** Ein Standort einer suchenden Person */
export interface Sample {
  /** Auf der Uhr des Servers */
  at: number;
  /** Stand der Spieluhr dabei */
  game: number;
  position: LonLat;
}

/** Die letzten Standorte einer Person, der neueste zuletzt */
export type Track = readonly Sample[];

export interface Approach {
  /** Alle mit aktuellem Standort sind lange genug in der Zone und langsam unterwegs. */
  ready: boolean;
  /** null: Das versteckte Team soll nicht sehen, wo die Suchenden sind. */
  count: {
    inside: number;
    /** Suchende mit aktuellem Standort */
    total: number;
    /** Suchende ohne aktuellen Standort */
    unknown: number;
  } | null;
}

/** Älter darf ein Standort nicht sein, damit er noch zählt. */
export const CURRENT_MS = 60_000;
/** So lange müssen sie in der Zone sein, in Spielzeit. Kürzer da ist auch, wer nur durchfährt. */
export const SETTLED_MS = 90_000;
/** 9 km/h. So schnell ist zu Fuß kaum jemand unterwegs. */
const SLOW_MPS = 2.5;
/** Über kürzere Zeit gemessen täuscht schon die ungenaue Ortung Tempo vor. In Spielzeit. */
const SPEED_OVER_MS = 30_000;
/** Dichter müssen die Standorte nicht liegen, in Spielzeit. */
const SPACING_MS = 2_000;

/** Hängt einen neuen Standort an und lässt weg, was für den Hinweis nicht mehr zählt. */
export function extendTrack(track: Track, sample: Sample): Track {
  const [previous, last] = track.slice(-2);
  const tight = last && last.game - previous.game < SPACING_MS;
  const longer = [...(tight ? track.slice(0, -1) : track), sample];
  return longer.slice(Math.max(0, startOf(longer)));
}

export function approachOf(
  seekers: readonly Track[],
  zone: { centre: LonLat; radiusM: number },
  now: number,
): Approach {
  const inZone = ({ position }: Sample) => distance(position, zone.centre) <= zone.radiusM;
  const known = seekers.filter((track) => track.length > 0 && now - track.at(-1)!.at <= CURRENT_MS);
  return {
    ready: known.length > 0 && known.every((track) => isSettled(track, inZone)),
    count: {
      inside: known.filter((track) => inZone(track.at(-1)!)).length,
      total: known.length,
      unknown: seekers.length - known.length,
    },
  };
}

/** Der letzte Standort, der mindestens 90 Sekunden älter ist als der neueste, sonst -1 */
function startOf(track: Track): number {
  const newest = track.at(-1)!;
  return track.findLastIndex((s) => newest.game - s.game >= SETTLED_MS);
}

function isSettled(track: Track, inZone: (sample: Sample) => boolean): boolean {
  const start = startOf(track);
  if (start === -1) return false;
  const recent = track.slice(start);
  return recent.every((sample, i) => {
    if (!inZone(sample)) return false;
    // Im Zeitraffer vergeht zwischen zwei Standorten viel Spielzeit, bei Pause gar keine.
    const next = recent[i + 1];
    if (next && Math.min(next.at - sample.at, next.game - sample.game) > CURRENT_MS) return false;
    const later = recent.find((s) => s.game - sample.game >= SPEED_OVER_MS);
    if (!later) return true;
    const seconds = (later.game - sample.game) / 1000;
    return distance(sample.position, later.position) < SLOW_MPS * seconds;
  });
}
