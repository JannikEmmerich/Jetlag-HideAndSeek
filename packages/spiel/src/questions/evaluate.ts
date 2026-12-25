import { toVec, type LonLat, type Vec3 } from '../geo.ts';
import {
  beyond,
  cellOf,
  closerTo,
  closeTo,
  farFrom,
  outsideCellOf,
  within,
  zoneTouches,
  type Area,
} from './area.ts';
import type { Found, Nearest } from './nearest.ts';
import type { PreselectingTopic, Topic } from './topic.ts';
import type { District, World, WorldStation } from './world.ts';

/** Eine Frage samt Standort. Mehr braucht kein Gerät, um sie auszuwerten. */
export interface Asked {
  topic: Topic;
  /** Wo die fragende Person im Moment der Frage war */
  at: LonLat;
  /** Wo die Fahrt begann, nur bei „wärmer oder kälter“ */
  from: LonLat | null;
}

/** 'yes', 'no', 'outside' oder die Kennung des genannten Orts. „Wärmer“ ist 'yes'. */
export type AnswerKey = string;

export interface Outcome {
  answer: AnswerKey;
  /** Name des genannten Orts */
  name: string | null;
  /** Wo diese Antwort stimmt. null: Es kommt nur auf die Haltestelle an. */
  area: Area | null;
  /** Bleibt die Haltestelle möglich, wenn die Antwort so lautet? */
  keeps(station: WorldStation, radiusM: number): boolean;
}

/** Womit sich vergleichen lässt: ein Ort, eine Gemeinde oder die nächste Grenze */
export interface Landmark {
  /** null: eine Grenze, von ihr zählt nur der Abstand */
  id: string | null;
  name: string | null;
  distanceM: number;
}

export interface Evaluation {
  /**
   * Womit verglichen wird: der nächste Ort oder das Gebiet der fragenden Person.
   * `ignored`: Namen von allem, was ihr näher liegt als der Ort, den sie von Hand gewählt hat.
   * Das zählt bei dieser Frage nicht, auch nicht für die Gegenseite.
   */
  own: (Landmark & { ignored: (string | null)[] }) | null;
  /** Womit jemand an einer anderen Stelle vergleichen muss */
  landmarkAt(p: LonLat): Landmark | null;
  /** Alle möglichen Antworten. Leer, wenn es keinen passenden Ort gibt. */
  outcomes: Outcome[];
}

const NOTHING: Evaluation = { own: null, landmarkAt: () => null, outcomes: [] };

/** Rechnet aus, was jede mögliche Antwort bedeuten würde. */
export function evaluate(world: World, { topic, at, from }: Asked): Evaluation {
  const here = toVec(at);
  switch (topic.kind) {
    case 'match':
      if ('place' in topic) return samePlace(world, topic.place, here, topic.own);
      if ('level' in topic) return sameDistrict(world, topic.level, here, topic.own);
      return sameLine(world, topic.line, topic.variant);

    case 'measure':
      return 'place' in topic
        ? closerToPlace(world, topic.place, here, topic.own)
        : closerToBorder(world, topic.level, here);

    case 'radar':
      return {
        ...NOTHING,
        outcomes: yesOrNo(within(here, topic.radiusM), beyond(here, topic.radiusM)),
      };

    case 'thermometer': {
      if (!from) return NOTHING;
      const start = toVec(from);
      return { ...NOTHING, outcomes: yesOrNo(closerTo(here, start), closerTo(start, here)) };
    }

    case 'tentacle': {
      const circle = within(here, topic.radiusM);
      const sites = world.sites(topic.place).values.filter((s) => circle.margin(s.point) >= 0);
      if (sites.length === 0) return NOTHING;
      return {
        ...NOTHING,
        outcomes: [
          ...sites.map((site) => {
            const others = sites.filter((s) => s !== site).map((s) => s.point);
            return inArea(site.id, cellOf(site.point, others, circle), site.name);
          }),
          inArea('outside', beyond(here, topic.radiusM)),
        ],
      };
    }

    // Diese Antworten liest ein Mensch. Haltestellen schließt ihr danach von Hand aus.
    case 'photo':
    case 'free':
      return NOTHING;
  }
}

/** Ein Ort oder ein Gebiet. Anders als eine Grenze hat es immer eine Kennung. */
export type OwnOption = Landmark & { id: string };

/**
 * Alles, was die fragende Person statt der Vorauswahl nehmen kann, das Nächste zuerst. Der
 * Abstand ist 0, wenn sie in dem Gebiet steht.
 */
