import { expandBbox, toVec, vecDistance, type Bbox, type Vec3 } from '../geo.ts';
import { zoneTouches, type Area, type Margin } from './area.ts';
import { drawArea, sketchBorder, type Drawing } from './drawing.ts';
import { Nearest } from './nearest.ts';

/**
 * Zeichnet, wo nach allen Antworten zusammen keine Haltestelle mehr möglich ist.
 *
 * Was die einzelnen Antworten ausschließen, darf man dafür nicht einfach übereinanderlegen.
 * Das versteckte Team bewegt sich, also muss seine Zone jede erlaubte Fläche nur für sich
 * berühren. Eine Antwort schließt eine Stelle deshalb erst aus, wenn von dort bis zu ihrer
 * Fläche mehr als ein Zonenradius fehlt. Erst diese kleineren Flächen kommen zusammen.
 */
export function drawExclusions(allowed: Area[], radiusM: number, window: Bbox): Drawing {
  const margins: Margin[] = allowed
    .filter(({ near }) => !near)
    .map(({ margin }) => (p) => -margin(p) - radiusM);
  // Bei den übrigen kann der Rand weiter weg sein, als `margin` sagt. Gesucht wird er nur dort,
  // wo die anderen Antworten noch etwas übrig lassen.
  for (const area of allowed) {
    if (!area.near) continue;
    const { margin } = area;
    const others = highest([...margins]);
    const open: Margin = (p) => {
      const rest = 2 * radiusM - others(p);
      return rest < -radiusM ? rest : Math.min(margin(p), rest);
    };
    const { points, reachM } = sketchBorder(open, expandBbox(window, radiusM), radiusM / 10);
    // Vor einer spitzen Ecke reicht die Skizze sonst weit über die Fläche hinaus.
    const real = points.filter((p) => zoneTouches(area, toVec(p), reachM));
    const border = new Nearest([real], (all) => all.map((p) => [p]));
    margins.push((p) => {
      const outside = -margin(p);
      const unsure = outside > 0 && outside < 2 * radiusM;
      return (unsure ? Math.max(outside, border.distance(p) - reachM) : outside) - radiusM;
    });
  }
  return drawArea(highest(margins), window);
}

/**
 * Der größte aller Werte. Jeder ändert sich pro Meter um höchstens einen Meter. Wer beim
 * letzten Mal weit zurücklag, kann ein paar Meter weiter also nicht vorn sein. So muss man
 * an den meisten Stellen nur einen oder zwei ausrechnen.
 */
function highest(margins: Margin[]): Margin {
  const last = margins.map((margin) => ({ margin, at: null as Vec3 | null, value: 0 }));
  return (p) => {
    let most = -Infinity;
    let winner = 0;
    for (let i = 0; i < last.length; i++) {
      const known = last[i];
      if (known.at && known.value + vecDistance(known.at, p) <= most) continue;
      known.at = p;
      known.value = known.margin(p);
      if (known.value <= most) continue;
      most = known.value;
      winner = i;
    }
    // Wer eben vorn lag, liegt es nebenan meist auch. Dann entfallen die anderen.
    if (winner > 0) [last[0], last[winner]] = [last[winner], last[0]];
    return most;
  };
}
