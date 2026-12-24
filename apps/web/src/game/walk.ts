import { distance, type LonLat } from '@app/spiel';

/** Simulierter Weg im Testmodus. Er hängt nur von der Spieluhr ab, auch im Zeitraffer. */
export interface Walk {
  from: LonLat;
  to: LonLat;
  /** Beginn in Spielzeit */
  since: number;
  /** null: sofort am Ziel */
  speedKmh: number | null;
}

export function positionOn({ from, to, since, speedKmh }: Walk, game: number): LonLat {
  const total = distance(from, to);
  const walked = speedKmh === null ? total : ((game - since) / 3600) * speedKmh;
  if (walked >= total) return to;
  const share = Math.max(0, walked / total);
  return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
}
