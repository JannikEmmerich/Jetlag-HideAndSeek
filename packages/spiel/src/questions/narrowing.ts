import { toVec, vecDistance, type LonLat } from '../geo.ts';
import { intersection, zoneTouches, type Area } from './area.ts';
import { evaluate, type AnswerKey, type Asked, type Evaluation } from './evaluate.ts';
import type { World, WorldStation } from './world.ts';

/**
 * Welche Haltestellen kommen nach allen Antworten noch infrage?
 *
 * Weil sich das versteckte Team in seiner Zone bewegt, werden die Flächen der Antworten nicht
 * miteinander geschnitten. Eine Haltestelle bleibt möglich, solange ihre Zone jede einzelne
 * Fläche berührt. Nur in der Endphase bleibt das Team an einem Ort. Deshalb muss es in der Zone
 * einen Punkt geben, an dem alle Antworten aus der Endphase zugleich stimmen.
 *
 * Gerechnet wird immer neu aus der ganzen Liste, deshalb braucht eine korrigierte Antwort
 * keine Sonderbehandlung.
 */

/** Eine beantwortete Frage */
export interface Clue {
  id: string;
  asked: Asked;
  answer: AnswerKey;
  /** In der Endphase beantwortet */
  endgame: boolean;
}

export interface Remaining {
  /** Haltestellen, die noch möglich sind */
  stations: string[];
  /** Frage → so viele Haltestellen schließt ihre Antwort für sich genommen aus */
  excluded: Record<string, number>;
  /**
   * Die Antworten aus der Endphase widersprechen sich: In keiner Zone gibt es einen Punkt, an
   * dem alle stimmen. Statt alles auszuschließen, zählt dann jede wieder für sich.
   */
  contradiction: boolean;
  /**
   * Nur bei einem Widerspruch, oder wenn keine Haltestelle übrig ist: Fragen, bei denen eine
   * Korrektur das ändern würde, und wie viele Haltestellen dann möglich wären. Die beste Spur
   * steht vorn.
   */
  suspects: { question: string; stations: number }[];
}

export interface Preview {
  own: Evaluation['own'];
  /** Leer: Es gibt keinen passenden Ort, die Frage würde nichts ausschließen. */
  answers: {
    answer: AnswerKey;
    name: string | null;
    /** Haltestellen, die nach dieser Antwort noch möglich wären */
    stations: string[];
  }[];
}

export interface Suggestion {
  answer: AnswerKey;
  /** Weitere Antworten, die auch stimmen könnten, weil die Ortung ungenau ist */
  alternatives: AnswerKey[];
  /** Meter bis dorthin, wo eine andere Antwort stimmt. null: Es zählt nur die Haltestelle. */
  marginM: number | null;
}

export class Narrowing {
  private readonly world: World;
  private readonly radiusM: number;
  // Nachgeschlagen wird mit dem Inhalt der Frage, denn q1 heißt in jeder Runde eine andere.
  private readonly evaluations = new Map<string, Evaluation>();
  /** Frage und Antwort → je Haltestelle, ob sie möglich bleibt */
  private readonly verdicts = new Map<string, boolean[]>();

  constructor(world: World, radiusM: number) {
    this.world = world;
    this.radiusM = radiusM;
  }

  /** `crossedOut`: Haltestellen, die die Suchenden von Hand ausgeschlossen haben */
  remaining(clues: Clue[], crossedOut: Iterable<string> = []): Remaining {
    const removed = new Set(crossedOut);
    const verdicts = clues.map((clue) => this.verdictOf(clue));
    /** Haltestellen, gegen die höchstens eine Antwort spricht, und welche das ist */
    const close: { station: WorldStation; against: Clue | null }[] = [];
    this.world.stations.forEach((station, i) => {
      if (removed.has(station.id)) return;
      const against = clues.filter((_, k) => !verdicts[k][i]);
      if (against.length < 2) close.push({ station, against: against[0] ?? null });
    });
    const each = close.filter((c) => !c.against).map((c) => c.station);
    const all = this.touchingAll(this.endgameAreas(clues), each);
    const contradiction = each.length > 0 && all.length === 0;

    /** So viele Haltestellen wären möglich, wenn diese Antwort nicht zählte. */
    const without = (clue: Clue): number => {
      const rest = clues.filter((c) => c !== clue);
      const possible = close.filter((c) => !c.against || c.against === clue).map((c) => c.station);
      return this.touchingAll(this.endgameAreas(rest), possible).length;
    };
    return {
      stations: (contradiction ? each : all).map((s) => s.id),
      excluded: Object.fromEntries(
        clues.map(({ id }, k) => [id, verdicts[k].filter((keeps) => !keeps).length]),
      ),
      contradiction,
      suspects:
        all.length > 0
          ? []
          : clues
              .map((clue) => ({ question: clue.id, stations: without(clue) }))
              .filter((suspect) => suspect.stations > 0)
              .sort((a, b) => b.stations - a.stations),
    };
  }

