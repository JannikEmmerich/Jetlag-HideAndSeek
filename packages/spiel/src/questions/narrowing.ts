import { toVec, vecDistance, type LonLat } from '../geo.ts';
import { evaluate, type AnswerKey, type Asked, type Evaluation, type Outcome } from './evaluate.ts';
import type { World, WorldStation } from './world.ts';

/**
 * Welche Haltestellen kommen nach allen Antworten noch infrage?
 *
 * Weil sich das versteckte Team in seiner Zone bewegt, werden die Flächen der Antworten nie
 * miteinander geschnitten. Eine Haltestelle bleibt möglich, solange ihre Zone jede einzelne
 * Fläche berührt. Gerechnet wird immer neu aus der ganzen Liste, deshalb braucht eine
 * korrigierte Antwort keine Sonderbehandlung.
 */

/** Eine beantwortete Frage */
export interface Clue {
  id: string;
  asked: Asked;
  answer: AnswerKey;
}

export interface Remaining {
  /** Haltestellen, die noch möglich sind */
  stations: string[];
  /** Frage → so viele Haltestellen schließt ihre Antwort für sich genommen aus */
  excluded: Record<string, number>;
  /**
   * Nur wenn keine Haltestelle übrig ist: Fragen, bei denen eine Korrektur wieder welche
   * möglich machen würde, und wie viele. Die beste Spur steht vorn.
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
    const stations: string[] = [];
    const saved = clues.map(() => 0);
    this.world.stations.forEach((station, i) => {
      if (removed.has(station.id)) return;
      const against = verdicts.flatMap((keeps, k) => (keeps[i] ? [] : [k]));
      if (against.length === 0) stations.push(station.id);
      else if (against.length === 1) saved[against[0]]++;
    });
    return {
      stations,
      excluded: Object.fromEntries(
        clues.map(({ id }, k) => [id, verdicts[k].filter((keeps) => !keeps).length]),
      ),
      suspects:
        stations.length > 0
          ? []
          : clues
              .map(({ id }, k) => ({ question: id, stations: saved[k] }))
              .filter((suspect) => suspect.stations > 0)
              .sort((a, b) => b.stations - a.stations),
    };
  }

  /** Was bliebe je nach Antwort übrig? */
  preview(asked: Asked, clues: Clue[], crossedOut: Iterable<string> = []): Preview {
    const possible = new Set(this.remaining(clues, crossedOut).stations);
    const stations = this.world.stations.filter((s) => possible.has(s.id));
    const { own, outcomes } = evaluate(this.world, asked);
    return {
      own,
      answers: outcomes.map((outcome) => ({
        answer: outcome.answer,
        name: outcome.name,
        stations: this.kept(outcome, stations).map((s) => s.id),
      })),
    };
  }

  evaluation({ id, asked }: Pick<Clue, 'id' | 'asked'>): Evaluation {
    let evaluation = this.evaluations.get(id);
    if (!evaluation) this.evaluations.set(id, (evaluation = evaluate(this.world, asked)));
    return evaluation;
  }

  private verdictOf(clue: Clue): boolean[] {
    const key = `${clue.id}/${clue.answer}`;
    let verdict = this.verdicts.get(key);
    if (!verdict) {
      const outcome = this.evaluation(clue).outcomes.find((o) => o.answer === clue.answer);
      // Eine Antwort, mit der sich nichts anfangen lässt, schließt auch nichts aus.
      verdict = this.world.stations.map((s) => outcome?.keeps(s, this.radiusM) ?? true);
      this.verdicts.set(key, verdict);
    }
    return verdict;
  }

  private kept(outcome: Outcome, stations: WorldStation[]): WorldStation[] {
    return stations.filter((station) => outcome.keeps(station, this.radiusM));
  }
}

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
