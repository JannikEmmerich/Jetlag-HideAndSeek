import {
  activeCourses,
  activeLineIds,
  activePlaces,
  bboxOf,
  bboxOfArea,
  choicesOf,
  closeTo,
  cluesOf,
  distance,
  drawArea,
  drawExclusions,
  editedTransit,
  evaluate,
  everythingBut,
  expandBbox,
  lowestMargin,
  metersOutside,
  Narrowing,
  Nearest,
  QUESTION_KINDS,
  suggest,
  toVec,
  World,
  type ActiveStation,
  type AdminLevelInfo,
  type AnswerKey,
  type Asked,
  type Bbox,
  type Drawing,
  type Evaluation,
  type KnownQuestion,
  type Line,
  type LonLat,
  type MultiPolygonCoords,
  type PlaceTypeInfo,
  type Preview,
  type QuestionSettings,
  type Region,
  type RegionEdits,
  type Remaining,
  type Site,
  type Suggestion,
  type Topic,
} from '@app/spiel';

/** Was die Seite vom Gebiet braucht. Alles andere bleibt im Worker. */
export interface BoardInfo {
  area: MultiPolygonCoords;
  stations: ActiveStation[];
  lines: Line[];
  /** Nur Ortstypen, von denen es hier etwas gibt */
  placeTypes: PlaceTypeInfo[];
  adminLevels: Pick<AdminLevelInfo, 'id' | 'name'>[];
}

/** Was neben einer Frage steht und nur mit den Gebietsdaten zu wissen ist */
export interface Facts {
  own: Evaluation['own'];
  answers: { answer: AnswerKey; name: string | null }[];
  /** Orte, um die es geht: der nächste oder alle, die zur Wahl stehen */
  places: Pick<Site, 'id' | 'name' | 'position'>[];
}

export interface Overview {
  /** Frage → was dazu bekannt ist */
  facts: Record<string, Facts>;
  /**
   * `byHand`: So viele Haltestellen passen zu allen Antworten und sind nur von Hand
   * ausgeschlossen. null: gehört nicht zur eigenen Rolle
   */
  remaining: (Remaining & { byHand: number }) | null;
}

/** Vorschlag für eine Antwort und was am eigenen Standort dahintersteckt */
export interface Hint extends Suggestion {
  /** Der eigene nächste Ort oder das eigene Gebiet */
  here: Evaluation['own'];
  /** So weit steht jemand außerhalb der eigenen Zone. */
  outsideM: number;
}

/** So weit reicht eine gezeichnete Fläche über das Gebiet hinaus, gemessen an dessen Größe. */
const DRAWING_MARGIN = 0.25;

/** Das Gebiet samt allem, was sich daraus ausrechnen lässt. Läuft im Worker. */
export class Board {
  private readonly region: Region;
  private readonly edits: RegionEdits;
  private readonly world: World;
  private readonly window: Bbox;
  private narrowing: { radiusM: number; value: Narrowing } | null = null;
  /** Die letzte Zeichnung, damit sie nach dem Ausblenden sofort wieder da ist */
  private exclusions: { key: string; value: Drawing } | null = null;

  constructor(region: Region, edits: RegionEdits) {
    this.region = region;
    this.edits = edits;
    this.world = new World(region, edits);
    const [west, south, east, north] = bboxOfArea(region.area);
    const sizeM = distance([west, south], [east, north]);
    this.window = expandBbox([west, south, east, north], DRAWING_MARGIN * sizeM);
  }

  info(): BoardInfo {
    const { region, edits, world } = this;
    const active = activeLineIds(region, edits);
    const present = new Set(
      [...activePlaces(region, edits), ...activeCourses(region, edits)].map((p) => p.type),
    );
    return {
      area: region.area,
      stations: world.stations.map(({ point: _, ...station }) => station),
      lines: editedTransit(region, edits).lines.filter((line) => active.has(line.id)),
      placeTypes: [...world.placeTypes.values()].filter((type) => present.has(type.id)),
      adminLevels: [...world.adminLevels.values()].map(({ id, name }) => ({ id, name })),
    };
  }

  /** Alle Fragen, die ohne weitere Angaben zur Wahl stehen */
  choices(questions: QuestionSettings): Topic[] {
    return QUESTION_KINDS.flatMap((kind) => choicesOf(kind, questions, this.world));
  }

  /**
   * `crossedOut`: von Hand ausgeschlossen. null: Die Eingrenzung ist nicht gefragt.
   * `revealed`: Von dort ist das versteckte Team weggezogen.
   */
  overview(
    radiusM: number,
    questions: KnownQuestion[],
    crossedOut: string[] | null,
    revealed: string[] = [],
  ): Overview {
    const narrowing = this.narrowingOf(radiusM);
    const facts = questions.map(({ id, topic, at, from }): [string, Facts] => {
      const asked = { topic, at, from };
      const { own, outcomes } = narrowing.evaluation(asked);
      const answers = outcomes.map(({ answer, name }) => ({ answer, name }));
      return [id, { own, answers, places: this.placesOf(asked, answers) }];
    });
    const clues = cluesOf(questions);
    const byHand = new Set(crossedOut);
    return {
      facts: Object.fromEntries(facts),
      remaining: crossedOut && {
        ...narrowing.remaining(clues, [...revealed, ...crossedOut]),
        byHand: narrowing.remaining(clues, revealed).stations.filter((id) => byHand.has(id)).length,
      },
    };
  }