  /** Was bliebe je nach Antwort übrig? `endgame`: Kommt sie in der Endphase? */
  preview(
    asked: Asked,
    clues: Clue[],
    crossedOut: Iterable<string> = [],
    endgame = false,
  ): Preview {
    const before = this.remaining(clues, crossedOut);
    const possible = new Set(before.stations);
    const stations = this.world.stations.filter((s) => possible.has(s.id));
    // Bei einem Widerspruch zählt jede Antwort für sich, auch die neue.
    const together = endgame && !before.contradiction ? this.endgameAreas(clues) : [];
    const { own, outcomes } = evaluate(this.world, asked);
    return {
      own,
      answers: outcomes.map(({ answer, name, area, keeps }) => {
        const kept = stations.filter((station) => keeps(station, this.radiusM));
        const areas = area && together.length > 0 ? [...together, area] : [];
        return { answer, name, stations: this.touchingAll(areas, kept).map((s) => s.id) };
      }),
    };
  }

  /**
   * Fragen, deren Antwort diese Haltestelle für sich genommen ausschließt. Tut das keine, sind
   * es die Antworten aus der Endphase, die dort nur zusammen nicht passen.
   */
  against(clues: Clue[], station: string): string[] {
    const i = this.world.stations.findIndex((s) => s.id === station);
    if (i === -1) return [];
    const alone = clues.filter((clue) => !this.verdictOf(clue)[i]);
    if (alone.length > 0) return alone.map((clue) => clue.id);
    const fits = this.touchingAll(this.endgameAreas(clues), [this.world.stations[i]]).length > 0;
    return fits ? [] : clues.filter((clue) => clue.endgame).map((clue) => clue.id);
  }

  /** Die erlaubten Flächen der Endphase. Sie dürfen miteinander geschnitten werden. */
  endgameAreas(clues: Clue[]): Area[] {
    return this.areasOf(clues.filter((clue) => clue.endgame));
  }

  /** Flächen, von denen die Zone einer möglichen Haltestelle jede einzelne berührt */
  areasToTouch(clues: Clue[], crossedOut: Iterable<string> = []): Area[] {
    const { contradiction } = this.remaining(clues, crossedOut);
    const together = contradiction ? [] : this.endgameAreas(clues);
    if (together.length < 2) return this.areasOf(clues);
    return [...this.areasOf(clues.filter((clue) => !clue.endgame)), intersection(together)];
  }

  /** Antworten ohne Fläche fehlen darin. */
  private areasOf(clues: Clue[]): Area[] {
    return clues.flatMap(({ asked, answer }) => {
      const area = this.evaluation(asked).outcomes.find((o) => o.answer === answer)?.area;
      return area ? [area] : [];
    });
  }

  /** Haltestellen, in deren Zone alle Flächen zugleich einen Punkt gemeinsam haben */
  private touchingAll(areas: Area[], stations: WorldStation[]): WorldStation[] {
    // Ob die Zone eine einzelne Fläche berührt, ist schon geklärt.
    if (areas.length < 2) return stations;
    const together = intersection(areas);
    return stations.filter((s) => zoneTouches(together, s.point, this.radiusM));
  }

  evaluation(asked: Asked): Evaluation {
    const key = keyOf(asked);
    let evaluation = this.evaluations.get(key);
    if (!evaluation) this.evaluations.set(key, (evaluation = evaluate(this.world, asked)));
    return evaluation;
  }

  private verdictOf({ asked, answer }: Clue): boolean[] {
    const key = `${answer} ${keyOf(asked)}`;
    let verdict = this.verdicts.get(key);
    if (!verdict) {
      const outcome = this.evaluation(asked).outcomes.find((o) => o.answer === answer);
      // Eine Antwort, mit der sich nichts anfangen lässt, schließt auch nichts aus.
      verdict = this.world.stations.map((s) => outcome?.keeps(s, this.radiusM) ?? true);
      this.verdicts.set(key, verdict);
    }
    return verdict;
  }
}

const keyOf = ({ topic, at, from }: Asked) => JSON.stringify([topic, at, from]);

/** Welche Antwort stimmt an diesem Standort? null: Die Frage braucht einen Menschen. */
export function suggest(
  { outcomes }: Evaluation,
  at: LonLat,
  accuracyM: number,
  station: WorldStation | undefined,
): Suggestion | null {
  const here = toVec(at);
  const margins = outcomes.flatMap(({ answer, area }) =>
    area ? [{ answer, margin: area.margin(here) }] : [],
  );
  if (margins.length === 0) {
    const answer = station && outcomes.find((o) => o.keeps(station, 0))?.answer;
    return answer ? { answer, alternatives: [], marginM: null } : null;
  }
  const best = margins.reduce((a, b) => (b.margin > a.margin ? b : a));
  return {
    answer: best.answer,
    alternatives: margins
      .filter((m) => m !== best && m.margin > -accuracyM)
      .sort((a, b) => b.margin - a.margin)
      .map((m) => m.answer),
    marginM: best.margin,
  };
}

/** So viele Meter steht jemand außerhalb der eigenen Zone, sonst 0 */
export function metersOutside(at: LonLat, station: { position: LonLat }, radiusM: number): number {
  return Math.max(0, vecDistance(toVec(at), toVec(station.position)) - radiusM);
}