export function landmarksAt(world: World, topic: PreselectingTopic, at: LonLat): OwnOption[] {
  const here = toVec(at);
  if ('place' in topic) return world.places(topic.place).ranked(here).map(landmark);
  const districts = world.borders(topic.level).ranked(here).map((found) => ({
    ...landmark(found),
    distanceM: found.value.contains(here) ? 0 : found.distanceM,
  }));
  return districts.sort((a, b) => a.distanceM - b.distanceM);
}

const landmark = ({ value, distanceM }: Found<{ id: string; name: string | null }>): OwnOption => ({
  id: value.id,
  name: value.name,
  distanceM,
});

/** Der eigene Ort, der nächste oder der gewählte, und alle Orte, die dann noch zählen */
function compare<T extends { id: string; name: string | null }>(
  places: Nearest<T>,
  here: Vec3,
  chosen: string | undefined,
) {
  const ranked = chosen === undefined ? [] : places.ranked(here);
  const found =
    chosen === undefined ? places.find(here) : ranked.find((r) => r.value.id === chosen);
  if (!found) return null;
  const ignored = ranked.filter((r) => r.distanceM < found.distanceM).map((r) => r.value);
  const counting = ignored.length > 0 ? places.without(new Set(ignored)) : places;
  return {
    place: found.value,
    counting,
    own: { ...landmark(found), ignored: ignored.map((place) => place.name) },
    landmarkAt: (p: LonLat) => {
      const nearest = counting.find(toVec(p));
      return nearest && landmark(nearest);
    },
  };
}

function samePlace(world: World, type: string, here: Vec3, chosen?: string): Evaluation {
  const compared = compare(world.sites(type), here, chosen);
  if (!compared) return NOTHING;
  const { place, counting, own, landmarkAt } = compared;
  const others = counting.values.filter((s) => s.id !== place.id).map((s) => s.point);
  return {
    own,
    landmarkAt,
    outcomes: yesOrNo(cellOf(place.point, others), outsideCellOf(place.point, others)),
  };
}

function closerToPlace(world: World, type: string, here: Vec3, chosen?: string): Evaluation {
  const compared = compare(world.places(type), here, chosen);
  if (!compared) return NOTHING;
  const { counting, own, landmarkAt } = compared;
  return { own, landmarkAt, outcomes: closerOrNot(counting, own.distanceM) };
}

function closerToBorder(world: World, level: string, here: Vec3): Evaluation {
  const borders = world.borders(level);
  const borderAt = (p: Vec3) => {
    const found = borders.find(p);
    return found && { id: null, name: null, distanceM: found.distanceM };
  };
  const own = borderAt(here);
  if (!own) return NOTHING;
  return {
    own: { ...own, ignored: [] },
    landmarkAt: (p) => borderAt(toVec(p)),
    outcomes: closerOrNot(borders, own.distanceM),
  };
}

const closerOrNot = (targets: Nearest<unknown>, distanceM: number) =>
  yesOrNo(closeTo(targets, distanceM), farFrom(targets, distanceM));

function sameDistrict(world: World, level: string, here: Vec3, chosen?: string): Evaluation {
  const districts = world.districts(level);
  const districtAt = (p: Vec3) => districts.find((d) => d.contains(p));
  const district =
    chosen === undefined ? districtAt(here) : districts.find((d) => d.id === chosen);
  if (!district) return NOTHING;
  const inside = depthIn(world, level, district);
  return {
    own: {
      ...landmark({ value: district, distanceM: Math.max(0, -inside(here)) }),
      ignored: [],
    },
    landmarkAt: (p) => {
      const value = districtAt(toVec(p));
      return value ? landmark({ value, distanceM: 0 }) : null;
    },
    outcomes: yesOrNo({ margin: inside }, { margin: (p) => -inside(p) }),
  };
}

/** Meter bis zur Grenze, außerhalb negativ */
function depthIn(world: World, level: string, district: District) {
  const border = world.border(level, district);
  return (p: Vec3) => (district.contains(p) ? 1 : -1) * border.distance(p);
}

function sameLine(world: World, id: string, variant: string): Evaluation {
  const stations = world.line(id)?.variants.find((v) => v.id === variant)?.stations;
  if (!stations) return NOTHING;
  const served = new Set(stations);
  const only = (answer: AnswerKey, keeps: Outcome['keeps']) => ({
    answer,
    name: null,
    area: null,
    keeps,
  });
  return {
    ...NOTHING,
    outcomes: [
      only('yes', (station) => served.has(station.id)),
      only('no', (station) => !served.has(station.id)),
    ],
  };
}

function yesOrNo(yes: Area, no: Area): Outcome[] {
  return [inArea('yes', yes), inArea('no', no)];
}

function inArea(answer: AnswerKey, area: Area, name: string | null = null): Outcome {
  return {
    answer,
    name,
    area,
    keeps: (station, radiusM) => zoneTouches(area, station.point, radiusM),
  };
}