  /** Fragen, wegen derer eine Haltestelle nicht mehr möglich ist */
  against(radiusM: number, questions: KnownQuestion[], station: string): string[] {
    return this.narrowingOf(radiusM).against(cluesOf(questions), station);
  }

  /** `excluded`: aufgedeckt oder von Hand ausgeschlossen */
  preview(
    radiusM: number,
    asked: Asked,
    questions: KnownQuestion[],
    excluded: string[],
    endgame: boolean,
  ): Preview & Pick<Facts, 'places'> {
    const narrowing = this.narrowingOf(radiusM);
    const preview = narrowing.preview(asked, cluesOf(questions), excluded, endgame);
    return { ...preview, places: this.placesOf(asked, preview.answers) };
  }

  /**
   * Wo das versteckte Team in der Endphase noch stehen kann: in einer möglichen Zone und dort,
   * wo alle Antworten aus der Endphase zugleich stimmen. null: Dazu lässt sich nichts sagen.
   */
  endgameArea(radiusM: number, questions: KnownQuestion[], excluded: string[]): Drawing | null {
    const narrowing = this.narrowingOf(radiusM);
    const clues = cluesOf(questions);
    const areas = narrowing.endgameAreas(clues);
    if (areas.length === 0) return null;
    const { stations, contradiction } = narrowing.remaining(clues, excluded);
    if (contradiction || stations.length === 0) return null;
    const centres = stations.map((id) => this.world.station(id)!.position);
    const zones = closeTo(new Nearest(centres, (centre) => [[centre]]), radiusM);
    const margins = [...areas, zones].map((area) => area.margin);
    const window = expandBbox(bboxOf(centres), 1.1 * radiusM);
    return drawArea((p) => lowestMargin(margins, p), window);
  }

  /** null: Das kann nur ein Mensch beantworten, oder der Standort fehlt. */
  hint(
    radiusM: number,
    asked: Asked,
    me: { position: LonLat; accuracyM: number | null } | null,
    station: string | null,
  ): Hint | null {
    const evaluation = this.narrowingOf(radiusM).evaluation(asked);
    const chosen = station === null ? undefined : this.world.station(station);
    // Bei Linien zählt nur die Haltestelle, dafür braucht es keinen Standort.
    const position = evaluation.outcomes.some((o) => o.area) ? me?.position : (me?.position ?? asked.at);
    if (!position) return null;
    const suggestion = suggest(evaluation, position, me?.accuracyM ?? 0, chosen);
    return (
      suggestion && {
        ...suggestion,
        here: evaluate(this.world, { ...asked, at: position }).own,
        outsideM: me && chosen ? metersOutside(me.position, chosen, radiusM) : 0,
      }
    );
  }

  /** Die Fläche, die eine Antwort ausschließt. null: Sie hängt nur an der Haltestelle. */
  excluded({ topic, at, from }: Asked, answer: AnswerKey): Drawing | null {
    if (topic.kind === 'match' && 'level' in topic) {
      // Diese Fläche ist schon ein Polygon, genauer geht es nicht.
      const here = toVec(at);
      const own = this.world.districts(topic.level).find((d) => d.contains(here));
      if (!own) return null;
      return { area: answer === 'yes' ? everythingBut(own.area) : own.area, lines: own.area.flat() };
    }
    const { outcomes } = evaluate(this.world, { topic, at, from });
    const area = outcomes.find((o) => o.answer === answer)?.area;
    return area ? drawArea((p) => -area.margin(p), this.window) : null;
  }

  /**
   * Wo nach allen Antworten zusammen keine Haltestelle mehr möglich ist. Bei Fragen nach
   * Linien zählt nicht der Ort, sie fehlen darin.
   */
  excludedByAll(radiusM: number, questions: KnownQuestion[]): Drawing {
    const clues = cluesOf(questions);
    const key = JSON.stringify([radiusM, clues]);
    if (this.exclusions?.key !== key) {
      const narrowing = this.narrowingOf(radiusM);
      const allowed = clues.flatMap(({ asked, answer }) => {
        const area = narrowing.evaluation(asked).outcomes.find((o) => o.answer === answer)?.area;
        return area ? [area] : [];
      });
      this.exclusions = { key, value: drawExclusions(allowed, radiusM, this.window) };
    }
    return this.exclusions.value;
  }

  private placesOf({ topic, at }: Asked, answers: { answer: AnswerKey }[]): Facts['places'] {
    if (!('place' in topic)) return [];
    const sites = this.world.sites(topic.place);
    const nearest = topic.kind === 'tentacle' ? null : sites.find(toVec(at));
    const named = new Set(answers.map(({ answer }) => answer));
    const places = nearest ? [nearest.value] : sites.values.filter((site) => named.has(site.id));
    return places.map(({ id, name, position }) => ({ id, name, position }));
  }

  private narrowingOf(radiusM: number): Narrowing {
    if (this.narrowing?.radiusM !== radiusM) {
      this.narrowing = { radiusM, value: new Narrowing(this.world, radiusM) };
    }
    return this.narrowing.value;
  }
}
